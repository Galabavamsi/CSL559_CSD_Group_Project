// Flow A (farm supply) and the small form of Flow E (hubs ask farms for stock) that sizes each morning's lots.
// Flow A's rules are the code's (app/modules/farms/service.py). Flow E is DESIGN, NOT YET IN THE APP
// (docs/DESIGN.md 5.1, HLD flow D) and is labelled so on screen. Travel and service times are ASSUMPTIONS.
import { makeRng, type Rng } from '../core/rng';
import { distanceKm } from '../geo/distance';
import { errorSpread, reorderLevels, weekdayAverage, scoredDays } from '../rules/forecast';
import { daysLeftAtDrop, nextDropSlot, unitsFromLot } from '../rules/intake';
import { expiresAt } from '../rules/expiry';
import { outOfColdFactor } from '../rules/temperature';
import catalogueJson from '../../data/catalogue.json';
import type { Batch, DockLot, Farm, Hub, Listing, Receiver, Sku } from '../model/types';
import { DAY, HOUR } from './time';
import type { Sim } from './sim';

const REQUEST_FLOOR_G = 2000;       // ASSUMPTION: a request under 2 kg is not worth a farmer's trip
const TYPICAL_LOT_KG = 70;          // HLD p.12: lots of about 70 kg
const DEMO_LOTS = new Map<string, any>((catalogueJson as any).produce.value.map((p: any) => [p.name, p.demo_lot]));
export const wapeByHub = new WeakMap<Hub, { abs: number; actual: number }>();

export function startSupply(s: Sim): void {
  // ASSUMPTION (SIM_SPEC 11): in the code a forecast runs only when a manager asks. Here it runs every night at
  // 21:00, followed by the stock requests to farms. The app says so beside the forecast metrics.
  const nightly = () => { nightlyPlanning(s); s.at((s.day + 1) * DAY + 21 * HOUR, nightly); };
  s.at(21 * HOUR, nightly);
  s.every(300, () => { for (const hub of s.hubs) if (hub.dock.length) kickReceivers(s, hub); });
}

/** Forecast every item for the next drop day, set reorder levels, then ask farms for what the shelves will lack. */
export function nightlyPlanning(s: Sim): void {
  const slot = nextDropSlot(s.t, 0, s.p.intakeStartHour, s.p.intakeHours);
  const dropDay = Math.floor(slot.from / DAY);
  for (const hub of s.hubs) {
    if (hub.status === 'closed') continue;
    runForecast(s, hub, dropDay);
    requestStock(s, hub, dropDay);
  }
}

/** The default model, weekday average over four weeks, and the reorder levels from it.
 *  Source: app/modules/forecasting/service.py:60-80, 113-115; config.py:82-94. Sales, not demand, feed it. */
function runForecast(s: Sim, hub: Hub, targetDay: number): void {
  const today = s.day;
  const test: number[] = [];
  for (let n = 1; n <= s.p.forecastTestDays; n++) test.push(today - n);
  let abs = 0, actual = 0;
  for (const sku of s.skus) {
    const history = hub.sales[sku.id], level = hub.levels[sku.id];
    let demand = history.size ? weekdayAverage(history, targetDay) : hub.expectedDaily[sku.id];
    const std = errorSpread(history, test, (h, d) => weekdayAverage(h, d));
    for (const d of scoredDays(history, test)) { const a = history.get(d) ?? 0; abs += Math.abs(a - weekdayAverage(history, d)); actual += a; }
    demand *= 1 + hub.p.forecastBias;                            // the forecast-bias lever (cases C23, C24)
    level.forecast = demand; level.std = std;
    if (demand > 0) { const r = reorderLevels(demand, std, s.p.leadTimeDays, s.p.serviceZ, s.p.coverDays); level.rop = r.rop; level.target = r.target; }
  }
  wapeByHub.set(hub, { abs, actual });
  s.emit('forecast.updated', hub, `${hub.code}: forecast for ${s.skus.length} items (weekday average)`);
}

/** [design, not built] request = forecast for tomorrow + margin - on the shelf - on its way, in units x pack size
 *  (SIM_SPEC 3.5). Farmers within 60 km accept with probability 0.8 (HLD p.16); farms are ranked by
 *  distance x (1 + rejection rate) (HLD p.10). A zone is never asked for more than its bins can take, the same cap
 *  the code puts on replenishment (app/modules/replenishment/service.py:195-217). */
function requestStock(s: Sim, hub: Hub, dropDay: number): void {
  const room: Record<string, number> = { ambient: 0, chilled: 0, frozen: 0 };
  for (const b of hub.bins) room[b.zone] += b.capacity - b.units;
  const onWay = s.skus.map(() => 0);
  for (const l of hub.expected) if (stillComing(s, l)) { const u = Math.floor((l.qtyG * 0.95) / s.skus[l.skuId].grams); onWay[l.skuId] += u; room[s.skus[l.skuId].zone] -= u; }
  for (const d of hub.dock) room[s.skus[d.listing.skuId].zone] -= d.unitsLeft;
  const needs: { sku: Sku; need: number; urgency: number }[] = [];
  for (const sku of s.skus) {
    if (!sku.produce) continue;
    const level = hub.levels[sku.id];
    let sellable = 0;
    for (const it of hub.bySku.get(sku.id) ?? []) if (expiresAt(it.batch) > dropDay * DAY + 12 * HOUR) sellable += Math.max(0, it.qty - it.promised);
    // "forecast + margin": the margin is the code's own safety stock, z x sigma for a one-day lead time
    // (forecasting/service.py:73), plus the slider's share of the forecast.
    const need = Math.ceil(level.forecast * (1 + hub.p.requestMargin) + s.p.serviceZ * level.std) - sellable - onWay[sku.id];
    if (need > 0) needs.push({ sku, need, urgency: level.forecast > 0 ? s.atp(hub, sku.id) / level.forecast : 99 });
  }
  needs.sort((a, b) => a.urgency - b.urgency || a.sku.id - b.sku.id);      // the most urgent first
  // When a zone cannot take everything asked for, every item in it is cut by the same share, so no item is left
  // out altogether. (The code's replenishment fills the most urgent first; for fresh produce that would leave the
  // last items with nothing to sell all day.)
  const wanted: Record<string, number> = { ambient: 0, chilled: 0, frozen: 0 };
  for (const n of needs) wanted[n.sku.zone] += n.need;
  const share: Record<string, number> = {};
  for (const z of Object.keys(wanted)) share[z] = wanted[z] > Math.max(0, room[z]) ? Math.max(0, room[z]) / wanted[z] : 1;
  for (const n of needs) {
    const units = Math.min(Math.floor(n.need * share[n.sku.zone]), Math.max(0, room[n.sku.zone]));
    if (units * n.sku.grams < REQUEST_FLOOR_G) continue;
    room[n.sku.zone] -= units;
    // Allow for rejection and trim (5%), and for the farmers the HLD expects to miss a drop (5%, p.16).
    const kg = (units * n.sku.grams) / 1000 / 0.95 / 0.95;
    s.count(hub, 'requestsToFarms'); s.count(hub, 'requestedG', kg * 1000);
    s.emit('stock_request.created', hub, `${hub.code} asks farms for ${kg.toFixed(0)} kg of ${n.sku.item}`);
    const farms = s.farms.filter((f) => f.items.includes(n.sku.item))
      .map((f) => ({ f, km: distanceKm(f.lat, f.lng, hub.lat, hub.lng) }))
      .filter((x) => x.km <= s.p.hubSearchKm)
      .sort((a, b) => a.km * (1 + rejRate(a.f)) - b.km * (1 + rejRate(b.f)) || a.f.id - b.f.id);
    let left = kg;
    for (const { f } of farms.slice(0, 10)) {
      if (left <= 0.5) break;
      const r = makeRng(s.seed, `req:${dropDay}:${hub.id}:${n.sku.id}:${f.id}`);
      if (!r.chance(s.p.farmAcceptRate)) continue;
      // HLD p.10: several farms per request, so one farmer who does not come is not the whole item.
      const share = kg >= 30 ? kg / 3 : kg >= 5 ? kg / 2 : kg;
      const lotKg = Math.min(left, Math.max(share, 2), TYPICAL_LOT_KG * r.range(0.7, 1.3), s.p.listingMaxKg);
      left -= lotKg;
      if (s.p.supplyMult > 0) createListing(s, f, hub, n.sku, lotKg * s.p.supplyMult, r, true);
    }
    if (left > 0.5) s.count(hub, 'requestUnmetG', left * 1000);
  }
}
/** A listed lot counts as "on its way" only until its drop window shuts. The hub cannot know that a farmer will
 *  not come, but once the window has passed it stops waiting: otherwise the lot of a farmer who never came would
 *  shrink every later night's request. ASSUMPTION (the request to farms is design, not built: SIM_SPEC 3.5). */
const stillComing = (s: Sim, l: Listing) => l.status === 'listed' && l.dropUntil >= s.t;
/** Units of each item on their way to a hub. */
export function onWayUnits(s: Sim, hub: Hub): number[] {
  const onWay = s.skus.map(() => 0);
  for (const l of hub.expected) if (stillComing(s, l)) onWay[l.skuId] += Math.floor((l.qtyG * 0.95) / s.skus[l.skuId].grams);
  return onWay;
}
const rejRate = (f: Farm) => (f.receivedG > 0 ? f.rejectedG / f.receivedG : 0);

/** Grams of produce the hub holds or has promised to take. Source: farms/service.py:107-115. */
function usedCapacityG(s: Sim, hub: Hub): number {
  let g = 0;
  for (const it of hub.items) g += it.qty * s.skus[it.skuId].grams;
  for (const l of hub.expected) if (stillComing(s, l)) g += l.qtyG;
  return g;
}
const zoneUsable = (hub: Hub, sku: Sku) => hub.bins.some((b) => b.zone === sku.zone) && !(sku.zone === 'chilled' && hub.p.coldDown);

/** The nearest open hub that can take this lot: within HUB_SEARCH_KM of the farm, the nearest HUB_CANDIDATES tried,
 *  with shelves of the item's zone and room for the weight. Source: farms/service.py:118-140; config.py:124-125. */
export function chooseHub(s: Sim, farm: Farm, sku: Sku, qtyG: number, not: Hub | null = null): Hub | null {
  const near = s.hubs.filter((h) => h.status !== 'closed' && h !== not)
    .map((h) => ({ h, km: distanceKm(farm.lat, farm.lng, h.lat, h.lng) }))
    .filter((x) => x.km <= s.p.hubSearchKm).sort((a, b) => a.km - b.km || a.h.id - b.h.id).slice(0, Math.round(s.p.hubCandidates));
  for (const { h } of near) {
    if (!zoneUsable(h, sku)) continue;
    if (h.p.hubCapacityKg * 1000 - usedCapacityG(s, h) < qtyG) continue;
    return h;
  }
  return null;
}

/** A farmer lists a lot. Refused `too_old` when under half the shelf life would be left at the drop, and
 *  `no_hub_with_room` when no hub in reach can take it. Source: farms/service.py:171-205. */
function createListing(s: Sim, farm: Farm, wanted: Hub, sku: Sku, kg: number, r: Rng, requested: boolean): Listing | null {
  const slot = nextDropSlot(s.t, 0, s.p.intakeStartHour, s.p.intakeHours);
  const dropDay = Math.floor(slot.from / DAY);
  const age = (r.chance(0.3) ? 1 : 0) + Math.round(s.p.harvestAgeDays);       // ASSUMPTION: 3 in 10 lots were cut the day before
  const offset = r.range(0, Math.max(600, s.p.intakeHours * HOUR - 1800));
  const jitter = r.normal(), late = r.exp(1), noShow = r.next();
  const qtyG = Math.round(kg * 1000);
  if (daysLeftAtDrop(sku.shelfLifeDays, dropDay, dropDay - age) < s.p.minShelfLife * sku.shelfLifeDays) { s.count(wanted, 'tooOld'); return null; }
  // A lot answering a hub's request goes to that hub when it has the shelves and the room; otherwise the code's rule.
  const fits = wanted.status !== 'closed' && zoneUsable(wanted, sku) && wanted.p.hubCapacityKg * 1000 - usedCapacityG(s, wanted) >= qtyG;
  const hub = fits ? wanted : chooseHub(s, farm, sku, qtyG);
  if (!hub) { s.count(wanted, 'noHubWithRoom'); return null; }
  if (hub !== wanted) s.count(wanted, 'lotsRedirected');          // the hub that asked had no room, or no usable shelves
  const listing: Listing = {
    id: ++s.ids.listing, farm, hubId: hub.id, skuId: sku.id, qtyG, harvestDay: dropDay - age, status: 'listed',
    dropFrom: slot.from, dropUntil: slot.until, requested,
    // HLD p.16: arrives within +/-20 min of the slot time; lateness is the lever of case C3.
    arriveAt: slot.from + offset + jitter * (s.p.arrivalJitterMin / 2) * 60,
    noShow: false,
    pricePerKg: Math.round((sku.price / sku.grams) * 1000 * s.p.farmShareOfPrice),      // app/demo_supply.py:92
  };
  s.listings.push(listing); hub.expected.push(listing);
  s.count(hub, 'lotsListed'); s.count(hub, 'listedG', qtyG);
  // Whether the farmer comes, and how late, is settled on the morning itself (half an hour before the window
  // opens), so a lever pulled this morning acts on this morning's lots.
  s.at(slot.from - 1800, () => {
    if (listing.status !== 'listed') return;
    const h = s.hubById.get(listing.hubId)!;
    if (noShow < s.p.noShowRate) {                               // HLD p.16: misses 5% of drops
      // A `listed` lot never expires: a farmer who never comes keeps the hub's capacity (workflows research, section 10).
      listing.noShow = true;
      s.at(slot.until, () => s.count(h, 'lotsNoShow'));
      return;
    }
    listing.arriveAt += late * s.p.lateMeanMin * 60;             // lateness is the lever of case C3
    const km = distanceKm(farm.lat, farm.lng, h.lat, h.lng);
    const travel = ((km * s.p.farmerRoadFactor) / s.p.farmerKmh) * HOUR;
    const arrive = Math.max(listing.arriveAt, s.t + travel);
    s.at(arrive - travel, () => s.movers.push({ id: ++s.ids.mover, kind: 'farmer', hubId: h.id, x0: farm.x, z0: farm.z, x1: h.x, z1: h.z, t0: s.t, t1: arrive, kg: qtyG / 1000 }));
    s.at(arrive, () => arriveAtHub(s, listing));
  });
  return listing;
}

function arriveAtHub(s: Sim, listing: Listing): void {
  const hub = s.hubById.get(listing.hubId)!, sku = s.skus[listing.skuId];
  if (hub.status === 'closed' || !zoneUsable(hub, sku)) {
    // ASSUMPTION (SIM_SPEC C10, C13): a farmer who finds the hub shut, or its cold room down, is sent to the next
    // hub the code's own rule would choose.
    const next = chooseHub(s, listing.farm, sku, listing.qtyG, hub);
    if (!next) { s.after(1200, () => arriveAtHub(s, listing)); return; }
    hub.expected.splice(hub.expected.indexOf(listing), 1);
    next.expected.push(listing); listing.hubId = next.id;
    s.count(hub, 'lotsRedirected');
    const travel = ((distanceKm(hub.lat, hub.lng, next.lat, next.lng) * s.p.farmerRoadFactor) / s.p.farmerKmh) * HOUR;
    s.movers.push({ id: ++s.ids.mover, kind: 'farmer', hubId: next.id, x0: hub.x, z0: hub.z, x1: next.x, z1: next.z, t0: s.t, t1: s.t + travel, kg: listing.qtyG / 1000 });
    s.emit('listing.created', next, `lot L${listing.id} (${sku.item}) sent on from ${hub.code} to ${next.code}`);
    s.after(travel, () => arriveAtHub(s, listing));
    return;
  }
  s.count(hub, 'farmKm', distanceKm(listing.farm.lat, listing.farm.lng, hub.lat, hub.lng));
  hub.dock.push({ listing, arrivedAt: s.t, weighedAt: 0, units: 0, unitsLeft: 0, batch: null, receivedG: 0, busy: false });
  kickReceivers(s, hub);
}

export function resizeReceivers(s: Sim, hub: Hub): void {
  const want = Math.round(hub.p.receivers);
  const staying = hub.receivers.filter((r) => !r.leaving);
  for (let i = staying.length; i < want; i++) {
    const back = hub.receivers.find((r) => r.leaving);
    if (back) { back.leaving = false; continue; }
    hub.receivers.push({ id: ++s.ids.staff, hubId: hub.id, state: 'idle', lot: null, leaving: false, t0: 0, t1: 0, binIdx: -1 });
  }
  for (let i = staying.length - 1; i >= want; i--) staying[i].leaving = true;
  hub.receivers = hub.receivers.filter((r) => !(r.leaving && r.state === 'idle'));
}

export function kickReceivers(s: Sim, hub: Hub): void {
  if (hub.status === 'closed') return;
  for (const rc of hub.receivers) {
    if (rc.state !== 'idle' || rc.leaving) continue;
    const lot = hub.dock.find((d) => !d.busy && (d.weighedAt === 0 || (d.unitsLeft > 0 && chooseBin(s, hub, d) >= 0)));
    if (!lot) return;
    lot.busy = true; rc.lot = lot;
    if (lot.weighedAt === 0) weigh(s, hub, rc, lot); else putaway(s, hub, rc, lot);
  }
}

/** Intake: weigh and grade; accepted = received - rejected; kilograms become whole packs plus trim; the batch is
 *  L<listing id> with use-by = harvest + shelf life. Source: farms/service.py (intake), :257-275. */
function weigh(s: Sim, hub: Hub, rc: Receiver, lot: DockLot): void {
  const l = lot.listing, sku = s.skus[l.skuId];
  rc.state = 'weighing'; rc.t0 = s.t;
  rc.t1 = s.t + ((hub.p.weighBaseMin + (hub.p.weighPer10KgMin * l.qtyG) / 10000) * 60) / hub.p.receiverSpeed;
  s.at(rc.t1, () => {
    const r = s.rIntake;
    const receivedG = Math.round(l.qtyG * Math.min(1 + s.p.overTolerance, r.range(0.97, 1.03)));
    // ASSUMPTION: the share rejected is exponential around params.rejectMean; a few lots are turned away whole.
    const all = r.next() < hub.p.rejectMean * 0.1;
    const frac = all ? 1 : Math.min(0.6, hub.p.rejectMean * r.exp(1));
    const rejectedG = Math.round(receivedG * frac);
    const { acceptedG, units, trimG } = unitsFromLot(receivedG, rejectedG, sku.grams);
    const batch: Batch = { id: ++s.ids.batch, code: `L${l.id}`, skuId: sku.id, hubId: hub.id, harvestDay: l.harvestDay, harvestT: l.harvestDay * DAY + 5 * HOUR,
      expiryDay: l.harvestDay + sku.shelfLifeDays, lifeLostS: 0, grade: frac < 0.04 ? 'A' : frac < 0.1 ? 'B' : 'C', farmId: l.farm.id, flaggedDay: -99 };
    // Case C6: chilled produce waiting outside the cold room ages faster, by Q10 at room temperature (rules/temperature.ts).
    if (sku.zone === 'chilled') ageBatch(batch, (outOfColdFactor(hub) - 1) * (s.t - lot.arrivedAt));
    lot.weighedAt = s.t; lot.units = units; lot.unitsLeft = units; lot.batch = batch; lot.receivedG = receivedG;
    l.status = 'received'; l.farm.receivedG += receivedG; l.farm.rejectedG += rejectedG;
    hub.expected.splice(hub.expected.indexOf(l), 1);
    hub.phys.received += units; hub.phys.dock += units;
    s.count(hub, 'lotsReceived'); s.count(hub, 'receivedG', receivedG); s.count(hub, 'rejectedG', rejectedG);
    s.count(hub, 'acceptedG', acceptedG); s.count(hub, 'trimG', trimG); s.count(hub, 'unitsReceived', units);
    s.count(hub, 'farmerPayout', (acceptedG / 1000) * l.pricePerKg);
    if (s.t >= l.dropFrom && s.t <= l.dropUntil) s.count(hub, 'lotsInSlot');
    s.emit('listing.received', hub, `${hub.code} dock: ${(receivedG / 1000).toFixed(1)} kg ${sku.item} from ${l.farm.name}, ${(rejectedG / 1000).toFixed(1)} kg rejected, ${units} packs, grade ${all ? 'reject' : batch.grade}`);
    putaway(s, hub, rc, lot);
  });
}

/** Bin order: the item's home bin, then bins already holding it, then the zone by (load, walk_seq). */
function chooseBin(s: Sim, hub: Hub, lot: DockLot): number {
  const sku = s.skus[lot.listing.skuId];
  if (!zoneUsable(hub, sku)) return -1;
  const order: number[] = [hub.homeBin[sku.id]];
  for (const it of hub.bySku.get(sku.id) ?? []) if (it.qty > 0 && !order.includes(it.binIdx)) order.push(it.binIdx);
  const rest = hub.bins.filter((b) => b.zone === sku.zone && !order.includes(b.idx)).sort((a, b) => a.units - b.units || a.walkSeq - b.walkSeq);
  for (const b of rest) order.push(b.idx);
  for (const idx of order) if (hub.bins[idx].capacity - hub.bins[idx].units > 0) return idx;
  return -1;
}

/** Putaway, portion by portion: each portion checks the bin's room and adds stock that is sellable at once. */
function putaway(s: Sim, hub: Hub, rc: Receiver, lot: DockLot): void {
  const done = () => { lot.busy = false; rc.lot = null; rc.state = 'idle'; rc.binIdx = -1; if (rc.leaving) hub.receivers = hub.receivers.filter((x) => x !== rc); kickReceivers(s, hub); };
  if (lot.unitsLeft <= 0) {
    hub.dock.splice(hub.dock.indexOf(lot), 1);
    s.sample(hub, 'dockToStock', (s.t - lot.arrivedAt) / 60);
    s.emit('goods.received', hub, `${hub.code}: lot ${lot.batch!.code} put away, ${lot.units} packs on sale`);
    done(); return;
  }
  const binIdx = chooseBin(s, hub, lot);
  if (binIdx < 0) { done(); return; }                            // no room in the zone: the packs wait on the dock
  rc.state = 'putaway'; rc.binIdx = binIdx; rc.t0 = s.t; rc.t1 = s.t + hub.p.putawayS / hub.p.receiverSpeed;
  s.at(rc.t1, () => {
    const bin = hub.bins[binIdx];
    const portion = Math.min(lot.unitsLeft, bin.capacity - bin.units);
    if (portion > 0 && zoneUsable(hub, s.skus[lot.listing.skuId])) {
      s.addStock(hub, binIdx, lot.listing.skuId, lot.batch!, portion);
      hub.phys.dock -= portion; hub.phys.shelf += portion; lot.unitsLeft -= portion;
      s.checkLow(hub, lot.listing.skuId);
    }
    putaway(s, hub, rc, lot);
  });
}

/** Extra ageing: seconds of shelf life lost, turned into whole days off the use-by date. */
export function ageBatch(batch: Batch, seconds: number): void {
  batch.lifeLostS += seconds;                                   // see rules/expiry.ts: hours come off the end of the use-by day
}

/** The code's demo farms: for each produce item a hub has under DEMO_SUPPLY_MIN_UNITS of, one lot arrives through
 *  the hub's ordinary intake. Source: app/demo_supply.py:50-63, 112-153; config.py:180-182. Used here only to
 *  stock a hub opened during the run. ASSUMPTION: the lots are 4x the demo size, enough for a first day. */
export function demoTopUp(s: Sim, hub: Hub): void {
  const demo = s.farms.filter((f) => f.demo);
  s.skus.forEach((sku, i) => {
    if (!sku.produce || s.atp(hub, sku.id) >= s.p.demoSupplyMinUnits) return;
    const shape = DEMO_LOTS.get(sku.item); if (!shape) return;
    const farm = demo[i % demo.length];
    const listing: Listing = { id: ++s.ids.listing, farm, hubId: hub.id, skuId: sku.id, qtyG: shape.kg * 4000, harvestDay: s.day - shape.days_since_harvest,
      status: 'listed', dropFrom: s.t, dropUntil: s.t + 3 * HOUR, arriveAt: s.t, noShow: false, requested: false,
      pricePerKg: Math.round((sku.price / sku.grams) * 1000 * s.p.farmShareOfPrice) };
    s.listings.push(listing); hub.expected.push(listing);
    s.count(hub, 'lotsListed'); s.count(hub, 'listedG', listing.qtyG);
    s.after(60 + i * 20, () => arriveAtHub(s, listing));
  });
}
