// Compact pictures of the engine's state for the app to draw. Plain data and typed arrays only: they cross from
// the Web Worker to the page. Nothing here changes the simulation.
import { METRICS } from './metrics/registry';
import { CASES, STRESS } from './levers/cases';
import { PARAM_DEFS } from './params';
import { inRescue } from './rules/rescue';
import { daysLeft } from './rules/expiry';
import { outOfColdFactor } from './rules/temperature';
import { vehicleOf } from './rules/vehicles';

/** "3 e-scooters, 2 bicycles": what the hub's agents ride. */
function fleetSummary(hub: Hub): string {
  const n = new Map<number, number>();
  for (const a of hub.agents) if (!a.leaving) n.set(a.kind, (n.get(a.kind) ?? 0) + 1);
  return [...n].map(([k, c]) => `${c} ${vehicleOf(k).name.toLowerCase()}${c === 1 ? '' : 's'}`).join(', ') || 'no vehicles';
}
import { fullKm } from './sim/delivery';
import type { Engine } from './index';
import type { Hub } from './model/types';
import regionJson from '../data/region.json';
import { project } from './geo/distance';

export interface StaticWorld {
  seed: number;
  cities: { slug: string; name: string; x: number; z: number; radiusKm: number }[];
  hubs: HubInfo[];
  farms: { id: number; name: string; x: number; z: number; items: string[]; demo: boolean }[];
  clusters: { name: string; x: number; z: number; spreadKm: number; lookups: number; unserved: boolean }[];
  skus: { id: number; name: string; item: string; zone: string; price: number; grams: number; shelfLifeDays: number; photo: string }[];
  nh53: { x: number; z: number }[];
  mother: { name: string; x: number; z: number };
  metrics: MetricInfo[];
  cases: typeof CASES;
  stress: Record<string, string>;
  params: Record<string, { value: number; kind: string; source: string; label: string; unit: string; min: number; max: number; step: number }>;
  levels: { key: string; name: string }[];
}
export interface HubInfo { id: number; code: string; name: string; city: string; lat: number; lng: number; x: number; z: number; radiusKm: number; bins: { code: string; zone: string; walkSeq: number; capacity: number }[] }
export interface MetricInfo { id: string; code: string; name: string; stage: string; unit: string; formula: string; source: string; kind: string; window: string; board?: number;
  build?: { op: string; value: number }; hld?: { op: string; value: number }; better: string; note?: string }
export interface ZoneCells { version: number; cells: string[]; hubIds: Int16Array; km: Float32Array }

export function staticWorld(e: Engine): StaticWorld {
  const s = e.sim;
  return {
    seed: e.seed,
    cities: s.cities.map((c) => ({ slug: c.slug, name: c.name, ...project(c.lat, c.lng), radiusKm: c.radiusKm })),
    hubs: s.hubs.map(hubInfo),
    farms: s.farms.map((f) => ({ id: f.id, name: f.name, x: f.x, z: f.z, items: f.items, demo: f.demo })),
    clusters: s.clusters.map((c) => ({ name: c.name, ...project(c.lat, c.lng), spreadKm: c.spreadKm, lookups: c.lookups, unserved: c.unserved })),
    skus: s.skus.map((k) => ({ id: k.id, name: k.name, item: k.item, zone: k.zone, price: k.price, grams: k.grams, shelfLifeDays: k.shelfLifeDays, photo: k.photo })),
    nh53: (regionJson as any).nh53.map(([lat, lng]: number[]) => project(lat, lng)),
    mother: { name: s.motherHub.name, x: s.motherHub.x, z: s.motherHub.z },
    metrics: METRICS.map((m) => ({ id: m.id, code: m.code, name: m.name, stage: m.stage, unit: m.unit, formula: m.formula, source: m.source, kind: m.kind,
      window: m.window, board: m.board, build: m.build, hld: m.hld, better: m.better, note: m.note })),
    cases: CASES, stress: STRESS,
    params: PARAM_DEFS as any,
    levels: e.levels().map((key) => ({ key, name: e.levelName(key) })),
  };
}
export const hubInfo = (h: Hub): HubInfo => ({ id: h.id, code: h.code, name: h.name, city: h.city, lat: h.lat, lng: h.lng, x: h.x, z: h.z, radiusKm: h.radiusKm,
  bins: h.bins.map((b) => ({ code: b.code, zone: b.zone, walkSeq: b.walkSeq, capacity: b.capacity })) });

export function zoneCells(e: Engine): ZoneCells {
  const z = e.sim.zones;
  const cells = [...z.keys()];
  const hubIds = new Int16Array(cells.length), km = new Float32Array(cells.length);
  cells.forEach((c, i) => { const v = z.get(c)!; hubIds[i] = v.hubId; km[i] = v.km; });
  return { version: e.sim.zonesVersion, cells, hubIds, km };
}

export interface RegionSnap {
  t: number; zonesVersion: number; hubCount: number;
  hubs: { id: number; status: string; backlog: number; bags: number; dock: number; agentsFree: number; agents: number; pickers: number; cold: boolean; orders: number; holds: number; expected: number; vehicle: number; charging: number }[];
  movers: Float32Array;      // 8 per mover: x0, z0, x1, z1, t0, t1, kind (0 farmer, 1 truck), kg
  agents: Float32Array;      // 10 per agent away from its hub: x0, z0, x1, z1, t0, t1, state (1 riding, 2 at a door, 3 returning, 4 street selling), hubId, tripId (-1 on a street round), vehicle kind
  stops: Float32Array;       // 4 per stop still to make: x, z, hubId, tripId
  pulses: Float32Array;      // 4 per order paid since the last picture: x, z, hubId, t
  events: { seq: number; t: number; type: string; hubId: number; text: string }[];
  active: { id: string; until: number }[];
  eventSeq: number; orderN: number;
}
export function regionSnap(e: Engine, sinceEventSeq: number, sinceOrderN: number): RegionSnap {
  const s = e.sim, t = s.t;
  s.movers = s.movers.filter((m) => m.t1 > t - 5);
  const movers = new Float32Array(s.movers.length * 8);
  s.movers.forEach((m, i) => movers.set([m.x0, m.z0, m.x1, m.z1, m.t0, m.t1, m.kind === 'farmer' ? 0 : 1, m.kg], i * 8));
  const ag: number[] = [], st: number[] = [];
  for (const trip of s.trips) {
    const a = trip.agent;
    if (trip.status === 'out') ag.push(a.x0, a.z0, a.x1, a.z1, a.t0, a.t1, a.state === 'riding' ? 1 : a.state === 'door' ? 2 : 3, trip.hubId, trip.id, a.kind);
    for (const stop of trip.stops) if (stop.status === 'waiting' || stop.status === 'loaded') st.push(stop.order.x, stop.order.z, trip.hubId, trip.id);
  }
  for (const h of s.hubs) for (const a of h.agents) if (a.state === 'street' || (a.state === 'returning' && !a.trip)) ag.push(a.x0, a.z0, a.x1, a.z1, a.t0, a.t1, 4, h.id, -1, a.kind);
  const pulses: number[] = [];
  for (let i = s.recentOrders.length - 1; i >= 0; i--) { const o = s.recentOrders[i]; if (o.n <= sinceOrderN) break; pulses.push(o.x, o.z, o.hubId, o.tPaid); }
  return {
    t, zonesVersion: s.zonesVersion, hubCount: s.hubs.length,
    hubs: s.hubs.map((h) => ({ id: h.id, status: h.status, backlog: h.created.length + h.picking, bags: h.waiting.length, dock: h.dock.length,
      agentsFree: h.agents.filter((a) => a.freeSince !== null).length, agents: h.agents.length, pickers: h.pickers.length, cold: !!h.p.coldDown,
      orders: h.c.v[0] * 0 + h.created.length, holds: h.holds, expected: h.expected.length,
      vehicle: Math.round(h.p.vehicleKind), charging: h.agents.filter((a) => a.state === 'charging').length })),
    movers, agents: Float32Array.from(ag), stops: Float32Array.from(st), pulses: Float32Array.from(pulses),
    events: s.events.filter((ev) => ev.seq >= sinceEventSeq).slice(-40),
    active: [...e.active.values()].map((a) => ({ id: a.id, until: a.until })),
    eventSeq: s.eventSeq, orderN: s.ids.order,
  };
}

/** Unserved demand per H3 cell and the planner's suggested sites, for the heat layer and the dashed rings. */
export function heat(e: Engine): { cells: string[]; weight: Float32Array; sites: { x: number; z: number; lat: number; lng: number; radiusKm: number; gain: number }[]; households: Float32Array } {
  const s = e.sim;
  const m = new Map<string, number>();
  for (const [c, n] of s.misses) m.set(c, n);
  for (const [c, n] of s.requests) m.set(c, (m.get(c) ?? 0) + n * s.p.requestWeight);
  const cells = [...m.keys()];
  return { cells, weight: Float32Array.from(cells.map((c) => m.get(c)!)),
    sites: s.suggestions.map((x) => ({ ...project(x.lat, x.lng), lat: x.lat, lng: x.lng, radiusKm: x.radiusKm, gain: x.demandGained })),
    households: householdDots(e) };
}
/** Household mode: 4 numbers per household that uses us: x, z, satisfaction (0-1), subscribes (0/1). */
function householdDots(e: Engine): Float32Array {
  const s = e.sim;
  if (!s.p.householdMode) return new Float32Array(0);
  const out: number[] = [];
  for (const h of s.households) if (h.active) { const p = project(h.lat, h.lng); out.push(p.x, p.z, h.satisfaction, h.sub ? 1 : 0); }
  return Float32Array.from(out);
}

export interface HubSnap {
  id: number; code: string; status: string; cold: boolean; coldAging: number; coldRoomC: number; t: number;
  bins: { units: number; cap: number; near: number; rescue: number; items: { item: string; units: number; daysLeft: number }[] }[];
  pickers: { id: number; state: string; fromSeq: number; toSeq: number; t0: number; t1: number; totes: string; leaving: boolean }[];
  receivers: { id: number; state: string; binIdx: number; t0: number; t1: number; item: string }[];
  dock: { item: string; kg: number; units: number; left: number; weighed: boolean; busy: boolean; waitedMin: number }[];
  crate: Uint8Array;         // per slot: 0 empty, 1 packed and waiting, 2 on a trip being loaded
  agents: { id: number; state: string; kmLeft: number; kind: number }[];
  vehicle: string; fullKm: number;
  counters: { lotsOnDock: number; lotsExpected: number; jobsWaiting: number; picking: number; bagsWaiting: number; oldestBagS: number; agentsFree: number; holds: number; staging: number };
  queue: { id: string; units: number; waitedS: number }[];
}
export function hubSnap(e: Engine, hubId: number): HubSnap | null {
  const s = e.sim, hub = s.hubById.get(hubId);
  if (!hub) return null;
  const bins = hub.bins.map((b) => ({ units: b.units, cap: b.capacity, near: 0, rescue: 0, items: [] as { item: string; units: number; daysLeft: number }[] }));
  for (const it of hub.items) {
    if (it.qty <= 0) continue;
    const left = daysLeft(it.batch, s.t), b = bins[it.binIdx];
    if (left <= s.p.nearExpiryDays) b.near += it.qty;
    if (inRescue(left, 0, s.p.rescueWithinDays)) b.rescue += it.qty;
    b.items.push({ item: s.skus[it.skuId].item, units: it.qty, daysLeft: left });
  }
  const cap = Math.min(hub.crate.length, Math.round(hub.p.stagingBags));
  const crate = new Uint8Array(cap);
  for (let i = 0; i < cap; i++) { const o = hub.crate[i]; crate[i] = !o ? 0 : o.status === 'pooled' ? 2 : 1; }
  return {
    id: hub.id, code: hub.code, status: hub.status, cold: !!hub.p.coldDown, coldAging: Math.round(outOfColdFactor(hub) * 10) / 10, coldRoomC: hub.p.coldRoomC, t: s.t, bins,
    pickers: hub.pickers.map((p) => ({ id: p.id, state: p.state, fromSeq: p.fromSeq, toSeq: p.toSeq, t0: p.t0, t1: p.t1, totes: p.jobs.map((j) => j.tote).join(''), leaving: p.leaving })),
    receivers: hub.receivers.map((r) => ({ id: r.id, state: r.state, binIdx: r.binIdx, t0: r.t0, t1: r.t1, item: r.lot ? s.skus[r.lot.listing.skuId].item : '' })),
    dock: hub.dock.slice(0, 24).map((d) => ({ item: s.skus[d.listing.skuId].item, kg: d.listing.qtyG / 1000, units: d.units, left: d.unitsLeft, weighed: d.weighedAt > 0, busy: d.busy, waitedMin: (s.t - d.arrivedAt) / 60 })),
    crate,
    agents: hub.agents.map((a) => ({ id: a.id, state: a.state, kmLeft: a.kmLeft, kind: a.kind })),
    vehicle: fleetSummary(hub), fullKm: fullKm(hub),
    counters: { lotsOnDock: hub.dock.length, lotsExpected: hub.expected.length, jobsWaiting: hub.created.length, picking: hub.picking, bagsWaiting: hub.waiting.length,
      oldestBagS: hub.waiting.length ? s.t - hub.waiting[0].tPacked : 0, agentsFree: hub.agents.filter((a) => a.freeSince !== null).length, holds: hub.holds, staging: cap },
    queue: hub.created.slice(0, 8).map((j) => ({ id: j.order.id, units: j.unitsOrdered, waitedS: s.t - j.createdAt })),
  };
}

/** One order's story, for "follow one order": its state timeline from the farm's lot to the door. */
export function orderStory(e: Engine, orderId: string | null): { id: string; hub: string; status: string; x: number; z: number; farm: string; steps: { label: string; t: number }[]; lines: string[] } | null {
  const s = e.sim;
  let o = orderId ? s.recentOrders.find((x) => x.id === orderId) : undefined;
  if (!o) for (let i = s.recentOrders.length - 1; i >= 0 && !o; i--) if (s.recentOrders[i].status === 'confirmed') o = s.recentOrders[i];
  if (!o) return null;
  const hub = s.hubById.get(o.hubId)!;
  const batch = o.job?.tasks.find((t) => t.item)?.item?.batch;
  const farm = batch ? s.farms.find((f) => f.id === batch.farmId) : undefined;
  const steps = [
    { label: 'harvested', t: batch ? batch.harvestT : 0 }, { label: 'placed and confirmed (paid)', t: o.tPaid }, { label: 'packed', t: o.tPacked },
    { label: 'pooled on a trip', t: o.tPooled }, { label: 'out for delivery', t: o.tOut }, { label: o.status === 'delivery_failed' ? 'delivery failed' : 'delivered', t: o.tDone },
  ].filter((x) => x.t > 0);
  return { id: o.id, hub: hub.code, status: o.status, x: o.x, z: o.z, farm: farm?.name ?? '', steps,
    lines: o.lines.map((l) => `${l.qty} × ${s.skus[l.skuId].name} at ₹${l.unitPrice}`) };
}

/** What the "follow one order" card shows, and the order to ask for next time. `follow` is undefined while the card
 *  is closed, null for "the next order to be paid", or an order id. The order found is kept from then on, so the card
 *  follows it to the door instead of jumping to each newer paid order. */
export function followStory(e: Engine, follow: string | null | undefined): { story: ReturnType<typeof orderStory>; follow: string | null | undefined } {
  if (follow === undefined) return { story: null, follow };
  const story = orderStory(e, follow);
  return { story, follow: story ? story.id : follow };
}
