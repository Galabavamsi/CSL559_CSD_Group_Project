// The simulation: the world's state, the clock, the event queue and the stock book-keeping.
// The flows live beside this file (customers, picking, delivery, supply, upkeep) and act on a Sim.
// Time is seconds of India time since day 0 at 00:00; a day is 86400 s. Day 0 is the hidden warm-up day.
import catalogueJson from '../../data/catalogue.json';
import regionJson from '../../data/region.json';
import { EventQueue } from '../core/queue';
import { makeRng, type Rng } from '../core/rng';
import { pyMod } from '../core/pymath';
import { distanceKm, project } from '../geo/distance';
import { cellOf, rebuildZones, servingHub, type Zones } from '../geo/zones';
import { HubCounters, type CounterName, type SampleName } from '../metrics/counters';
import { defaultParams, POPULARITY, START_WEEKDAY, type Params, type ParamKey, clampParam } from '../params';
import type { Site } from '../rules/planning';
import type { Agent, Batch, Bin, City, Cluster, CountTask, Farm, Hold, Hub, Job, Level, Listing, Mover, Order, Picker, Receiver,
  SimEvent, Sku, StockItem, Trip, Zone } from '../model/types';
import { startCustomers } from './customers';
import { kickPickers, resizePickers, resumeBlockedPackers } from './picking';
import { formTrips, resizeAgents, startDelivery } from './delivery';
import { kickReceivers, nightlyPlanning, resizeReceivers, startSupply, demoTopUp } from './supply';
import { startUpkeep } from './upkeep';
import { startHouseholds, type Household } from './households';
import { startStreet } from './street';
import { shopAsHousehold } from './customers';

import { DAY, HOUR } from './time';
export { DAY, HOUR };
const BIN_CAPACITY: Record<Zone, number> = { ambient: 200, chilled: 150, frozen: 100 };   // serviceability/service.py:25
const PHOTO: Record<string, string> = { 'Green chilli': 'green-chilli' };

export interface LeverLogEntry { t: number; key: string; value: number; hubId: number | null; note: string }
export interface SimOptions { seed: number; params?: Partial<Params>; historyDays?: number }

export class Sim {
  readonly seed: number;
  t = 0;
  p: Params;
  private q = new EventQueue<() => void>();
  skus: Sku[] = [];
  cities: City[] = [];
  clusters: Cluster[] = [];
  farms: Farm[] = [];
  hubs: Hub[] = [];
  hubById = new Map<number, Hub>();
  zones: Zones = new Map();
  zonesVersion = 0;
  motherHub = { ...regionJson.mother_hub, ...project(regionJson.mother_hub.lat, regionJson.mother_hub.lng) };
  // live things
  holds: Hold[] = [];
  listings: Listing[] = [];
  movers: Mover[] = [];
  trips: Trip[] = [];
  households: Household[] = [];                  // household mode: every household, active or not
  recentOrders: Order[] = [];                    // a short ring, for drawing and "follow one order"
  countTasks: CountTask[] = [];
  misses = new Map<string, number>();            // turned-away lookups per H3 cell
  requests = new Map<string, number>();          // requests for delivery per H3 cell
  suggestions: Site[] = [];
  events: SimEvent[] = [];
  eventSeq = 0;
  eventsByType = new Map<string, number>();
  leverLog: LeverLogEntry[] = [];
  outageSince = -1;                              // when the IT outage began, or -1
  metricsFrom = 0;                               // the report window starts here (the end of warm-up)
  ids = { order: 0, hold: 0, job: 0, task: 0, item: 0, batch: 0, listing: 0, trip: 0, mover: 0, staff: 0, hub: 0 };
  rSupply: Rng; rPick: Rng; rDeliver: Rng; rShrink: Rng; rIntake: Rng;
  onSample: (() => void) | null = null;          // set by the metrics layer: called every simulated minute
  historyDays: number;

  constructor(opts: SimOptions) {
    this.seed = opts.seed;
    this.historyDays = opts.historyDays ?? 60;
    this.p = { ...defaultParams(), ...(opts.params ?? {}) };
    this.rSupply = makeRng(this.seed, 'supply'); this.rPick = makeRng(this.seed, 'pick');
    this.rDeliver = makeRng(this.seed, 'deliver'); this.rShrink = makeRng(this.seed, 'shrink');
    this.rIntake = makeRng(this.seed, 'intake');
    this.buildWorld();
    startCustomers(this); startDelivery(this); startSupply(this); startUpkeep(this); startHouseholds(this, shopAsHousehold); startStreet(this);
    nightlyPlanning(this);                       // as if run the evening before: sizes the first morning's lots
    this.every(60, () => { for (const h of this.hubs) h.c.snapshot(this.t); this.onSample?.(); }, 60);
  }

  // ------------------------------------------------------------------ clock and queue
  at(t: number, fn: () => void): void { this.q.push(Math.max(t, this.t), fn); }
  after(dt: number, fn: () => void): void { this.q.push(this.t + Math.max(0, Math.round(dt * 1000) / 1000), fn); }
  /** A repeating job. `period` may be a function, so a job whose period is a setting follows its slider. */
  every(period: number | (() => number), fn: () => void, first?: number): void {
    const p = () => Math.max(1, typeof period === 'function' ? period() : period);
    const tick = () => { fn(); this.q.push(this.t + p(), tick); };
    this.q.push(this.t + (first ?? p()), tick);
  }
  runUntil(t: number): void {
    while (this.q.peekTime() <= t) { const e = this.q.pop()!; this.t = e.t; e.item(); }
    if (t > this.t) this.t = t;
  }
  nextEventTime(): number { return this.q.peekTime(); }
  get day(): number { return Math.floor(this.t / DAY); }
  get hourOfDay(): number { return (this.t - this.day * DAY) / HOUR; }
  weekday(day = this.day): number { return pyMod(START_WEEKDAY + day, 7); }      // 0 = Monday
  isWeekend(day = this.day): boolean { return this.weekday(day) >= 5; }

  // ------------------------------------------------------------------ building the world
  private buildWorld(): void {
    const produce = (catalogueJson as any).produce.value as any[];
    for (const it of produce) {
      const u = [...it.units].sort((x: any, y: any) => x.grams - y.grams)[0];       // the smallest unit: farms/service.py:262
      this.skus.push({ id: this.skus.length, name: `${it.name} ${u.label}`, item: it.name, family: it.family, category: it.name,
        zone: it.storage, shelfLifeDays: it.shelf_life_days, grams: u.grams, price: u.price, caseSize: 1, produce: true,
        popularity: POPULARITY[it.name] ?? 3, photo: (PHOTO[it.name] ?? it.name.toLowerCase()) + '.jpg' });
    }
    this.cities = (regionJson as any).cities;
    this.clusters = (regionJson as any).clusters.map((c: any, idx: number) => ({ idx, name: c.name, city: c.city, lat: c.lat, lng: c.lng,
      spreadKm: c.spreadKm, lookups: c.lookups, unserved: /no hub/.test(c.source) }));
    this.farms = (regionJson as any).farms.map((f: any) => ({ id: f.id, name: f.name, lat: f.lat, lng: f.lng, ...project(f.lat, f.lng),
      items: f.items, demo: f.demo, receivedG: 0, rejectedG: 0 }));
    for (const h of (regionJson as any).hubs) this.addHub(h.code, h.name, h.city, h.lat, h.lng, h.radiusKm);
    this.rebuildZones();
    this.estimateDemandAndHistory();
  }

  addHub(code: string, name: string, city: string, lat: number, lng: number, radiusKm: number): Hub {
    const id = ++this.ids.hub;
    const bins: Bin[] = [];
    // 12 ambient bins (3 racks x 4 shelves), 4 chilled, 2 frozen; walk_seq 1 is nearest the packing desk.
    // Source: app/modules/serviceability/service.py:107-119.
    const layout: [Zone, string][] = [];
    for (let rack = 1; rack <= 3; rack++) for (let shelf = 1; shelf <= 4; shelf++) layout.push(['ambient', `A-0${rack}-0${shelf}`]);
    for (let shelf = 1; shelf <= 4; shelf++) layout.push(['chilled', `C-01-0${shelf}`]);
    for (let shelf = 1; shelf <= 2; shelf++) layout.push(['frozen', `F-01-0${shelf}`]);
    layout.forEach(([zone, code], i) => bins.push({ idx: i, code, zone, walkSeq: i + 1, capacity: BIN_CAPACITY[zone], units: 0 }));
    const hub: Hub = {
      id, code, name, city, lat, lng, ...project(lat, lng), radiusKm, status: 'open', statusSince: this.t, openedAt: this.t,
      p: Object.create(this.p) as Params, bins, items: [], bySku: new Map(),
      levels: this.skus.map(() => ({ onHand: 0, reserved: 0, rop: 0, target: 0, forecast: 0, std: 0, low: false, carried: true } as Level)),
      homeBin: [], ledger: new Float64Array(this.skus.length), created: [], picking: 0, waiting: [],
      crate: new Array(80).fill(null), packBlocked: [], pickers: [], receivers: [], agents: [], dock: [], expected: [],
      holds: 0, openTrips: 0, lastEventAt: this.t, sales: this.skus.map(() => new Map()), c: new HubCounters(),
      phys: { received: 0, dock: 0, shelf: 0, tote: 0, bag: 0, out: 0, delivered: 0, returned: 0, lost: 0, removed: 0, street: 0, streetSold: 0 },
      expectedDaily: this.skus.map(() => 0),
    };
    this.hubs.push(hub); this.hubById.set(id, hub);
    if (hub.p.hubClosed) hub.status = 'closed';                 // every hub is closed by the lever: so is a new one
    this.assignHomeBins(hub);
    resizePickers(this, hub); resizeReceivers(this, hub); resizeAgents(this, hub);
    return hub;
  }

  /** Home bins: the fastest sellers nearest the packing desk, within each temperature zone. The code slots by
   *  14-day velocity (app/modules/slotting/service.py); here popularity stands in until sales exist. With the
   *  "poor slotting" lever on, home bins are random (case C9). */
  assignHomeBins(hub: Hub): void {
    const rng = makeRng(this.seed, `slot:${hub.id}`);
    for (const zone of ['ambient', 'chilled', 'frozen'] as Zone[]) {
      const bins = hub.bins.filter((b) => b.zone === zone);
      const skus = this.skus.filter((s) => s.zone === zone).sort((x, y) => y.popularity - x.popularity || x.id - y.id);
      skus.forEach((s, i) => { hub.homeBin[s.id] = hub.p.randomSlotting ? bins[rng.int(bins.length)].idx : bins[i % bins.length].idx; });
    }
  }

  rebuildZones(): void {
    this.zones = rebuildZones(this.hubs);
    this.zonesVersion++;
  }
  serving(cell: string): Hub | null { return servingHub(this.zones, this.hubById, cell, this.p.busyRadiusFactor); }
  nearestHub(lat: number, lng: number): Hub {
    let best = this.hubs[0], bestKm = Infinity;
    for (const h of this.hubs) { const d = distanceKm(lat, lng, h.lat, h.lng); if (d < bestKm) { best = h; bestKm = d; } }
    return best;
  }

  /** What each hub can expect to sell of each item on an ordinary weekday, by sampling the demand clusters, and a
   *  generated sales history with that level: Poisson, weekend x1.35, two festival days x2 (the shape of
   *  scripts/generate_sales.py:35-82). The history feeds the first forecast, as the script feeds the real one. */
  private estimateDemandAndHistory(): void {
    const rng = makeRng(42, 'world-demand');                   // the world is the same for every run seed
    const perHub = new Map<number, number>();
    for (const c of this.clusters) {
      const n = 400;
      for (let i = 0; i < n; i++) {
        const p = this.scatter(c, rng);
        const hub = this.serving(cellOf(p.lat, p.lng));
        if (hub) perHub.set(hub.id, (perHub.get(hub.id) ?? 0) + c.lookups / n);
      }
    }
    const popTotal = this.skus.reduce((s, k) => s + k.popularity, 0);
    const linesPerOrder = 2.0, unitsPerLine = 1.4, conversion = 0.85;
    const hist = makeRng(this.seed, 'history');
    for (const hub of this.hubs) {
      const orders = (perHub.get(hub.id) ?? 0) * conversion;
      this.skus.forEach((s) => { hub.expectedDaily[s.id] = (orders * linesPerOrder * unitsPerLine * s.popularity) / popTotal; });
      for (let d = -this.historyDays; d < 0; d++) {
        let f = this.isWeekend(d) ? this.p.weekendFactor : 1;
        if (d === -17 || d === -45) f *= this.p.festivalFactor;      // two festival days, as the script has
        // Units come in lines of 1 or 2 (TWO_UNITS_CHANCE), so a day's units are lumpier than plain Poisson:
        // draw the lines, then the second units, as the live customers do.
        for (const s of this.skus) {
          const lines = hist.poisson((hub.expectedDaily[s.id] * f * this.taste(hub.id, s.id, d)) / 1.4);
          let u = lines;
          for (let i = 0; i < lines; i++) if (hist.chance(0.4)) u++;
          if (u) hub.sales[s.id].set(d, u);
        }
      }
    }
  }
  /** ASSUMPTION (params.tasteNoise): how much an item is wanted at a hub on a given day, around 1. The same for a
   *  baseline run and a hindered one, and for the generated history. */
  private tasteCache = new Map<string, number>();
  taste(hubId: number, skuId: number, day: number): number {
    const sd = this.p.tasteNoise;
    if (sd <= 0) return 1;
    const key = `${hubId}:${skuId}:${day}`;
    let v = this.tasteCache.get(key);
    if (v === undefined) {
      if (this.tasteCache.size > 4000) this.tasteCache.clear();
      v = makeRng(this.seed, `taste:${key}`).normal();
      this.tasteCache.set(key, v);
    }
    return Math.exp(sd * v - (sd * sd) / 2);
  }
  scatter(c: { lat: number; lng: number; spreadKm: number }, rng: Rng): { lat: number; lng: number } {
    // Gaussian scatter around a cluster centre, spread_km = 1 s.d. Source: scripts/generate_demand.py:54-66.
    const kmLng = Math.cos((c.lat * Math.PI) / 180) * 111.32;
    return { lat: c.lat + (rng.normal() * c.spreadKm) / 111.32, lng: c.lng + (rng.normal() * c.spreadKm) / kmLng };
  }

  // ------------------------------------------------------------------ events for the ticker
  emit(type: string, hub: Hub | null, text: string): void {
    const e: SimEvent = { seq: this.eventSeq++, t: this.t, type, hubId: hub?.id ?? 0, text };
    this.events.push(e);
    if (this.events.length > 600) this.events.splice(0, 200);
    this.eventsByType.set(type, (this.eventsByType.get(type) ?? 0) + 1);
    if (hub) { hub.lastEventAt = this.t; hub.c.add('events'); }
  }
  count(hub: Hub, name: CounterName, by = 1): void { hub.c.add(name, by); }
  sample(hub: Hub, name: SampleName, v: number): void { hub.c.samples[name].push(this.t, v); }

  // ------------------------------------------------------------------ stock book-keeping
  /** Available to promise = on hand - reserved - safety buffer. Source: app/modules/inventory/service.py (ATP). */
  atp(hub: Hub, skuId: number): number {
    const l = hub.levels[skuId];
    return l.onHand - l.reserved - hub.p.safetyBuffer;
  }
  /** Put units of a batch into a bin: sellable at once. */
  addStock(hub: Hub, binIdx: number, skuId: number, batch: Batch, units: number): StockItem {
    let item = hub.items.find((i) => i.binIdx === binIdx && i.batch === batch);
    if (!item) {
      item = { id: ++this.ids.item, binIdx, skuId, batch, qty: 0, shelf: 0, promised: 0, tote: 0 };
      hub.items.push(item);
      let list = hub.bySku.get(skuId);
      if (!list) hub.bySku.set(skuId, (list = []));
      list.push(item);
    }
    item.qty += units; item.shelf += units;
    hub.bins[binIdx].units += units;
    hub.levels[skuId].onHand += units;
    hub.ledger[skuId] += units;
    return item;
  }
  /** Take units out of the books. `physical` says how many of them were really on the shelf (and now leave it). */
  writeOff(hub: Hub, item: StockItem, units: number, reason: 'expiry' | 'damage' | 'not_found' | 'theft' | 'count', physical: number): void {
    if (units <= 0 && physical <= 0) return;
    const sku = this.skus[item.skuId];
    item.qty -= units; hub.bins[item.binIdx].units -= units;
    hub.levels[item.skuId].onHand -= units; hub.ledger[item.skuId] -= units;
    if (physical > 0) { item.shelf -= physical; hub.phys.shelf -= physical; hub.phys.removed += physical; }
    const name = ({ expiry: 'writeOffExpiry', damage: 'writeOffDamage', not_found: 'writeOffNotFound', theft: 'writeOffTheft', count: 'writeOffCount' } as const)[reason];
    hub.c.add(name, units);
    if (reason === 'expiry' || reason === 'damage') {            // what the code's wastage KPI counts: replenishment/service.py:345-351
      hub.c.add('wasteValue', units * sku.price);
      if (reason === 'expiry') { hub.c.add('expiredUnits', units); hub.c.add('expiredG', units * sku.grams); }
    }
    this.checkLow(hub, item.skuId);
  }
  /** `stock.low` fires when on hand - held drops under the reorder point (replenishment/service.py:43). */
  checkLow(hub: Hub, skuId: number): void {
    const l = hub.levels[skuId];
    const low = l.rop > 0 && l.onHand - l.reserved < l.rop;
    if (low && !l.low) { hub.c.add('stockLow'); this.emit('stock.low', hub, `${this.skus[skuId].item} under its reorder point at ${hub.code}`); }
    l.low = low;
  }
  dropEmptyItems(hub: Hub): void {
    if (!hub.items.some((i) => i.qty <= 0 && i.shelf <= 0 && i.promised <= 0 && i.tote <= 0)) return;
    hub.items = hub.items.filter((i) => i.qty > 0 || i.shelf > 0 || i.promised > 0 || i.tote > 0);
    for (const [k, list] of hub.bySku) hub.bySku.set(k, list.filter((i) => i.qty > 0 || i.shelf > 0 || i.promised > 0 || i.tote > 0));
  }

  // ------------------------------------------------------------------ hub status
  /** Busy when more than BUSY_BACKLOG_THRESHOLD orders are unpacked. Source: fulfilment/service.py:86-98. */
  refreshBusy(hub: Hub): void {
    if (hub.status === 'closed') return;
    const backlog = hub.created.length + hub.picking;
    const next = backlog > hub.p.busyBacklog ? 'busy' : 'open';
    if (next !== hub.status) this.setStatus(hub, next, `backlog ${backlog}`);
  }
  setStatus(hub: Hub, status: Hub['status'], why: string): void {
    if (hub.status === 'busy') hub.c.add('busySeconds', this.t - hub.statusSince);
    if (status === 'busy') hub.c.add('busyTimes');
    hub.status = status; hub.statusSince = this.t;
    this.emit('store.status_changed', hub, `${hub.code} is ${status} (${why})`);
  }

  // ------------------------------------------------------------------ levers
  /** Change a setting, for every hub or for one. The value is validated and clamped, and the change is logged. */
  setParam(key: ParamKey, value: number, hubId: number | null = null, note = ''): void {
    const v = clampParam(key, value);
    const hub = hubId === null ? null : this.hubById.get(hubId) ?? null;
    if (hubId !== null && !hub) return;
    if (hub) hub.p[key] = v;
    else {
      this.p[key] = v;
      // a setting changed for every hub replaces single-hub settings, except those a running case holds
      for (const h of this.hubs) if (!this.heldOverrides.has(`${key}|${h.id}`)) delete (h.p as any)[key];
    }
    this.leverLog.push({ t: this.t, key, value: v, hubId, note });
    this.afterParam(key, hub);
  }
  /** Single-hub settings that a running case holds (kept by the engine's case book-keeping). */
  heldOverrides = new Set<string>();
  /** Remove one hub's override, so it follows the global setting again. */
  clearParam(key: ParamKey, hubId: number): void {
    const hub = this.hubById.get(hubId);
    if (!hub || !Object.prototype.hasOwnProperty.call(hub.p, key)) return;
    delete (hub.p as any)[key];
    this.leverLog.push({ t: this.t, key, value: this.p[key], hubId, note: 'cleared' });
    this.afterParam(key, hub);
  }
  private afterParam(key: ParamKey, only: Hub | null): void {
    const hubs = only ? [only] : this.hubs;
    for (const hub of hubs) {
      if (key === 'pickers') { resizePickers(this, hub); kickPickers(this, hub); }
      else if (key === 'receivers') { resizeReceivers(this, hub); kickReceivers(this, hub); }
      else if (key === 'agents') { resizeAgents(this, hub); formTrips(this, hub); }
      else if (key === 'vehicleKind' || key === 'fleetAuto' || key === 'fleetCart' || key === 'fleetBike' || key === 'batteryHealth') { resizeAgents(this, hub); formTrips(this, hub); }
      else if (key === 'randomSlotting') this.assignHomeBins(hub);
      else if (key === 'busyBacklog') this.refreshBusy(hub);
      else if (key === 'hubClosed') {
        if (hub.p.hubClosed && hub.status !== 'closed') this.setStatus(hub, 'closed', 'closed by the lever');
        else if (!hub.p.hubClosed && hub.status === 'closed') { this.setStatus(hub, 'open', 'reopened'); this.refreshBusy(hub); kickPickers(this, hub); kickReceivers(this, hub); formTrips(this, hub); }
        this.rebuildZones();
      } else if (key === 'stagingBags') { resumeBlockedPackers(this, hub); kickPickers(this, hub); }
      else if (key === 'batchPickingOn' || key === 'pickSpeed') kickPickers(this, hub);
      else if (key === 'poolMinOrders' || key === 'poolMaxWaitMin' || key === 'tripMaxOrders') formTrips(this, hub);
      else if (key === 'coldDown') { if (!hub.p.coldDown) kickReceivers(this, hub); this.emit('store.status_changed', hub, `${hub.code} cold room ${hub.p.coldDown ? 'DOWN' : 'back'}`); }
    }
    if (key === 'itDown') {
      if (this.p.itDown && this.outageSince < 0) this.outageSince = this.t;
      if (!this.p.itDown && this.outageSince >= 0) { this.outageSince = -1; for (const h of this.hubs) kickPickers(this, h); }
    }
  }

  /** Open a hub at a site: the hub, its 18 bins, its staff and its zone; every zone is recalculated.
   *  Source: app/modules/serviceability/service.py:130-176. Refusals carry the code's error names. */
  openHub(name: string, lat: number, lng: number): { ok: true; hub: Hub } | { ok: false; error: string } {
    let home: City | null = null, homeKm = Infinity;
    for (const c of this.cities) { const d = distanceKm(c.lat, c.lng, lat, lng); if (d < homeKm) { home = c; homeKm = d; } }
    if (!home || homeKm > home.radiusKm) return { ok: false, error: 'outside_city' };
    if (this.hubs.some((h) => h.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: 'name_taken' };
    if (this.hubs.some((h) => distanceKm(h.lat, h.lng, lat, lng) < this.p.hubMinGapKm)) return { ok: false, error: 'hub_too_close' };
    const code = name.split(' ')[0];
    const hub = this.addHub(code, name, home.slug, lat, lng, home.hubRadiusKm);
    hub.c.resetWindow();
    // A new hub has no sales yet. ASSUMPTION: it expects what the cells it now serves were turned away for.
    let unmetDaily = 0;
    this.rebuildZones();
    for (const [cell, n] of this.misses) if (this.zones.get(cell)?.hubId === hub.id) unmetDaily += n;
    const days = Math.max(1, (this.t - this.metricsFrom) / DAY);
    const popTotal = this.skus.reduce((s, k) => s + k.popularity, 0);
    this.skus.forEach((s) => { hub.expectedDaily[s.id] = ((unmetDaily / days) * 0.85 * 2.8 * s.popularity) / popTotal; hub.levels[s.id].forecast = hub.expectedDaily[s.id]; });
    for (const cell of [...this.misses.keys()]) if (this.zones.get(cell)?.hubId === hub.id) { this.misses.delete(cell); this.requests.delete(cell); }
    this.emit('store.opened', hub, `${hub.name} opened with 18 bins; zones rebuilt`);
    demoTopUp(this, hub);                          // the code's demo farms stock a new hub at once (app/demo_supply.py)
    return { ok: true, hub };
  }
}

export type { Agent, Batch, Hub, Job, Listing, Order, Picker, Receiver, Trip };
