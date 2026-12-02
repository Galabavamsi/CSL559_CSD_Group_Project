// EVERY METRIC, in one registry. The tiles, "why is this red?", the causal graph, docs/METRICS.md and the headless
// reports are all built from this list, so the screen and the documents cannot disagree.
// IDs follow sim3d-brief/research/metrics_catalogue.md (C, I, F, P, D, S, N, T; Y = docs only; Z = gaps).
import { percentile } from './percentile';
import type { CounterName, SampleName } from './counters';
import type { Hub } from '../model/types';
import { inRescue } from '../rules/rescue';
import { KIND_KEY, VEHICLES } from '../rules/vehicles';
import { accountsOf } from '../accounts';
import { daysLeft, isExpired } from '../rules/expiry';
import { wapeByHub } from '../sim/supply';
import type { Sim } from '../sim/sim';
import { DAY } from '../sim/time';

export type Stage = 'customer' | 'inventory' | 'farm' | 'picking' | 'delivery' | 'supply' | 'network' | 'platform' | 'money';
import type { Target, Unit } from './format';
export type { Target, Unit };
export interface MetricDef {
  id: string; code: string; name: string; stage: Stage; unit: Unit; formula: string; source: string;
  kind: 'code' | 'hld' | 'docs' | 'gap' | 'sim';          // computed by the app's code / HLD only / docs only / gap / simulator estimate
  window: 'hour' | 'run' | 'now';
  board?: number;                                          // 1-11: its place on the ops page's KPI board
  build?: Target; hld?: Target;
  better: 'up' | 'down' | 'none';
  note?: string;
  compute(c: Ctx): number | null;
  parts?(c: Ctx): { num: number; den: number; numLabel: string; denLabel: string };
}
export interface Ctx {
  s: Sim; hubs: Hub[]; windowS: number;                    // windowS: Infinity = the whole run
  d(name: CounterName): number;                            // a tally's growth over the window, summed over the hubs
  smp(name: SampleName): number[];                         // duration samples in the window, from every hub
  days: number;                                            // length of the window in days
}

export function makeCtx(s: Sim, hubs: Hub[], windowS: number): Ctx {
  const since = Math.max(s.metricsFrom, Number.isFinite(windowS) ? s.t - windowS : s.metricsFrom);
  return {
    s, hubs, windowS,
    d(name) { let x = 0; for (const h of hubs) x += h.c.v[CIX[name]] - (Number.isFinite(windowS) ? h.c.at(name, windowS) : h.c.base[CIX[name]]); return x; },
    smp(name) { const out: number[] = []; for (const h of hubs) h.c.samples[name].collect(since, out); return out; },
    days: tradingDays(since, s.t),
  };
}
import { CI as CIX } from './counters';
/** Days of trading in a stretch of time: the hours inside 06:00-22:00, divided by 16. A report that starts at
 *  05:00 and ends at midnight is then one day, not 0.79 of one. */
function tradingDays(t0: number, t1: number): number {
  let hours = 0;
  for (let d = Math.floor(t0 / DAY); d <= Math.floor(t1 / DAY); d++) {
    const a = Math.max(t0, d * DAY + 6 * 3600), b = Math.min(t1, d * DAY + 22 * 3600);
    if (b > a) hours += (b - a) / 3600;
  }
  return Math.max(hours / 16, 1 / 960);
}

const ratio = (num: number, den: number): number | null => (den > 0 ? num / den : null);
const M: MetricDef[] = [];
type Opt = Partial<Pick<MetricDef, 'board' | 'build' | 'hld' | 'note' | 'window'>>;
function def(id: string, code: string, name: string, stage: Stage, unit: Unit, kind: MetricDef['kind'], better: MetricDef['better'],
  formula: string, source: string, compute: MetricDef['compute'], opt: Opt = {}, parts?: MetricDef['parts']): void {
  M.push({ id, code, name, stage, unit, kind, better, formula, source, compute, parts, window: opt.window ?? 'hour', ...opt });
}
/** A metric that is one tally divided by another. */
function rate(id: string, code: string, name: string, stage: Stage, unit: Unit, kind: MetricDef['kind'], better: MetricDef['better'],
  num: CounterName[], den: CounterName[], numLabel: string, denLabel: string, source: string, opt: Opt = {}, scale = 1): void {
  const sum = (c: Ctx, names: CounterName[]) => names.reduce((x, n) => x + c.d(n), 0);
  def(id, code, name, stage, unit, kind, better, `${numLabel} ÷ ${denLabel}`, source,
    (c) => { const r = ratio(sum(c, num), sum(c, den)); return r === null ? null : r * scale; }, opt,
    (c) => ({ num: sum(c, num), den: sum(c, den), numLabel, denLabel }));
}
function tally(id: string, code: string, name: string, stage: Stage, unit: Unit, kind: MetricDef['kind'], better: MetricDef['better'],
  names: CounterName[], formula: string, source: string, opt: Opt = {}, scale = 1): void {
  def(id, code, name, stage, unit, kind, better, formula, source, (c) => names.reduce((x, n) => x + c.d(n), 0) * scale, opt);
}
function pct(id: string, code: string, name: string, stage: Stage, unit: Unit, kind: MetricDef['kind'], sample: SampleName, q: number, formula: string, source: string, opt: Opt = {}): void {
  def(id, code, name, stage, unit, kind, 'down', formula, source, (c) => { const v = c.smp(sample); return v.length ? percentile(v, q) : null; }, opt,
    (c) => ({ num: c.smp(sample).length, den: 1, numLabel: 'samples in the window', denLabel: '' }));
}
const state = (id: string, code: string, name: string, stage: Stage, unit: Unit, kind: MetricDef['kind'], better: MetricDef['better'],
  formula: string, source: string, compute: MetricDef['compute'], opt: Opt = {}, parts?: MetricDef['parts']) =>
  def(id, code, name, stage, unit, kind, better, formula, source, compute, { window: 'now', ...opt }, parts);

// helpers over current state
const carried = (c: Ctx) => { let n = 0; for (const h of c.hubs) for (const l of h.levels) if (l.carried) n++; return n; };
const outOfStock = (c: Ctx) => { let n = 0; for (const h of c.hubs) h.levels.forEach((l, k) => { if (l.carried && c.s.atp(h, k) <= 0) n++; }); return n; };
const sumHubs = (c: Ctx, f: (h: Hub) => number) => c.hubs.reduce((x, h) => x + f(h), 0);
const onHand = (c: Ctx) => sumHubs(c, (h) => h.levels.reduce((x, l) => x + l.onHand, 0));
const zoneFill = (c: Ctx, zone: string) => { let u = 0, cap = 0; for (const h of c.hubs) for (const b of h.bins) if (b.zone === zone) { u += b.units; cap += b.capacity; } return ratio(u, cap); };

// =========================================================================== 4.1 The KPI board (11 figures)
const F = 'app/modules/fulfilment/service.py:274-301';
pct('orderToPackedP90', 'P1', 'Order to packed (p90)', 'picking', 's', 'code', 'toPack', 0.9, 'p90 of packed_at − created_at over packed jobs', F,
  { board: 1, build: { op: '<=', value: 120 }, hld: { op: '<=', value: 300 } });
rate('fillRate', 'P7', 'Fill rate', 'picking', '%', 'code', 'up', ['unitsPicked'], ['unitsOrdered'], 'units picked', 'units ordered, over packed jobs', F,
  { board: 2, build: { op: '>=', value: 0.99 }, hld: { op: '>=', value: 0.97 }, note: 'A job cancelled at pack counts 0 of N. The HLD measures delivered ÷ ordered: see "Fill rate, delivered".' });
rate('pickerRate', 'P8', 'Picker productivity', 'picking', '/h', 'code', 'up', ['unitsPicked'], ['pickerSeconds'], 'units picked', 'picker-hours from claim to pack', F,
  { board: 3, build: { op: '>=', value: 100 }, hld: { op: '>=', value: 80 }, note: 'Idle time between orders is not counted, so this cannot be compared with a person\'s hourly rate.' }, 3600);
pct('packedToRiderP90', 'P6', 'Packed to rider (p90)', 'picking', 's', 'code', 'toRider', 0.9, 'p90 of handed_at − packed_at (the agent loading the bag)', F,
  { board: 4, build: { op: '<=', value: 300 }, note: 'Pulls against pooling: a lone bag waits up to 10 minutes for company, so off-peak this misses by design.' });
rate('inventoryAccuracy', 'I7', 'Inventory accuracy', 'inventory', '%', 'code', 'up', ['countMatched'], ['countLines'], 'counted lines that matched', 'counted lines', 'app/modules/inventory/counts.py:210-221',
  { board: 5, window: 'run', build: { op: '>=', value: 0.995 }, hld: { op: '>=', value: 0.995 },
    note: 'Low by the code\'s own rule: a short pick writes off every batch\'s unpromised units in that bin and opens a blind count (pickpack/service.py:280-349, counts.py:228). The count finds the units still on the shelf, so its lines do not match. With no units going missing, every count matches.' });
state('stockOutRate', 'S7', 'Stock-out rate', 'supply', '%', 'code', 'down', 'carried SKUs with ATP ≤ 0 ÷ carried SKUs, now', 'app/modules/replenishment/service.py:299-305',
  (c) => ratio(outOfStock(c), carried(c)), { board: 6, build: { op: '<=', value: 0.02 }, hld: { op: '<=', value: 0.02 } },
  (c) => ({ num: outOfStock(c), den: carried(c), numLabel: 'SKUs with nothing to promise', denLabel: 'SKUs carried' }));
const coverParts = (c: Ctx) => {
  let ok = 0, n = 0;
  for (const h of c.hubs) h.levels.forEach((l, k) => {
    if (!l.carried || l.forecast <= 0) return;
    n++;
    const days = c.s.atp(h, k) / l.forecast, fresh = c.s.skus[k].shelfLifeDays <= c.s.p.freshShelfDays;
    if (fresh ? days >= 1 && days <= 2 : days >= 3 && days <= 5) ok++;
  });
  return { num: ok, den: n, numLabel: 'SKUs with cover in range (1–2 days fresh, 3–5 others)', denLabel: 'SKUs with a forecast' };
};
state('daysOfCoverOk', 'S8', 'SKUs with the right days of cover', 'supply', '%', 'code', 'up', 'share of forecast SKUs with ATP ÷ daily demand in 1–2 days (fresh) or 3–5 days (others)',
  'app/modules/replenishment/service.py:308-332', (c) => { const p = coverParts(c); return ratio(p.num, p.den); },
  { board: 7, build: { op: '>=', value: 1 }, note: 'Forecasts run nightly at 21:00 here (an assumption); in the app only when a manager asks.' }, coverParts);
rate('wastage', 'S9', 'Wastage', 'supply', '%', 'code', 'down', ['wasteValue'], ['salesValue'], 'value written off as expiry or damage', 'value sold, at list price', 'app/modules/replenishment/service.py:345-351',
  { board: 8, window: 'run', build: { op: '<=', value: 0.01 }, note: 'Leaves out not-found and theft write-offs, farm rejections and trim: see spoilage, shrinkage and trim loss.' });
rate('transfersOnTime', 'S10', 'Transfers on time', 'supply', '%', 'code', 'up', ['transfersOnTime'], ['transfersReceived'], 'transfer orders received within 1 day', 'transfer orders received',
  'app/modules/replenishment/service.py:354-362', { board: 9, window: 'run', build: { op: '>=', value: 0.95 }, note: 'Packaged goods only: produce is never reordered from the mother hub.' });
const wapeParts = (c: Ctx) => { let a = 0, b = 0; for (const h of c.hubs) { const w = wapeByHub.get(h); if (w) { a += w.abs; b += w.actual; } } return { num: a, den: b, numLabel: 'Σ |actual − forecast| over the 14-day backtest', denLabel: 'Σ actual units' }; };
state('wape', 'S5', 'Forecast error (WAPE)', 'supply', '%', 'code', 'down', 'Σ|actual − forecast| ÷ Σ actual over the 14-day backtest', 'app/modules/forecasting/service.py:175-204',
  (c) => { const p = wapeParts(c); return ratio(p.num, p.den); }, { board: 10, build: { op: '<=', value: 0.3 }, hld: { op: '<=', value: 0.2 } }, wapeParts);
state('relayLag', 'T5', 'Event relay lag', 'platform', 's', 'code', 'down', 'age of the oldest event not yet relayed', 'app/modules/dashboard/service.py:60-64',
  (c) => (c.s.outageSince >= 0 ? c.s.t - c.s.outageSince : c.s.p.relayIntervalS), { board: 11, build: { op: '<=', value: 30 }, note: 'Modelled only through the IT-outage lever (case C26).' });

// =========================================================================== 4.2 The HLD's targets (HLD p.18)
rate('spoilage', 'H1', 'Spoilage rate (north star)', 'inventory', '%', 'hld', 'down', ['expiredG'], ['receivedG'], 'expired kg', 'kg received', 'HLD p.18', { window: 'run', hld: { op: '<=', value: 0.05 } });
rate('fillRateDelivered', 'H2', 'Fill rate, delivered', 'delivery', '%', 'hld', 'up', ['unitsDelivered'], ['unitsOrderedDelivered'], 'items delivered', 'items ordered, over finished stops', 'HLD p.18', { hld: { op: '>=', value: 0.97 } });
state('forecastAccuracy', 'H3', 'Forecast accuracy', 'supply', '%', 'hld', 'up', '1 − WAPE', 'HLD p.18', (c) => { const p = wapeParts(c); const w = ratio(p.num, p.den); return w === null ? null : 1 - w; }, { hld: { op: '>=', value: 0.8 } });
pct('farmToDoorH', 'H4', 'Farm-to-door time (median)', 'delivery', 'h', 'hld', 'farmToDoorH', 0.5, 'delivered time − harvest time, median', 'HLD p.18; harvest taken as 05:00 on the harvest day (ASSUMPTION)', { hld: { op: '<=', value: 36 } });
def('ordersPerHubDay', 'H6', 'Orders per hub per day', 'customer', 'n', 'hld', 'up', 'paid orders ÷ hubs ÷ days', 'HLD p.12',
  (c) => c.d('orders') / Math.max(1, c.hubs.length) / c.days, { window: 'run', hld: { op: '>=', value: 300 }, note: 'The HLD\'s pilot size. The baseline runs lower: see docs/MODEL.md, "Chilled space".' });
rate('poolingFactor', 'Y2', 'Pooling factor (orders per trip)', 'delivery', 'n', 'docs', 'up', ['tripOrders'], ['trips'], 'orders on trips', 'trips', 'HLD p.18; docs/DESIGN.md:575', { hld: { op: '>=', value: 4 }, note: 'The HLD target is at peak.' });
def('vehicleLoad', 'H8', 'Vehicle load factor', 'delivery', '%', 'sim', 'up', 'kg carried ÷ (trips × vehicle payload)', 'HLD p.18; payloads in engine/rules/vehicles.ts (scooter 25 kg ASSUMPTION; cart 50 kg and auto 300 kg from the exam)',
  (c) => ratio(c.d('tripKg'), c.d('tripCapKg')), { hld: { op: '>=', value: 0.8 } });
rate('coverage', 'N6', 'Coverage (lookups served)', 'network', '%', 'code', 'up', ['lookupsServed'], ['lookups'], 'lookups inside a zone that is serving', 'all lookups', 'app/modules/network_planning/service.py; HLD p.18', { hld: { op: '>=', value: 0.85 } });
rate('qcRejection', 'F4', 'QC rejection rate', 'farm', '%', 'code', 'down', ['rejectedG'], ['receivedG'], 'rejected kg', 'received kg', 'app/modules/farms/service.py:95-104; HLD p.18', { window: 'run', hld: { op: '<=', value: 0.08 } });
rate('onTime', 'H11', 'On-time delivery', 'delivery', '%', 'sim', 'up', ['onTime'], ['stopsDelivered'], 'delivered within the promise', 'delivered', 'HLD p.18; the 50-minute promise is an ASSUMPTION', { hld: { op: '>=', value: 0.95 } });
def('inventoryDays', 'H12', 'Inventory days', 'inventory', 'days', 'hld', 'down', 'units on hand ÷ units sold a day', 'HLD p.18',
  (c) => ratio(onHand(c), c.d('unitsSold') / c.days), { window: 'run', hld: { op: '<=', value: 1.5 } });

// =========================================================================== customer and shop
def('etaQuote', 'C1', 'Delivery-time quote (average)', 'customer', 'min', 'code', 'down', 'ceil(2 + 3 × km, + 5 if busy), averaged', 'app/modules/serviceability/service.py:74-78', (c) => ratio(c.d('etaQuoteSum'), c.d('lookupsServed')));
def('kmToHub', 'C2', 'Distance to the serving hub (average)', 'customer', 'km', 'code', 'none', 'straight-line km from the address to its hub', 'app/modules/serviceability/service.py:28-34', (c) => ratio(c.d('kmToHubSum'), c.d('lookupsServed')));
state('rescueUnits', 'C3', 'Units at the rescue price now', 'customer', 'n', 'code', 'down', 'unpromised units of batches in their last day', 'app/modules/catalogue/service.py:24-31',
  (c) => sumHubs(c, (h) => h.items.reduce((x, i) => x + (!isExpired(i.batch, c.s.t) && inRescue(daysLeft(i.batch, c.s.t), 0, c.s.p.rescueWithinDays) ? Math.max(0, i.qty - i.promised) : 0), 0)));
rate('avgBill', 'C4', 'Average bill', 'customer', 'INR', 'code', 'none', ['revenue'], ['jobsPacked'], 'value sold', 'orders packed', 'app/modules/orders/service.py:55-58');
tally('priceChanged', 'C5', 'Price-change refusals', 'customer', 'n', 'code', 'down', ['priceChanged'], 'payments refused because the bill would be dearer than shown (409 price_changed)', 'app/modules/orders/service.py');
tally('holdsMade', 'C6a', 'Holds made', 'customer', 'n', 'code', 'none', ['holdsMade'], 'carts held', 'app/modules/inventory/service.py:135-209');
tally('holdRefused', 'C6b', 'Holds refused for lack of stock', 'customer', 'n', 'code', 'down', ['holdRefused'], '409 insufficient_stock: nothing is held', 'app/modules/inventory/service.py:135-209');
state('holdsInProgress', 'C7', 'Holds in progress', 'customer', 'n', 'code', 'none', 'carts held and not yet paid', 'app/modules/dashboard/service.py', (c) => sumHubs(c, (h) => h.holds));
tally('holdsExpired', 'C8', 'Expired holds released', 'customer', 'n', 'code', 'down', ['holdsExpired'], 'holds the 30-second sweeper released', 'app/background.py');
tally('ordersPerHour', 'C9', 'Paid orders', 'customer', 'n', 'code', 'up', ['orders'], 'orders paid in the window', 'app/modules/dashboard/service.py');
tally('ordersCancelled', 'C12', 'Cancelled orders', 'customer', 'n', 'code', 'down', ['ordersCancelled'], 'orders cancelled while confirmed', 'app/modules/orders/service.py');
tally('refunds', 'C13', 'Refunds', 'customer', 'INR', 'code', 'down', ['refunds'], 'value refunded for dropped lines', 'app/modules/pickpack/service.py');
tally('linesUnavailable', 'X1', 'Wanted items not on sale', 'customer', 'n', 'sim', 'down', ['linesUnavailable'], 'lines a customer wanted while the item had nothing to promise (lost sales)', 'simulator');
def('customersRefused', 'Y5', 'Customers refused', 'customer', 'n', 'docs', 'down', 'failed holds + misses + price_changed + hold_expired', 'docs/DESIGN.md:576',
  (c) => c.d('holdRefused') + c.d('misses') + c.d('priceChanged') + c.d('holdExpiredRefusal'));
rate('holdConversion', 'Z1', 'Hold conversion', 'customer', '%', 'gap', 'up', ['holdsPaid'], ['holdsMade'], 'holds paid', 'holds made', 'gap: fields exist, nothing computes it');
rate('holdExpiryRate', 'Z1b', 'Hold expiry rate', 'customer', '%', 'gap', 'down', ['holdsExpired'], ['holdsMade'], 'holds expired', 'holds made', 'gap');
rate('cancellationRate', 'Z2', 'Cancellation rate', 'customer', '%', 'gap', 'down', ['ordersCancelled'], ['orders'], 'cancelled orders', 'paid orders', 'gap');
rate('rescueShare', 'Z10', 'Share sold at the rescue price', 'customer', '%', 'gap', 'down', ['rescueUnitsSold'], ['unitsSold'], 'rescue units sold', 'units sold', 'gap', { window: 'run' });

// =========================================================================== households (household mode only)
const HH = 'engine/sim/households.ts; sim3d-brief/research/agents_and_sizing.md 3';
const activeHh = (c: Ctx) => { const ids = new Set(c.hubs.map((h) => h.id)); return c.s.households.filter((h) => h.active && ids.has(h.hubId)); };
const meanOf = (c: Ctx, f: (h: (typeof c.s.households)[number]) => number) => { const a = activeHh(c); return a.length && c.s.p.householdMode ? a.reduce((x, h) => x + f(h), 0) / a.length : null; };
state('hhActive', 'A1', 'Households using us', 'customer', 'n', 'sim', 'up', 'households that have not left', HH,
  (c) => (c.s.p.householdMode ? activeHh(c).length : null));
state('peopleServed', 'A2', 'People served', 'customer', 'n', 'sim', 'up', 'people in the households that use us', HH,
  (c) => (c.s.p.householdMode ? activeHh(c).reduce((x, h) => x + h.size, 0) : null), { note: 'How many people the network feeds some of their produce to. The exam\'s sizing (agents_and_sizing.md 2.1) is the whole need; this is the share that comes to us.' });
state('hhSatisfaction', 'A3', 'Household satisfaction (mean)', 'customer', '%', 'sim', 'up', 'mean of each household\'s smoothed experience: 1 on time and complete, 0 a failed delivery', HH, (c) => meanOf(c, (h) => h.satisfaction));
state('hhLoyalty', 'A4', 'Household loyalty (mean)', 'customer', '%', 'sim', 'up', 'mean loyalty, the habit term of the choice logit', HH, (c) => meanOf(c, (h) => h.loyalty));
tally('hhChurned', 'A5', 'Households that left', 'customer', 'n', 'sim', 'down', ['hhChurned'], 'weekly chance θ ~ Beta(1.5, 98.5), × (1 + 3 × (1 − satisfaction))', 'Fader & Hardie 2007; ' + HH, { window: 'run' });
tally('hhAdopted', 'A6', 'Households that joined', 'customer', 'n', 'sim', 'up', ['hhAdopted'], 'Bass: (p + q × A ÷ M) × (M − A) a day per area', 'Bass 1969; ' + HH, { window: 'run' });
tally('hhLostToShop', 'A7', 'Shopping trips lost to another shop', 'customer', 'n', 'sim', 'down', ['hhLostToShop', 'hhElsewhere'], 'chose elsewhere by the logit, or went elsewhere after our shop failed them (56% of failures)', 'Gruen, Corsten & Bharadwaj 2002; ' + HH);
rate('subShareOrders', 'A8', 'Orders from subscriptions', 'customer', '%', 'sim', 'none', ['subOrders'], ['orders'], 'subscription orders', 'paid orders', HH);
pct('orderGapDays', 'A9', 'Days between a household\'s orders (median)', 'customer', 'days', 'sim', 'orderGapDays', 0.5, 'time between two paid orders of one household, median', HH, { window: 'run' });

// =========================================================================== inventory
state('onHand', 'I1', 'Units on hand', 'inventory', 'n', 'code', 'none', 'sum of on hand', 'app/modules/inventory/service.py', onHand);
state('reserved', 'I1b', 'Units held or promised', 'inventory', 'n', 'code', 'none', 'sum of reserved', 'app/modules/inventory/service.py', (c) => sumHubs(c, (h) => h.levels.reduce((x, l) => x + l.reserved, 0)));
state('atp', 'I2', 'Available to promise', 'inventory', 'n', 'code', 'up', 'on hand − reserved − safety buffer', 'app/modules/inventory/service.py', (c) => sumHubs(c, (h) => h.levels.reduce((x, _l, k) => x + Math.max(0, c.s.atp(h, k)), 0)));
state('skusCarried', 'I3', 'SKUs carried', 'inventory', 'n', 'code', 'none', 'SKUs a hub carries', 'app/modules/dashboard/service.py', carried);
state('skusOut', 'I4', 'SKUs out of stock', 'inventory', 'n', 'code', 'down', 'carried SKUs with ATP ≤ 0', 'app/modules/replenishment/service.py:299-305', outOfStock);
state('skusLow', 'I5', 'SKUs below the reorder point', 'inventory', 'n', 'code', 'down', 'on hand − held < reorder point', 'app/modules/dashboard/service.py:37', (c) => sumHubs(c, (h) => h.levels.filter((l) => l.low).length));
tally('stockLow', 'I6', 'stock.low signals', 'inventory', 'n', 'code', 'down', ['stockLow'], 'times an item fell under its reorder point', 'app/modules/replenishment/service.py:43');
tally('countDiffValue', 'I8', 'Count difference value', 'inventory', 'INR', 'code', 'down', ['countDiffValue'], '|counted − system| × price, summed', 'app/modules/inventory/counts.py', { window: 'run' });
state('countsWaiting', 'I9', 'Counts waiting for approval', 'inventory', 'n', 'code', 'down', 'differences over INR 500 awaiting a manager', 'app/config.py:75', (c) => sumHubs(c, (h) => h.c.v[CIX.countsWaiting]));
state('phantomUnits', 'I10', 'Phantom units (system − shelf)', 'inventory', 'n', 'sim', 'down', 'units the system counts that are not on the shelf', 'simulator: the truth the stock audit cannot see',
  (c) => sumHubs(c, (h) => h.items.reduce((x, i) => x + Math.max(0, i.qty - i.shelf - i.tote), 0)));
state('nearExpiryUnits', 'I11', 'Near-expiry units', 'inventory', 'n', 'code', 'down', 'units of batches within 2 days of use-by', 'app/config.py:79',
  (c) => sumHubs(c, (h) => h.items.reduce((x, i) => x + (daysLeft(i.batch, c.s.t) <= c.s.p.nearExpiryDays ? i.qty : 0), 0)));
tally('expiredUnits', 'I12', 'Units written off for expiry', 'inventory', 'n', 'code', 'down', ['expiredUnits'], 'units past use-by, written off by the hourly job', 'app/background.py', { window: 'run' });
tally('writeOffNotFound', 'I13a', 'Write-offs: not found', 'inventory', 'n', 'code', 'down', ['writeOffNotFound'], 'units written off at an empty shelf', 'app/modules/pickpack/service.py', { window: 'run' });
tally('writeOffCount', 'I13b', 'Write-offs: count', 'inventory', 'n', 'code', 'down', ['writeOffCount'], 'units written off by a count', 'app/modules/inventory/counts.py', { window: 'run' });
state('chilledFill', 'Z13', 'Chilled zone fill', 'inventory', '%', 'gap', 'none', 'units ÷ capacity in chilled bins', 'app/modules/serviceability/service.py:25', (c) => zoneFill(c, 'chilled'));
state('ambientFill', 'Z13b', 'Ambient zone fill', 'inventory', '%', 'gap', 'none', 'units ÷ capacity in ambient bins', 'app/modules/serviceability/service.py:25', (c) => zoneFill(c, 'ambient'));
rate('shrinkage', 'Z9', 'Shrinkage rate', 'inventory', '%', 'gap', 'down', ['writeOffNotFound', 'writeOffTheft', 'writeOffCount'], ['unitsSold'], 'not-found, theft and count write-offs', 'units sold', 'gap', { window: 'run' });
state('capacityUsed', 'Z12', 'Hub produce capacity used', 'inventory', '%', 'gap', 'none', 'kg on shelves and on the way ÷ capacity_kg', 'app/modules/farms/service.py:107-115',
  (c) => ratio(sumHubs(c, (h) => h.items.reduce((x, i) => x + (i.qty * c.s.skus[i.skuId].grams) / 1000, 0) + h.expected.reduce((x, l) => x + l.qtyG / 1000, 0)), sumHubs(c, (h) => h.p.hubCapacityKg)));

// =========================================================================== farm and intake
tally('receivedKg', 'F1a', 'Received from farms', 'farm', 'kg', 'code', 'up', ['receivedG'], 'kg weighed at the dock', 'app/modules/farms/service.py', { window: 'run' }, 0.001);
tally('acceptedKg', 'F1b', 'Accepted', 'farm', 'kg', 'code', 'up', ['acceptedG'], 'received − rejected', 'app/modules/farms/service.py', { window: 'run' }, 0.001);
tally('unitsReceived', 'F3', 'Packs made from lots', 'farm', 'n', 'code', 'up', ['unitsReceived'], 'floor(accepted g ÷ unit g)', 'app/modules/farms/service.py:257-263', { window: 'run' });
def('shortfall', 'F2', 'Shortfall against the listing', 'farm', '%', 'code', 'down', '(listed − received) ÷ listed, over lots received', 'app/modules/farms/service.py', (c) => { const l = c.d('listedG'); return l > 0 ? Math.max(0, 1 - c.d('receivedG') / l) : null; }, { window: 'run' });
rate('farmKm', 'F5', 'Farm-to-hub distance (average)', 'farm', 'km', 'code', 'down', ['farmKm'], ['lotsReceived'], 'km from farm to hub', 'lots received', 'app/modules/farms/service.py:118-140', { window: 'run' });
state('lotsExpected', 'F7a', 'Lots on their way', 'farm', 'n', 'code', 'none', 'listings still `listed`', 'app/modules/farms/service.py:231-239', (c) => sumHubs(c, (h) => h.expected.length));
state('lotsOnDock', 'F7b', 'Lots on the dock', 'farm', 'n', 'code', 'down', 'lots arrived and not yet fully put away', 'app/modules/farms/service.py:242-250', (c) => sumHubs(c, (h) => h.dock.length));
tally('lotsReceived', 'Y11', 'Lots taken in', 'farm', 'n', 'docs', 'up', ['lotsReceived'], 'lots weighed (the code sets no limit per drop window)', 'docs', { window: 'run' });
rate('trimLoss', 'Y10', 'Trim loss', 'farm', '%', 'docs', 'down', ['trimG'], ['receivedG'], 'trim kg', 'received kg', 'docs; trim leaves stock (farms/service.py:257-275)', { window: 'run' });
pct('dockToStockP90', 'Z3', 'Dock-to-stock time (p90)', 'farm', 'min', 'gap', 'dockToStock', 0.9, 'fully put away − arrived at the dock, p90', 'gap', { window: 'run' });
rate('inSlot', 'Z11', 'Farms arriving in their slot', 'farm', '%', 'gap', 'up', ['lotsInSlot'], ['lotsReceived'], 'lots weighed inside 06:00–09:00', 'lots received', 'gap', { window: 'run' });
tally('noShows', 'F11', 'Farmer no-shows', 'farm', 'n', 'sim', 'down', ['lotsNoShow'], 'lots that never came (they keep the hub\'s capacity: a `listed` lot never expires)', 'HLD p.16', { window: 'run' });
tally('lotsRedirected', 'F12', 'Lots sent on to another hub', 'farm', 'n', 'sim', 'down', ['lotsRedirected'], 'hub shut or cold room down on arrival', 'ASSUMPTION', { window: 'run' });
tally('tooOld', 'F13', 'Listings refused: too old', 'farm', 'n', 'code', 'down', ['tooOld'], 'under half the shelf life left at the drop (422 too_old)', 'app/modules/farms/service.py:186-193', { window: 'run' });
tally('noHubWithRoom', 'F14', 'Listings refused: no hub with room', 'farm', 'n', 'code', 'down', ['noHubWithRoom'], '409 no_hub_with_room', 'app/modules/farms/service.py:118-140', { window: 'run' });
tally('requestedKg', 'Y9', 'Requested from farms', 'farm', 'kg', 'docs', 'none', ['requestedG'], 'forecast + margin − on shelf − on its way [design, not yet in the app]', 'docs/DESIGN.md 5.1', { window: 'run' }, 0.001);

// =========================================================================== picking and packing
pct('orderToPackedP50', 'P2', 'Order to packed (median)', 'picking', 's', 'code', 'toPack', 0.5, 'median of packed_at − created_at', F);
pct('claimToPackedP90', 'P3', 'Claim to packed (p90)', 'picking', 's', 'code', 'claimToPack', 0.9, 'p90 of packed_at − picking_at', F);
tally('ordersPacked', 'P9', 'Orders packed', 'picking', 'n', 'code', 'up', ['jobsPacked'], 'jobs that reached `packed`', F);
state('jobsWaiting', 'P10a', 'Orders waiting for a picker', 'picking', 'n', 'code', 'down', 'jobs `created`', 'app/modules/dashboard/service.py', (c) => sumHubs(c, (h) => h.created.length));
state('jobsPicking', 'P10b', 'Orders being picked', 'picking', 'n', 'code', 'none', 'jobs `picking`', 'app/modules/dashboard/service.py', (c) => sumHubs(c, (h) => h.picking));
state('hubsBusy', 'P11', 'Hubs busy now', 'picking', 'n', 'code', 'down', 'hubs with more than 5 unpacked orders', 'app/modules/fulfilment/service.py:86-98', (c) => c.hubs.filter((h) => h.status === 'busy').length);
def('busyMinutes', 'P11b', 'Busy minutes', 'picking', 'min', 'code', 'down', 'time spent `busy`', 'app/modules/fulfilment/service.py:86-98',
  (c) => (c.d('busySeconds') + sumHubs(c, (h) => (h.status === 'busy' ? Math.min(c.s.t - h.statusSince, c.windowS) : 0))) / 60, { window: 'run' });
tally('lateBags', 'P13', 'Bags late for a rider', 'picking', 'n', 'code', 'down', ['lateBags'], 'packed bags that waited over 5 minutes', 'app/config.py:108');
tally('shortEvents', 'P15', 'Empty-shelf reports', 'picking', 'n', 'code', 'down', ['shortEvents'], '"Not on shelf" reports', 'app/modules/pickpack/service.py');
tally('shortDropped', 'P15b', 'Units dropped from orders', 'picking', 'n', 'code', 'down', ['shortDropped'], 'units no bin could supply', 'app/modules/pickpack/service.py');
tally('subOffers', 'P16', 'Substitutes offered', 'picking', 'n', 'code', 'none', ['subOffers'], 'same category, no dearer, nearest in price', 'app/modules/pickpack/service.py:183-207');
rate('ordersPerWalk', 'P17', 'Orders per walk', 'picking', 'n', 'code', 'up', ['ordersWalked'], ['walks'], 'orders claimed', 'walks', 'app/modules/pickpack/service.py:64-95');
rate('walkStepsPerOrder', 'X4', 'Walk steps per order', 'picking', 'n', 'code', 'down', ['walkSteps'], ['ordersWalked'], 'bin steps walked', 'orders claimed', 'scripts/compare_picking.py:29-32');
pct('queueWaitP90', 'Z4', 'Queue wait (p90)', 'picking', 's', 'gap', 'queueWait', 0.9, 'claim time − payment time, p90', 'gap');
def('pickAccuracy', 'Z5', 'Pick accuracy', 'picking', '%', 'gap', 'up', 'units found ÷ units looked for', 'gap', (c) => ratio(c.d('scansOk'), c.d('scansOk') + c.d('scansShort')));
rate('pickerUtil', 'Z6', 'Picker utilisation', 'picking', '%', 'gap', 'none', ['pickerSeconds'], ['pickerShiftSeconds'], 'time from claim to pack', 'time on shift', 'gap');

// =========================================================================== delivery
state('bagsWaiting', 'D1', 'Bags waiting at the hub', 'delivery', 'n', 'code', 'down', 'packed orders on no trip', 'app/modules/delivery/service.py:42-51', (c) => sumHubs(c, (h) => h.waiting.length));
state('oldestWait', 'D2', 'Oldest bag has waited', 'delivery', 's', 'code', 'down', 'now − packed_at of the first in the queue', 'app/modules/delivery/service.py:54-59',
  (c) => { let m = 0; for (const h of c.hubs) if (h.waiting.length) m = Math.max(m, c.s.t - h.waiting[0].tPacked); return m; });
rate('kmPerTrip', 'D4', 'Planned km per trip', 'delivery', 'km', 'code', 'none', ['tripKm'], ['trips'], 'trip km (straight × 1.7)', 'trips', 'app/modules/delivery/service.py:88-100');
pct('tripMinutes', 'D5', 'Trip duration (median)', 'delivery', 'min', 'gap', 'tripMinutes', 0.5, 'trip done − trip formed, median', 'gap (Z7)');
rate('deliverySuccess', 'Z8', 'Delivery success rate', 'delivery', '%', 'gap', 'up', ['stopsDelivered'], ['stops'], 'stops delivered', 'stops', 'gap');
tally('failedDeliveries', 'D6', 'Failed deliveries', 'delivery', 'n', 'code', 'down', ['stopsFailed'], 'stops ended as nobody_home, refused, not_found or a locked code', 'app/modules/delivery/service.py');
rate('codeTriesPerStop', 'D7', 'Door-code tries per stop', 'delivery', 'n', 'code', 'down', ['codeTries'], ['stops'], 'codes typed', 'stops', 'app/config.py:164');
state('agentsFree', 'D8', 'Agents free now', 'delivery', 'n', 'code', 'up', 'on duty with no trip', 'app/modules/delivery/service.py:103-119', (c) => sumHubs(c, (h) => h.agents.filter((a) => a.freeSince !== null && !a.leaving).length));
state('openTrips', 'D9', 'Trips out now', 'delivery', 'n', 'code', 'none', 'trips `assigned` or `out`', 'app/modules/delivery/service.py:34', (c) => sumHubs(c, (h) => h.openTrips));
rate('unitsPerStop', 'D10', 'Units per stop', 'delivery', 'n', 'code', 'none', ['unitsDelivered'], ['stopsDelivered'], 'units delivered', 'stops delivered', 'app/modules/delivery/service.py:187');
pct('orderToDoorP50', 'Y1', 'Order to door (median)', 'delivery', 'min', 'docs', 'orderToDoor', 0.5, 'delivered_at − paid_at, median', 'docs/DESIGN.md:575');
pct('orderToDoorP90', 'Y1b', 'Order to door (p90)', 'delivery', 'min', 'docs', 'orderToDoor', 0.9, 'delivered_at − paid_at, p90', 'docs/DESIGN.md:575');
rate('kmPerOrder', 'Y3', 'km per order, pooled', 'delivery', 'km', 'docs', 'down', ['tripKm'], ['tripOrders'], 'trip km', 'orders on trips', 'docs/DESIGN.md:576');
rate('kmPerOrderAlone', 'Y3b', 'km per order, without pooling', 'delivery', 'km', 'docs', 'none', ['twinKm'], ['tripOrders'], '2 × straight × 1.7 for each order alone', 'orders on trips', 'docs/DESIGN.md:576');
def('poolingSaving', 'Y3c', 'km saved by pooling', 'delivery', '%', 'docs', 'up', '1 − pooled km ÷ km with every order alone', 'docs/DESIGN.md:576', (c) => { const t = c.d('twinKm'); return t > 0 ? 1 - c.d('tripKm') / t : null; });
def('unitsWasted', 'Y4', 'Units wasted', 'delivery', 'n', 'docs', 'down', 'units written off as expiry or damage + units in bags that came back [design]', 'docs/DESIGN.md:576',
  (c) => c.d('writeOffExpiry') + c.d('writeOffDamage') + c.d('unitsReturned'), { window: 'run' });
rate('agentUtil', 'Z7', 'Agent utilisation', 'delivery', '%', 'gap', 'none', ['agentBusySeconds'], ['agentShiftSeconds'], 'time on trips', 'time on duty', 'gap');
const deliverySpend = (c: Ctx) => c.d('agentPay') + c.d('vehicleCost') + c.d('energyCost');
const spendParts = (den: CounterName, denLabel: string) => (c: Ctx) => ({ num: deliverySpend(c), den: c.d(den), numLabel: 'agent pay + vehicle wear and upkeep + electricity (INR)', denLabel });
def('deliveryCost', 'X5', 'Delivery cost per order (estimate)', 'money', 'INR', 'sim', 'down', '(agent pay + vehicle capex ÷ life + upkeep + kWh × tariff) ÷ stops',
  'ASSUMPTION: agent cost per hour; vehicles in engine/rules/vehicles.ts; Rs 7.02/kWh (Chhattisgarh EV tariff 2025-26)',
  (c) => ratio(deliverySpend(c), c.d('stops')), {}, spendParts('stops', 'stops made'));
def('costPerKg', 'X10', 'Delivery cost per kg', 'money', 'INR', 'sim', 'down', 'the same spend ÷ kg delivered', 'exam A3: "the estimated cost of delivering 1 kg"',
  (c) => ratio(deliverySpend(c), c.d('kgDelivered')), {}, spendParts('kgDelivered', 'kg delivered'));
rate('kgPerAgentDay', 'X11', 'kg delivered per agent-day', 'delivery', 'kg', 'sim', 'up', ['kgDelivered'], ['agentShiftSeconds'], 'kg delivered', 'agent-days on duty (16 h)', 'simulator', {}, 16 * 3600);
rate('chargeShare', 'X12', 'Agent time spent charging', 'delivery', '%', 'sim', 'down', ['chargeSeconds'], ['agentShiftSeconds'], 'seconds on charge', 'seconds on duty', 'simulator: range in engine/rules/vehicles.ts');
tally('charges', 'X13', 'Charges during the day', 'delivery', 'n', 'sim', 'down', ['charges'], 'times a vehicle went on charge because it could not make the next trip', 'simulator');
tally('overRange', 'X14', 'Trips longer than a full charge', 'delivery', 'n', 'sim', 'down', ['overRange'], 'trips planned longer than the vehicle\'s range (they still go)', 'simulator');
rate('energyPerOrder', 'X15', 'Electricity per order', 'delivery', 'n', 'sim', 'down', ['energyKWh'], ['stops'], 'kWh used', 'stops made', 'kWh per km in engine/rules/vehicles.ts (ASSUMPTION)');
for (const [i, k] of KIND_KEY.entries()) {
  const name = VEHICLES[i].name;
  rate(`tripShare_${k}`, `V${i + 1}a`, `Trips by ${name.toLowerCase()}`, 'delivery', '%', 'sim', 'none', [`trips_${k}` as CounterName], ['trips'], `trips made by ${name.toLowerCase()}`, 'trips', 'mixed fleet: engine/sim/delivery.ts (chooseAgent)');
  rate(`costPerKg_${k}`, `V${i + 1}b`, `Cost per kg, ${name.toLowerCase()}`, 'money', 'INR', 'sim', 'down', [`spend_${k}` as CounterName], [`kg_${k}` as CounterName], `pay, vehicle and electricity for agents riding ${name.toLowerCase()}s`, `kg they delivered`, 'engine/rules/vehicles.ts');
}
// ---- street selling and the accounts (engine/sim/street.ts, engine/accounts.ts)
tally('streetSales', 'M1', 'Street sales', 'money', 'INR', 'sim', 'up', ['streetSales'], 'last-day stock sold from a partner\'s cart', 'engine/sim/street.ts', { window: 'run' });
rate('streetSellThrough', 'M2', 'Street stock sold', 'inventory', '%', 'sim', 'up', ['streetUnits'], ['streetLoaded'], 'units sold in the street', 'units taken out', 'engine/sim/street.ts', { window: 'run' });
const acc = (c: Ctx) => accountsOf(c, c.s.p, c.hubs.length);
def('profitPerHubDay', 'M3', 'Profit a hub a day', 'money', 'INR', 'sim', 'up', 'income − costs, a hub a day (the Accounts tab lists every line)', 'engine/accounts.ts', (c) => (c.d('orders') > 0 ? acc(c).profitPerHubDay : null), { window: 'run' });
def('profitPerOrder', 'M4', 'Profit per order', 'money', 'INR', 'sim', 'up', '(income − costs) ÷ paid orders', 'engine/accounts.ts', (c) => acc(c).profitPerOrder, { window: 'run' });
def('grossMargin', 'M5', 'Gross margin', 'money', '%', 'sim', 'up', '(income − produce bought) ÷ income', 'engine/accounts.ts',
  (c) => { const inc = c.d('revenue') + c.d('streetSales') + c.d('orders') * c.s.p.deliveryFeeINR; return inc > 0 ? 1 - c.d('farmerPayout') / inc : null; }, { window: 'run' });
def('breakEvenOrders', 'M6', 'Orders a hub needs a day to break even', 'money', 'n', 'sim', 'down', 'costs paid by the hour or day ÷ what each order contributes after its produce, fees and electricity', 'engine/accounts.ts',
  (c) => (c.d('orders') > 0 ? acc(c).breakEvenOrdersPerHubDay : null), { window: 'run' });
def('riderPerDay', 'M7', 'A rider earns a day', 'money', 'INR', 'sim', 'none', '(hourly pay + street commission) ÷ agent-days of 16 h', 'engine/accounts.ts', (c) => acc(c).riderPerDay, { window: 'run', note: 'A 16-hour agent-day is the hub\'s open day, which two shifts would share; the hourly figure is in the Accounts tab.' });
state('rangeLeft', 'X16', 'Lowest charge left now', 'delivery', 'km', 'sim', 'up', 'the fewest road km any agent has left', 'simulator',
  (c) => { let m: number | null = null; for (const h of c.hubs) for (const a of h.agents) if (!a.leaving) m = m === null ? a.kmLeft : Math.min(m, a.kmLeft); return m; });

// =========================================================================== supply and forecast
def('dailySales', 'S1', 'Units sold a day', 'supply', 'n', 'code', 'up', 'units sold ÷ days', 'app/modules/forecasting/service.py', (c) => c.d('unitsSold') / c.days, { window: 'run' });
state('forecastDemand', 'S2', 'Forecast daily demand', 'supply', 'n', 'code', 'none', 'weekday average of the last four weeks, summed over SKUs', 'app/modules/forecasting/service.py:113-115', (c) => sumHubs(c, (h) => h.levels.reduce((x, l) => x + l.forecast, 0)));
state('reorderPoints', 'S4', 'Reorder points (sum)', 'supply', 'n', 'code', 'none', 'ceil(d × L + 1.65 × σ × √L), summed', 'app/modules/forecasting/service.py:73', (c) => sumHubs(c, (h) => h.levels.reduce((x, l) => x + l.rop, 0)));
tally('requestUnmetKg', 'S21', 'Requests no farm filled', 'supply', 'kg', 'docs', 'down', ['requestUnmetG'], 'kg asked for that no farm accepted [design]', 'docs/DESIGN.md 5.1', { window: 'run' }, 0.001);

// =========================================================================== network
tally('misses', 'N1', 'Turned-away lookups', 'network', 'n', 'code', 'down', ['misses'], 'lookups outside every serving zone', 'app/modules/serviceability/service.py:186');
tally('requests', 'N2', 'Requests for delivery', 'network', 'n', 'code', 'none', ['requests'], '"deliver here" requests; each counts 5 in planning', 'app/config.py:141');
state('unmetDemand', 'N4', 'Unmet demand', 'network', 'n', 'code', 'down', 'misses + 5 × requests, over all cells', 'app/modules/network_planning/service.py',
  (c) => { let n = 0; for (const v of c.s.misses.values()) n += v; for (const v of c.s.requests.values()) n += v * c.s.p.requestWeight; return n; });
state('suggestedGain', 'N5', 'Demand the best new site would gain', 'network', 'n', 'code', 'none', 'greedy choice: the site whose 3 km reach covers the most unmet demand', 'app/modules/network_planning/service.py:63-103', (c) => c.s.suggestions[0]?.demandGained ?? 0);
state('zoneCells', 'N7', 'Zone cells', 'network', 'n', 'code', 'none', 'H3 resolution-9 cells owned', 'app/modules/serviceability/service.py:81-104', (c) => { const ids = new Set(c.hubs.map((h) => h.id)); let n = 0; for (const z of c.s.zones.values()) if (ids.has(z.hubId)) n++; return n; });
state('hubsOpen', 'N8', 'Hubs open', 'network', 'n', 'code', 'none', 'hubs not closed', 'app/modules/serviceability/service.py', (c) => c.hubs.filter((h) => h.status !== 'closed').length);

// =========================================================================== platform and money
tally('eventsPublished', 'T3', 'Events published', 'platform', 'n', 'code', 'none', ['events'], 'events written to the outbox', 'app/events.py');
state('sinceLastEvent', 'T6', 'Seconds since a hub\'s last event', 'platform', 's', 'code', 'down', 'now − last event, the longest of the hubs', 'app/modules/dashboard/service.py', (c) => c.hubs.reduce((m, h) => Math.max(m, c.s.t - h.lastEventAt), 0));
tally('outageLost', 'T9', 'Requests lost to an outage', 'platform', 'n', 'sim', 'down', ['outageLost', 'failedCalls'], 'lookups and holds that could not reach the server', 'cases C26, C27');
tally('revenue', 'X6', 'Revenue', 'money', 'INR', 'sim', 'up', ['revenue'], 'value sold (estimate)', 'simulator', { window: 'run' });
tally('farmerPayout', 'X7', 'Farmer payout', 'money', 'INR', 'sim', 'none', ['farmerPayout'], 'accepted kg × ask price; demo farms ask 55% of the selling price', 'app/demo_supply.py:64, 92', { window: 'run' });
tally('rescueGivenUp', 'X8', 'Rescue revenue given up', 'money', 'INR', 'sim', 'down', ['rescueGivenUp'], 'full price − rescue price, over rescue units sold', 'simulator', { window: 'run' });
tally('wasteValue', 'X9', 'Wastage value', 'money', 'INR', 'sim', 'down', ['wasteValue'], 'value written off as expiry or damage', 'simulator', { window: 'run' });

export const METRICS: readonly MetricDef[] = M;
export const METRIC_BY_ID = new Map(M.map((m) => [m.id, m]));

export { meets, formatValue } from './format';
