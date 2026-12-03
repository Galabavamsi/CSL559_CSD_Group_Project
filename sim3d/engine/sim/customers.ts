// Flow B: a customer looks up an address, shops, holds a cart, pays, and may cancel (SIM_SPEC 3.2).
import { makeRng, type Rng } from '../core/rng';
import { distanceKm, etaMinutes, project } from '../geo/distance';
import { cellOf } from '../geo/zones';
import { HOUR_SHARE, LINES_WEIGHTS, TWO_UNITS_CHANCE } from '../params';
import { inRescue, rescuePrice } from '../rules/rescue';
import { daysLeft, expiresAt, isExpired } from '../rules/expiry';
import type { Cluster, Hold, Hub, Job, Line, Order, StockItem, Task } from '../model/types';
import { DAY, HOUR } from './time';
import type { Sim } from './sim';
import { kickPickers } from './picking';
import { orderLost, paid, quoted, shopFailed, unitsWanted, type Household } from './households';

export function startCustomers(s: Sim): void {
  const hourTick = () => { scheduleHour(s); s.at((Math.floor(s.t / HOUR) + 1) * HOUR, hourTick); };
  s.at(0, hourTick);
  // The sweeper: releases holds that have run out, every SWEEP_INTERVAL_SECONDS (app/background.py; config.py:68).
  s.every(() => s.p.sweepS, () => sweepHolds(s));
}

/** Arrivals for the coming hour: Poisson per cluster, with the two-peak day (HLD p.11), the weekend factor
 *  (scripts/generate_sales.py:46) and the levers. Each customer has their own random stream, so the same person
 *  arrives at the same moment in a baseline run and in a hindered one. */
function scheduleHour(s: Sim): void {
  const hourIdx = Math.floor(s.t / HOUR), hod = hourIdx % 24, day = Math.floor(hourIdx / 24);
  if (hod < s.p.ordersHour0 || hod >= s.p.ordersHour1) return;
  if (s.p.householdMode) return;                                 // households shop for themselves (households.ts)
  const base = HOUR_SHARE[hod] * (s.isWeekend(day) ? s.p.weekendFactor : 1);
  let mult = s.p.demandMult * (s.p.festival ? s.p.festivalFactor : 1);
  if (hod >= 18 && hod <= 20) mult *= s.p.peakMult;
  for (const c of s.clusters) {
    // The ordinary day's customers are drawn first, from a stream no lever touches. A demand lever below 1 drops
    // some of them; above 1 it adds extra customers from a second stream. So the people who were coming anyway
    // come at the same moments in a baseline run and in a hindered one.
    const m = mult * (c.unserved ? s.p.newAreaMult : 1);
    const mean = c.lookups * base;
    const r = makeRng(s.seed, `arrivals:${c.idx}:${hourIdx}`);
    const n = r.poisson(mean);
    for (let i = 0; i < n; i++) {
      const at = hourIdx * HOUR + r.next() * HOUR, u = r.next();
      if (u >= m) continue;
      const who = `cust:${c.idx}:${hourIdx}:${i}`;
      s.at(at, () => lookup(s, c, makeRng(s.seed, who), false));
    }
    if (m > 1) {
      const rx = makeRng(s.seed, `arrivals-extra:${c.idx}:${hourIdx}`);
      const extra = rx.poisson(mean * (m - 1));
      for (let j = 0; j < extra; j++) {
        const at = hourIdx * HOUR + rx.next() * HOUR, who = `cust:${c.idx}:${hourIdx}:x${j}`;
        s.at(at, () => lookup(s, c, makeRng(s.seed, who), false));
      }
    }
  }
}

/** A household's shopping trip runs through the same flow as any customer: lookup, shop, hold, pay. */
export function shopAsHousehold(s: Sim, c: Cluster, r: Rng, h: Household): void { lookup(s, c, r, false, h); }

/** Step 1: address -> H3 cell -> the hub that owns the cell, or a miss (serviceability/service.py:179-240). */
function lookup(s: Sim, c: Cluster, r: Rng, isRetry: boolean, hh: Household | null = null): void {
  const p = hh ? { lat: hh.lat, lng: hh.lng } : s.scatter(c, r);
  const near = s.nearestHub(p.lat, p.lng);
  if (s.p.itDown || (s.p.itBlip > 0 && r.chance(s.p.itBlip))) {       // nothing reaches the server
    s.count(near, s.p.itDown ? 'outageLost' : 'failedCalls');
    if (hh) { shopFailed(s, hh, 'outage'); return; }
    if (!isRetry && r.chance(0.5)) retryAfterOutage(s, () => lookup(s, c, r, true), r);
    return;
  }
  const cell = cellOf(p.lat, p.lng);
  const hub = s.serving(cell);
  s.count(hub ?? near, 'lookups');                               // a served lookup belongs to its hub; a miss to the nearest one
  if (!hub) {
    // Unserved: the lookup is saved as a miss, and the customer may ask for delivery, which counts 5 in planning.
    s.count(near, 'misses');
    s.misses.set(cell, (s.misses.get(cell) ?? 0) + 1);
    if (r.chance(s.p.requestRate)) { s.count(near, 'requests'); s.requests.set(cell, (s.requests.get(cell) ?? 0) + 1); }
    if (hh) shopFailed(s, hh, 'unserved');
    return;
  }
  const km = distanceKm(hub.lat, hub.lng, p.lat, p.lng);
  s.count(hub, 'lookupsServed');
  const eta = etaMinutes(hub.status, km, s.p.packMinutes, s.p.minutesPerKm, s.p.busyPenaltyMin);
  s.count(hub, 'etaQuoteSum', eta);
  if (hh) quoted(hh, eta);
  s.count(hub, 'kmToHubSum', km);
  // Step 3: the shop. The customer wants 1-3 items (scripts/simulate_orders.py:41-56); an item with nothing to
  // promise is hidden, so that line is lost.
  const nLines = 1 + r.weighted(LINES_WEIGHTS);
  const weights = s.skus.map((k) => {
    if (!hub.levels[k.id].carried) return 0;
    const nb = nextBatch(s, hub, k.id);
    return k.popularity * s.taste(hub.id, k.id, s.day) * (nb && inRescue(daysLeft(nb.batch, s.t), 0, s.p.rescueWithinDays) ? 1 + s.p.rescueBoost : 1);
  });
  const wanted: { skuId: number; qty: number }[] = [];
  if (hh) {
    // A household fills its pantry: units drawn one at a time by the same weights, at most 6 different items.
    const units = unitsWanted(s, hh);
    for (let i = 0; i < units; i++) {
      const w = wanted.length >= 6 ? weights.map((x, k) => (wanted.some((l) => l.skuId === k) ? x : 0)) : weights;
      if (!w.some((x) => x > 0)) break;
      const k = r.weighted(w);
      const line = wanted.find((l) => l.skuId === k);
      if (line) line.qty++; else wanted.push({ skuId: k, qty: 1 });
    }
  } else for (let i = 0; i < nLines; i++) {
    const k = r.weighted(weights);
    if (weights[k] <= 0) continue;
    weights[k] = 0;
    wanted.push({ skuId: k, qty: r.chance(TWO_UNITS_CHANCE) ? 2 : 1 });
  }
  const cust: Cust = { hub, lat: p.lat, lng: p.lng, cell, km, r, wanted, retried: false, hh };
  const cart = buildCart(s, cust);
  if (!cart.length) { s.count(hub, 'emptyShop'); if (hh) shopFailed(s, hh, 'stockout'); return; }
  s.after(r.range(30, Math.max(31, s.p.browseMaxS)), () => attemptHold(s, cust, cart));
}
interface Cust { hub: Hub; lat: number; lng: number; cell: string; km: number; r: Rng; wanted: { skuId: number; qty: number }[]; retried: boolean; hh: Household | null }

function buildCart(s: Sim, c: Cust): Line[] {
  const lines: Line[] = [];
  for (const w of c.wanted) {
    const atp = s.atp(c.hub, w.skuId);
    if (atp <= 0) { s.count(c.hub, 'linesUnavailable'); continue; }
    const sku = s.skus[w.skuId];
    const nb = nextBatch(s, c.hub, w.skuId);
    const rescue = !!nb && inRescue(daysLeft(nb.batch, s.t), 0, s.p.rescueWithinDays);
    lines.push({ skuId: w.skuId, qty: Math.min(w.qty, atp), listPrice: sku.price, unitPrice: sku.price,
      shownPrice: rescue ? rescuePrice(sku.price, s.p.rescueDiscount) : sku.price });
  }
  return lines;
}
/** The batch FEFO would take next for this item: earliest use-by, then nearest bin, with units not yet promised. */
export function nextBatch(s: Sim, hub: Hub, skuId: number): StockItem | null {
  const list = hub.bySku.get(skuId);
  if (!list) return null;
  let best: StockItem | null = null;
  for (const it of list) {
    if (it.qty - it.promised <= 0 || isExpired(it.batch, s.t)) continue;
    const a = expiresAt(it.batch), b = best ? expiresAt(best.batch) : Infinity;
    if (!best || a < b || (a === b && hub.bins[it.binIdx].walkSeq < hub.bins[best.binIdx].walkSeq)) best = it;
  }
  return best;
}

/** Step 4: hold the whole cart for 10 minutes, all or nothing. One conditional check per line:
 *  on_hand - reserved - buffer >= qty. Source: app/modules/inventory/service.py:135-209. */
function attemptHold(s: Sim, c: Cust, cart: Line[]): void {
  const hub = c.hub;
  if (s.p.itDown) { s.count(hub, 'outageLost'); if (c.hh) shopFailed(s, c.hh, 'outage'); return; }
  if (hub.status === 'closed') { s.count(hub, 'holdRefused'); if (c.hh) shopFailed(s, c.hh, 'stockout'); return; }
  const ok = cart.every((l) => s.atp(hub, l.skuId) >= l.qty);
  if (!ok) {
    s.count(hub, 'holdRefused');                                 // 409 insufficient_stock: nothing is held
    if (!c.retried && c.r.chance(s.p.retryRate)) {
      c.retried = true;
      s.after(20, () => { const again = buildCart(s, c); if (again.length) attemptHold(s, c, again); else { s.count(hub, 'emptyShop'); if (c.hh) shopFailed(s, c.hh, 'stockout'); } });
    } else if (c.hh) shopFailed(s, c.hh, 'stockout');
    return;
  }
  for (const l of cart) hub.levels[l.skuId].reserved += l.qty;
  const hold: Hold = { id: ++s.ids.hold, hubId: hub.id, lines: cart, status: 'held', heldAt: s.t, expiresAt: s.t + s.p.holdMinutes * 60 };
  s.holds.push(hold); hub.holds++;
  s.count(hub, 'holdsMade');
  // Step 5: pay, release, or walk away.
  const u = c.r.next();
  if (u < s.p.abandonRate) { if (c.hh) shopFailed(s, c.hh, 'abandoned'); return; }   // never paid: the sweeper frees the units
  if (u < s.p.abandonRate + s.p.releaseRate) { s.after(c.r.range(30, 180), () => { endHold(s, hub, hold, 'released'); if (c.hh) shopFailed(s, c.hh, 'abandoned'); }); return; }
  s.after(c.r.range(s.p.payMinMin, Math.max(s.p.payMinMin + 0.1, s.p.payMaxMin)) * 60, () => pay(s, c, hold, false));
}

function endHold(s: Sim, hub: Hub, hold: Hold, as: 'released' | 'expired' | 'cancelled'): void {
  if (hold.status !== 'held') return;
  hold.status = as;
  for (const l of hold.lines) { hub.levels[l.skuId].reserved -= l.qty; s.checkLow(hub, l.skuId); }
  hub.holds--;
  s.count(hub, as === 'expired' ? 'holdsExpired' : 'holdsReleased');
}
function sweepHolds(s: Sim): void {
  if (!s.holds.length) return;
  let live = 0;
  for (const h of s.holds) {
    if (h.status === 'held' && h.expiresAt <= s.t) endHold(s, s.hubById.get(h.hubId)!, h, 'expired');
    if (h.status === 'held') s.holds[live++] = h;
  }
  s.holds.length = live;
}

/** Payment: writes the order (`confirmed`), the pick job (`created`) and the pick tasks. The order is priced by the
 *  batches FEFO will take; a bill dearer than the one shown is refused (409 price_changed).
 *  Source: app/modules/orders/service.py:160-222. */
function pay(s: Sim, c: Cust, hold: Hold, secondTry: boolean): void {
  const hub = c.hub;
  // 409 hold_expired: the hold has run out, whether or not the sweeper has passed yet (inventory/service.py:220)
  if (hold.status === 'held' && hold.expiresAt <= s.t) endHold(s, hub, hold, 'expired');
  if (hold.status !== 'held') { s.count(hub, 'holdExpiredRefusal'); if (c.hh) shopFailed(s, c.hh, 'stockout'); return; }
  if (s.p.payFail || s.p.itDown) {
    s.count(hub, 'payFailed');
    if (!secondTry) s.after(120, () => pay(s, c, hold, true));   // one more try; after that the hold runs out
    else if (c.hh) shopFailed(s, c.hh, 'outage');
    return;
  }
  const order: Order = {
    id: `O-${++s.ids.order}`, n: s.ids.order, hubId: hub.id, lat: c.lat, lng: c.lng, ...project(c.lat, c.lng), cell: c.cell,
    lines: hold.lines, status: 'confirmed', hold, job: null, trip: null, units: 0, kg: 0, value: 0,
    etaQuoteMin: etaMinutes(hub.status, c.km, s.p.packMinutes, s.p.minutesPerKm, s.p.busyPenaltyMin), crateSlot: -1,
    tPaid: s.t, tPacked: 0, tPooled: 0, tOut: 0, tDone: 0, harvestT: s.t, farmId: 0,
  };
  const job: Job = { id: ++s.ids.job, order, hubId: hub.id, state: 'created', tote: '', createdAt: s.t, pickingAt: 0, packedAt: 0,
    handedAt: 0, tasks: [], unitsOrdered: 0, unitsPicked: 0, picker: null };
  let shown = 0, bill = 0;
  const shorts: number[] = [];
  for (const l of hold.lines) {
    const { picks, short } = allocate(s, hub, l.skuId, l.qty, null);
    for (const [item, qty] of picks) {
      item.promised += qty;
      job.tasks.push({ id: ++s.ids.task, job, item, skuId: l.skuId, qty, status: 'pending' });
      const price = inRescue(daysLeft(item.batch, s.t), 0, s.p.rescueWithinDays) ? rescuePrice(l.listPrice, s.p.rescueDiscount) : l.listPrice;
      bill += qty * price;
    }
    shown += l.qty * l.shownPrice;
    if (short > 0) bill += short * l.listPrice;
    shorts.push(short);
  }
  if (bill > shown + 1e-9) {                                     // 409 price_changed: the cheaper batch was sold meanwhile
    for (const t of job.tasks) t.item!.promised -= t.qty;
    s.count(hub, 'priceChanged');
    endHold(s, hub, hold, 'released');
    if (c.hh) shopFailed(s, c.hh, 'stockout');
    return;
  }
  // Lines with no stock are born short, and their units come off the order (inventory/service.py:357-364).
  hold.lines.forEach((l, i) => {
    const short = shorts[i];
    job.unitsOrdered += l.qty;
    if (short > 0) { hub.levels[l.skuId].reserved -= short; l.qty -= short; s.count(hub, 'shortDropped', short); }
    l.unitPrice = l.shownPrice;
  });
  hold.status = 'confirmed'; hub.holds--;
  order.job = job;
  order.units = hold.lines.reduce((n, l) => n + l.qty, 0);
  order.kg = hold.lines.reduce((n, l) => n + (l.qty * s.skus[l.skuId].grams) / 1000, 0);
  order.value = hold.lines.reduce((n, l) => n + l.qty * l.unitPrice, 0);
  hub.created.push(job);
  s.recentOrders.push(order);
  if (s.recentOrders.length > 400) s.recentOrders.splice(0, 100);
  s.count(hub, 'holdsPaid'); s.count(hub, 'orders');
  if (c.hh) paid(s, c.hh, order);
  s.emit('order.paid', hub, `${order.id} paid at ${hub.code}: ${order.units} units, INR ${order.value}`);
  s.refreshBusy(hub);
  kickPickers(s, hub);
  // Step 6: a customer may cancel while the order is `confirmed`; there is no "picking" status for them.
  if (c.r.chance(s.p.cancelRate)) s.after(c.r.range(20, 120), () => cancelOrder(s, hub, order));
}

function cancelOrder(s: Sim, hub: Hub, order: Order): void {
  const job = order.job!;
  if (order.status !== 'confirmed' || job.state !== 'created') return;     // a picker has it, or it is packed
  job.state = 'cancelled'; order.status = 'cancelled'; order.hold.status = 'cancelled';
  hub.created.splice(hub.created.indexOf(job), 1);
  for (const t of job.tasks) { if (t.status === 'pending' && t.item) t.item.promised -= t.qty; t.status = 'cancelled'; }
  for (const l of order.lines) { hub.levels[l.skuId].reserved -= l.qty; s.checkLow(hub, l.skuId); }
  s.count(hub, 'ordersCancelled');
  if (order.hh !== undefined) { const h = s.households[order.hh]; h.pending = false; shopFailed(s, h, 'abandoned'); }
  s.emit('order.cancelled', hub, `${order.id} cancelled before picking`);
  s.refreshBusy(hub);
}

/** FEFO allocation: stock with units left and use-by >= today, by (use-by, walk_seq), minus units already promised.
 *  Returns the picks and how many units could not be found. Source: app/modules/inventory/service.py:767-798. */
export function allocate(s: Sim, hub: Hub, skuId: number, qty: number, exclude: StockItem | null, excludeBin = -1): { picks: [StockItem, number][]; short: number } {
  const items = (hub.bySku.get(skuId) ?? []).filter((i) => i.qty > 0 && !isExpired(i.batch, s.t) && i !== exclude && i.binIdx !== excludeBin)
    .sort((a, b) => expiresAt(a.batch) - expiresAt(b.batch) || hub.bins[a.binIdx].walkSeq - hub.bins[b.binIdx].walkSeq || a.id - b.id);
  const picks: [StockItem, number][] = [];
  let remaining = qty;
  for (const item of items) {
    if (remaining === 0) break;
    const free = item.qty - item.promised;
    if (free <= 0) continue;
    const take = Math.min(free, remaining);
    picks.push([item, take]);
    remaining -= take;
  }
  return { picks, short: remaining };
}

function retryAfterOutage(s: Sim, fn: () => void, r: Rng): void {
  const wait = r.range(60, 600);
  const again = () => { if (s.p.itDown) s.after(60, again); else s.after(wait, fn); };
  s.after(60, again);
}
export type { Task };
