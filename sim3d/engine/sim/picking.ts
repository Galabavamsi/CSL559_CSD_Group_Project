// Flow C: picking and packing (SIM_SPEC 3.3). Pickers claim the oldest order, or three at once when four or more
// wait; walk the bins in walk_seq order; scan; report an empty shelf; pack the bag into a crate slot.
import { offerFor } from '../rules/substitute';
import { isExpired } from '../rules/expiry';
import type { Hub, Job, Picker, Task } from '../model/types';
import { allocate } from './customers';
import { formTrips } from './delivery';
import type { Sim } from './sim';
import { orderLost } from './households';

const TOTES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Match the number of pickers to the setting. A picker who is mid-walk finishes it before leaving. */
export function resizePickers(s: Sim, hub: Hub): void {
  const want = Math.round(hub.p.pickers);
  const staying = hub.pickers.filter((p) => !p.leaving);
  for (let i = staying.length; i < want; i++) {
    const back = hub.pickers.find((p) => p.leaving);
    if (back) { back.leaving = false; continue; }
    hub.pickers.push({ id: ++s.ids.staff, hubId: hub.id, state: 'idle', jobs: [], leaving: false, seq: 0, fromSeq: 0, toSeq: 0, t0: 0, t1: 0, furthest: 0, busySince: 0, token: 0 });
  }
  for (let i = staying.length - 1; i >= want; i--) staying[i].leaving = true;
  hub.pickers = hub.pickers.filter((p) => !(p.leaving && p.state === 'idle'));
}

export function kickPickers(s: Sim, hub: Hub): void {
  if (hub.status === 'closed' || s.p.itDown) return;
  for (const p of hub.pickers) if (p.state === 'idle' && !p.leaving && hub.created.length) claim(s, hub, p);
}

/** Single-order picking off-peak, batch picking at peak: with at least BATCH_PICK_BACKLOG orders waiting, claim the
 *  oldest BATCH_SIZE, one tote each. Source: app/modules/pickpack/service.py:64-95; config.py:111-112. */
function claim(s: Sim, hub: Hub, p: Picker): void {
  const wanted = hub.p.batchPickingOn && hub.created.length >= hub.p.batchPickBacklog ? Math.round(hub.p.batchSize) : 1;
  p.jobs = hub.created.splice(0, wanted);
  p.jobs.forEach((job, i) => {
    job.state = 'picking'; job.pickingAt = s.t; job.tote = TOTES[i]; job.picker = p;
    s.sample(hub, 'queueWait', s.t - job.createdAt);
  });
  hub.picking += p.jobs.length;
  s.count(hub, 'walks'); s.count(hub, 'ordersWalked', p.jobs.length);
  p.state = 'claiming'; p.busySince = s.t; p.furthest = 0; p.seq = 0;
  s.after(hub.p.claimS / hub.p.pickSpeed, () => nextStop(s, hub, p));
}

/** One route for every tote, sorted by (walk_seq, tote). Source: pickpack/service.py:98-108. */
function pendingRoute(hub: Hub, p: Picker): Task[] {
  const out: Task[] = [];
  for (const job of p.jobs) for (const t of job.tasks) if (t.status === 'pending' && t.item) out.push(t);
  return out.sort((a, b) => hub.bins[a.item!.binIdx].walkSeq - hub.bins[b.item!.binIdx].walkSeq || (a.job.tote < b.job.tote ? -1 : a.job.tote > b.job.tote ? 1 : 0) || a.id - b.id);
}

function nextStop(s: Sim, hub: Hub, p: Picker): void {
  const route = pendingRoute(hub, p);
  if (!route.length) { walkTo(s, hub, p, 0, () => packNext(s, hub, p, 0)); return; }
  // carry on outward first; a line moved to a bin already passed is fetched on the way back
  const ahead = route.find((t) => hub.bins[t.item!.binIdx].walkSeq >= p.seq) ?? route[route.length - 1];
  const seq = hub.bins[ahead.item!.binIdx].walkSeq;
  walkTo(s, hub, p, seq, () => scan(s, hub, p, ahead));
}

/** Walking: ASSUMPTION walkStepS per walk_seq step. A walk out to the furthest bin and back is 2 x the furthest
 *  walk_seq, the repository's own walking model (scripts/compare_picking.py:29-32). */
function walkTo(s: Sim, hub: Hub, p: Picker, seq: number, then: () => void): void {
  const steps = Math.abs(seq - p.seq);
  p.state = seq === 0 && steps > 0 ? 'walking' : steps > 0 ? 'walking' : p.state;
  p.fromSeq = p.seq; p.toSeq = seq; p.t0 = s.t; p.t1 = s.t + (steps * hub.p.walkStepS) / hub.p.pickSpeed;
  s.count(hub, 'walkSteps', steps);
  s.at(p.t1, () => { p.seq = seq; p.furthest = Math.max(p.furthest, seq); then(); });
}

function scan(s: Sim, hub: Hub, p: Picker, task: Task): void {
  if (task.status !== 'pending') { nextStop(s, hub, p); return; }
  if (s.p.itDown) { p.state = 'blocked'; s.after(30, () => scan(s, hub, p, task)); return; }     // the handheld cannot reach the server
  p.state = 'scanning'; p.t0 = s.t; p.t1 = s.t + (task.qty * hub.p.scanS) / hub.p.pickSpeed;
  s.at(p.t1, () => {
    const item = task.item!;
    const expired = isExpired(item.batch, s.t);                  // an expired batch is refused at the scan
    const found = expired ? 0 : Math.min(task.qty, item.shelf);
    if (found > 0) { item.shelf -= found; item.tote += found; hub.phys.shelf -= found; hub.phys.tote += found; s.count(hub, 'scansOk', found); }
    if (found < task.qty) reportShort(s, hub, task, found, expired); else task.status = 'picked';
    nextStop(s, hub, p);
  });
}

/** "Not on shelf", in the code's own order (app/modules/pickpack/service.py:280-349):
 *  1. the found units stay a picked line; the missing units leave the count (inventory write_off_missing), but
 *     never units that sit in a tote;
 *  2. spare = on hand - what everyone else holds; only that much may move to another bin;
 *  3. the line moves to other bins, never this bin again, even another batch of it;
 *  4. what cannot move is dropped: its hold is freed and the units refunded (order.line_dropped);
 *  5. the rest of this bin's count is wrong too: every batch of the item in the bin loses the units no unpacked
 *     order covers, but never so many that on hand falls under what is held (inventory write_off_unpromised);
 *  6. a substitute may be offered, and a blind count of the bin opens.
 *  ASSUMPTION: a batch refused at the scan because it expired is written off as expiry, and only that batch is
 *  avoided: the fresh batch beside it in the bin is really there. */
function reportShort(s: Sim, hub: Hub, task: Task, found: number, expired: boolean): void {
  const item = task.item!, job = task.job, missing = task.qty - found, sku = s.skus[task.skuId], level = hub.levels[task.skuId];
  s.count(hub, 'shortEvents'); s.count(hub, 'scansShort', missing);
  task.qty = found; task.status = found > 0 ? 'picked' : 'short';
  item.promised -= missing;
  const own = Math.min(missing, item.qty - item.tote);
  if (own > 0) s.writeOff(hub, item, own, expired ? 'expiry' : 'not_found', expired ? Math.min(own, item.shelf) : 0);

  const spare = Math.max(0, level.onHand - (level.reserved - missing));
  const wanted = Math.min(missing, spare);
  let moved = 0;
  if (wanted > 0) {
    const { picks } = allocate(s, hub, task.skuId, wanted, item, expired ? -1 : item.binIdx);
    for (const [other, qty] of picks) {
      other.promised += qty; moved += qty;
      job.tasks.push({ id: ++s.ids.task, job, item: other, skuId: task.skuId, qty, status: 'pending' });
    }
    s.count(hub, 'shortMoved', moved);
  }
  const lost = missing - moved;
  const line = job.order.lines.find((l) => l.skuId === task.skuId)!;
  if (lost > 0) {
    level.reserved -= lost; line.qty -= lost;
    s.count(hub, 'shortDropped', lost); s.count(hub, 'refunds', lost * line.unitPrice);
    s.emit('order.line_dropped', hub, `${job.order.id}: ${lost} x ${sku.item} not on the shelf, refunded`);
  }
  if (!expired) {
    for (const it of hub.bySku.get(task.skuId) ?? []) {
      if (it.binIdx !== item.binIdx) continue;
      const take = Math.min(it.qty - it.promised, level.onHand - level.reserved);
      if (take > 0) s.writeOff(hub, it, take, 'not_found', 0);
    }
    if (!s.countTasks.some((c) => c.hubId === hub.id && c.binIdx === item.binIdx)) {
      s.countTasks.push({ hubId: hub.id, binIdx: item.binIdx, blind: true, dueAt: s.t + hub.p.countDelayMin * 60 });
    }
  }
  if (lost <= 0) return;
  // a substitute: same category, enough to sell, no dearer, nearest in price (pickpack/service.py:183-207)
  const cands = s.skus.filter((k) => k.category === sku.category && k.id !== sku.id && k.price <= sku.price)
    .map((k) => ({ skuId: k.id, name: k.name, price: k.price, atp: s.atp(hub, k.id) }));
  const offer = offerFor(lost, sku.price, cands);
  if (!offer) return;
  s.count(hub, 'subOffers');
  if (!s.rPick.chance(hub.p.substituteAccept)) return;
  const got = allocate(s, hub, offer.skuId, lost, null);
  if (got.short > 0) return;
  hub.levels[offer.skuId].reserved += lost;
  for (const [other, qty] of got.picks) { other.promised += qty; job.tasks.push({ id: ++s.ids.task, job, item: other, skuId: offer.skuId, qty, status: 'pending' }); }
  job.order.lines.push({ skuId: offer.skuId, qty: lost, listPrice: offer.price, unitPrice: offer.price, shownPrice: offer.price });
  s.count(hub, 'subAccepted'); s.count(hub, 'refunds', -lost * offer.price);
  s.emit('order.line_substituted', hub, `${job.order.id}: ${sku.item} replaced by ${offer.name}`);
}

function freeSlot(hub: Hub): number {
  const cap = Math.min(hub.crate.length, Math.round(hub.p.stagingBags));
  let used = 0;
  for (const o of hub.crate) if (o) used++;
  if (used >= cap) return -1;
  return hub.crate.findIndex((o) => o === null);
}

function packNext(s: Sim, hub: Hub, p: Picker, i: number): void {
  if (i >= p.jobs.length) { finishWalk(s, hub, p); return; }
  const slot = freeSlot(hub);
  if (slot < 0) {                                                // ASSUMPTION: packing waits when the staging shelves are full
    p.state = 'blocked'; p.token = i; p.t0 = s.t;
    if (!hub.packBlocked.includes(p)) hub.packBlocked.push(p);
    return;
  }
  // the slot is taken now, so two pickers never pack for the same free slot
  hub.crate[slot] = p.jobs[i].order; p.jobs[i].order.crateSlot = slot;
  p.state = 'packing'; p.t0 = s.t; p.t1 = s.t + (hub.p.packS + (i > 0 ? hub.p.packExtraToteS : 0)) / hub.p.pickSpeed;
  s.at(p.t1, () => { pack(s, hub, p.jobs[i]); packNext(s, hub, p, i + 1); });
}
/** A crate slot came free: a picker who was waiting to pack carries on. */
export function resumeBlockedPackers(s: Sim, hub: Hub): void {
  while (hub.packBlocked.length && freeSlot(hub) >= 0) {
    const p = hub.packBlocked.shift()!;
    s.count(hub, 'packBlockedSeconds', s.t - p.t0);
    packNext(s, hub, p, p.token);
  }
}

/** Pack into a crate slot: the sale is committed (on hand down, reserved down, ledger `sale`); the job is `packed`,
 *  or `cancelled` when nothing was found; the order is `packed`, and trip forming runs at once.
 *  Source: app/modules/pickpack/service.py (pack), fulfilment/service.py:274-301 for what the metrics count. */
function pack(s: Sim, hub: Hub, job: Job): void {
  const order = job.order;
  let picked = 0, kg = 0, value = 0, harvestT = Infinity, farmId = 0;
  for (const t of job.tasks) {
    if (t.status !== 'picked' || t.qty <= 0) continue;
    const item = t.item!, sku = s.skus[t.skuId], line = order.lines.find((l) => l.skuId === t.skuId)!;
    item.qty -= t.qty; item.promised -= t.qty; item.tote -= t.qty;
    hub.bins[item.binIdx].units -= t.qty;
    hub.levels[t.skuId].onHand -= t.qty; hub.levels[t.skuId].reserved -= t.qty; hub.ledger[t.skuId] -= t.qty;
    hub.phys.tote -= t.qty; hub.phys.bag += t.qty;
    const day = s.day;
    hub.sales[t.skuId].set(day, (hub.sales[t.skuId].get(day) ?? 0) + t.qty);
    picked += t.qty; kg += (t.qty * sku.grams) / 1000; value += t.qty * line.unitPrice;
    s.count(hub, 'salesValue', t.qty * line.listPrice);
    if (line.unitPrice < line.listPrice) { s.count(hub, 'rescueUnitsSold', t.qty); s.count(hub, 'rescueGivenUp', t.qty * (line.listPrice - line.unitPrice)); }
    if (item.batch.harvestT < harvestT) { harvestT = item.batch.harvestT; farmId = item.batch.farmId; }
    s.checkLow(hub, t.skuId);
  }
  job.unitsPicked = picked; job.packedAt = s.t;
  s.count(hub, 'unitsOrdered', job.unitsOrdered); s.count(hub, 'unitsPicked', picked);
  s.count(hub, 'unitsSold', picked); s.count(hub, 'kgSold', kg); s.count(hub, 'revenue', value);
  hub.picking--;
  order.hold.status = 'fulfilled';
  if (picked === 0) {
    job.state = 'cancelled'; order.status = 'cancelled';
    hub.crate[order.crateSlot] = null; order.crateSlot = -1;     // the slot kept for this bag is free again
    s.count(hub, 'jobsCancelledAtPack');
    if (order.hh !== undefined) orderLost(s, s.households[order.hh]);
    s.emit('fulfilment.state_changed', hub, `${order.id} cancelled at pack: nothing was on the shelf`);
  } else {
    job.state = 'packed'; order.status = 'packed'; order.tPacked = s.t; order.units = picked; order.kg = kg; order.value = value;
    order.harvestT = harvestT; order.farmId = farmId;
    hub.waiting.push(order);
    s.count(hub, 'jobsPacked');
    s.sample(hub, 'toPack', job.packedAt - job.createdAt); s.sample(hub, 'claimToPack', job.packedAt - job.pickingAt);
    s.emit('fulfilment.state_changed', hub, `${order.id} packed into S-${String(order.crateSlot + 1).padStart(2, '0')}`);
    // A packed bag waiting longer than RIDER_WAIT_MINUTES for a rider is listed as late (config.py:108).
    s.after(hub.p.riderWaitMin * 60, () => { if (job.state === 'packed') s.count(hub, 'lateBags'); });
  }
  s.refreshBusy(hub);
  formTrips(s, hub);
  if (picked === 0) resumeBlockedPackers(s, hub);
}

function finishWalk(s: Sim, hub: Hub, p: Picker): void {
  s.count(hub, 'pickerSeconds', s.t - p.busySince);              // claim to pack; a batch's orders counted once
  p.jobs = []; p.state = 'idle'; p.seq = 0; p.fromSeq = 0; p.toSeq = 0;
  if (p.leaving) { hub.pickers = hub.pickers.filter((x) => x !== p); return; }
  if (hub.created.length && hub.status !== 'closed' && !s.p.itDown) claim(s, hub, p);
}
