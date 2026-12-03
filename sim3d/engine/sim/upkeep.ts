// Flow G: keeping stock honest (SIM_SPEC 3.7), and the other clocks: expiry, unseen loss, counts, the cold room,
// and the planner that suggests new hub sites (Flow H).
import { makeRng, type Rng } from '../core/rng';
import { suggestSites } from '../rules/planning';
import { KIND_KEY, vehicleDayCostINR, vehicleOf } from '../rules/vehicles';
import { ambientFactor, inColdFactor, outOfColdFactor } from '../rules/temperature';
import { daysLeft, isExpired } from '../rules/expiry';
import type { Hub, StockItem } from '../model/types';
import { ageBatch } from './supply';
import { DAY, HOUR } from './time';
import type { Sim } from './sim';

const shrinkRng = new WeakMap<Hub, Rng>();

export function startUpkeep(s: Sim): void {
  s.every(() => s.p.expiryIntervalS, () => expiryJob(s));              // app/background.py: hourly (config.py:78)
  s.every(HOUR, () => shrink(s), HOUR / 2);
  s.every(600, () => { coldRoom(s); tidy(s); });
  s.every(60, () => { doCounts(s); staffClock(s); });
  s.every(1800, () => plan(s), 900);
  const daily = () => { scheduleCounts(s); s.at((s.day + 1) * DAY + 14 * HOUR, daily); };
  s.at(14 * HOUR, daily);
}

/** The expiry job: batches past their use-by are written off; batches within NEAR_EXPIRY_DAYS raise
 *  item.near_expiry, at most once per batch per day. Source: app/background.py, config.py:76-79.
 *  Units held for a customer or already promised to an order are left for their own step to settle. */
function expiryJob(s: Sim): void {
  const today = s.day;
  for (const hub of s.hubs) {
    for (const item of hub.items) {
      if (item.qty <= 0) continue;
      const b = item.batch, level = hub.levels[item.skuId];
      if (isExpired(b, s.t)) {
        const units = Math.min(item.qty - item.promised, level.onHand - level.reserved);
        if (units > 0) {
          s.writeOff(hub, item, units, 'expiry', Math.min(units, item.shelf));
          s.emit('stock.changed', hub, `${hub.code}: ${units} x ${s.skus[item.skuId].item} written off, past use-by`);
        }
      } else if (daysLeft(b, s.t) <= s.p.nearExpiryDays && b.flaggedDay !== today) {
        b.flaggedDay = today;
        s.count(hub, 'nearExpiryFlags');
        s.emit('item.near_expiry', hub, `${hub.code}: ${s.skus[item.skuId].item} batch ${b.code} has ${daysLeft(b, s.t)} day(s) left`);
      }
    }
    s.dropEmptyItems(hub);
  }
}

/** ASSUMPTION: a small share of units vanish unseen each day (params.shrinkPerDay): the system still counts them. */
function shrink(s: Sim): void {
  for (const hub of s.hubs) {
    let rng = shrinkRng.get(hub);
    if (!rng) shrinkRng.set(hub, (rng = makeRng(s.seed, `shrink:${hub.id}`)));
    const live = hub.items.filter((i) => i.shelf > 0);
    let total = 0;
    for (const i of live) total += i.shelf;
    const n = rng.poisson((total * hub.p.shrinkPerDay) / 24);
    for (let k = 0; k < n && total > 0; k++) {
      let x = rng.next() * total, hit: StockItem | null = null;
      for (const i of live) { x -= i.shelf; if (x < 0) { hit = i; break; } }
      if (!hit || hit.shelf <= 0) continue;
      hit.shelf--; total--; hub.phys.shelf--; hub.phys.lost++;
      s.count(hub, 'shrinkUnits');
    }
  }
}

/** Chilled stock ages by Q10 (rules/temperature.ts): in the cold room at 1× when it holds 4 °C, faster when it runs
 *  warm, and at room temperature while it is down (case C10). Chilled packs waiting on any dock age at room
 *  temperature, and ambient stock ages faster in a heat wave. Runs every 10 minutes. */
function coldRoom(s: Sim): void {
  for (const hub of s.hubs) {
    const extraIn = (inColdFactor(hub) - 1) * 600, extra = (outOfColdFactor(hub) - 1) * 600;
    const seen = new Set<number>();
    if (extraIn > 0) for (const item of hub.items) {
      if (item.qty <= 0 || s.skus[item.skuId].zone !== 'chilled' || seen.has(item.batch.id)) continue;
      seen.add(item.batch.id); ageBatch(item.batch, extraIn);
    }
    for (const lot of hub.dock) if (lot.batch && lot.unitsLeft > 0 && s.skus[lot.listing.skuId].zone === 'chilled' && !seen.has(lot.batch.id)) {
      seen.add(lot.batch.id); ageBatch(lot.batch, extra);
    }
    // Ambient produce (onion, potato, banana) is taken to keep its catalogue shelf life at up to 30 °C; in a heat wave
    // it ages by Q10 above that (ASSUMPTION: rules/temperature.ts, AMBIENT_REF_C).
    const extraAmb = (ambientFactor(hub) - 1) * 600;
    if (extraAmb > 0) for (const item of hub.items) {
      if (item.qty <= 0 || s.skus[item.skuId].zone !== 'ambient' || seen.has(item.batch.id)) continue;
      seen.add(item.batch.id); ageBatch(item.batch, extraAmb);
    }
  }
}

/** HLD: count fast movers daily, others weekly. ASSUMPTION: params.countsPerDay bins are counted each afternoon,
 *  moving round the shelves. */
function scheduleCounts(s: Sim): void {
  for (const hub of s.hubs) {
    const n = Math.round(hub.p.countsPerDay);
    for (let i = 0; i < n; i++) {
      const binIdx = (s.day * n + i) % hub.bins.length;
      s.countTasks.push({ hubId: hub.id, binIdx, blind: false, dueAt: s.t + i * 300 });
    }
  }
}
/** A count compares what is on the shelf with what the system holds. A difference worth at most
 *  COUNT_AUTO_APPROVE_VALUE applies at once; a bigger one waits for a manager.
 *  Source: app/modules/inventory/counts.py:210-221; config.py:75. */
function doCounts(s: Sim): void {
  if (!s.countTasks.length) return;
  const later = [];
  for (const task of s.countTasks) {
    if (task.dueAt > s.t) { later.push(task); continue; }
    const hub = s.hubById.get(task.hubId)!;
    let value = 0;
    const off: [StockItem, number][] = [];
    for (const item of hub.items) {
      if (item.binIdx !== task.binIdx || (item.qty <= 0 && item.shelf <= 0)) continue;
      s.count(hub, 'countLines');
      const diff = item.qty - (item.shelf + item.tote);          // units the system holds that are not there
      if (diff === 0) { s.count(hub, 'countMatched'); continue; }
      value += Math.abs(diff) * s.skus[item.skuId].price;
      off.push([item, diff]);
    }
    s.count(hub, 'countsDone'); s.count(hub, 'countDiffValue', value);
    const apply = () => {
      for (const [item, diff] of off) {
        const level = hub.levels[item.skuId];
        const units = Math.min(diff, item.qty - item.promised, level.onHand - level.reserved);
        if (units > 0) s.writeOff(hub, item, units, 'count', 0);
        if (diff < 0) {                                          // more on the shelf than in the books: the count puts it back
          const bin = hub.bins[item.binIdx];
          const found = Math.min(-diff, Math.max(0, bin.capacity - bin.units));
          if (found > 0) { item.qty += found; bin.units += found; level.onHand += found; hub.ledger[item.skuId] += found; hub.c.add('countFound', found); }
        }
      }
    };
    if (value <= s.p.countAutoApprove) apply();
    else {
      s.count(hub, 'countsWaiting');
      s.emit('count.needs_approval', hub, `${hub.code}: count of ${hub.bins[task.binIdx].code} is off by INR ${value.toFixed(0)}`);
      s.after(HOUR, () => { hub.c.add('countsWaiting', -1); apply(); });     // ASSUMPTION: a manager approves within the hour
    }
  }
  s.countTasks = later;
}

/** Lists the run adds to are kept short: vehicles that have arrived, and lots long since received. */
function tidy(s: Sim): void {
  if (s.movers.length) s.movers = s.movers.filter((m) => m.t1 > s.t - 60);
  if (s.listings.length > 600) s.listings = s.listings.filter((l) => l.status === 'listed' || l.dropUntil > s.t - 2 * DAY);
}

/** Staff hours, for utilisation. ASSUMPTION: staff are on shift 06:00-22:00 (HLD opening hours). */
function staffClock(s: Sim): void {
  const h = s.hourOfDay;
  if (h < 6 || h >= 22) return;
  for (const hub of s.hubs) {
    if (hub.status === 'closed') continue;
    hub.c.add('pickerShiftSeconds', hub.pickers.filter((p) => !p.leaving).length * 60);
    const onDuty = hub.agents.filter((a) => !a.leaving).length;
    hub.c.add('agentShiftSeconds', onDuty * 60);
    // What a minute on duty costs: the agent's pay, and the vehicle's loss of value and upkeep spread over the 16
    // hours the hub is open (energy is counted per km, in delivery.ts).
    hub.c.add('agentPay', (onDuty * hub.p.agentCostPerHour) / 60);
    const staff = hub.pickers.filter((p) => !p.leaving).length + hub.receivers.filter((r) => !r.leaving).length;
    hub.c.add('staffPay', (staff * hub.p.staffCostPerHour) / 60);
    hub.c.add('hubFixed', hub.p.hubFixedPerDay / (16 * 60));        // a day's rent and power, spread over the open hours
    hub.c.add('itCost', hub.p.itPerHubDay / (16 * 60));
    for (const a of hub.agents) {
      if (a.leaving) continue;
      const v = vehicleDayCostINR(vehicleOf(a.kind), 0, hub.p.inrPerKWh) / (16 * 60);
      hub.c.add('vehicleCost', v);
      hub.c.add(`spend_${KIND_KEY[a.kind]}`, v + hub.p.agentCostPerHour / 60);
    }
  }
}

/** Flow H: unmet[cell] = misses + 5 x requests; greedy choice of up to three sites outside every zone.
 *  Source: app/modules/network_planning/service.py:63-103; config.py:141, 216. */
function plan(s: Sim): void {
  const unmet = new Map<string, number>();
  for (const [cell, n] of s.misses) unmet.set(cell, n);
  for (const [cell, n] of s.requests) unmet.set(cell, (unmet.get(cell) ?? 0) + n * s.p.requestWeight);
  s.suggestions = unmet.size ? suggestSites(unmet, new Set(s.zones.keys()), 3, s.p.newSiteRadiusKm) : [];
}
