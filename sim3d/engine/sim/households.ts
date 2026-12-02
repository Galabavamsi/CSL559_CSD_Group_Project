// Households as agents (switched on by params.householdMode; off, the model's customers are the statistical arrivals
// of customers.ts). The research behind every rule is in sim3d-brief/research/agents_and_sizing.md, section 3.
//
// A household has a home, a size, a pantry of produce (in days of cover), an hour it likes to shop, a loyalty to us
// and a satisfaction with us, a churn propensity, and a mode: it orders when its pantry runs low (on demand), or it
// subscribes and gets a delivery twice a week. Each time it needs produce it chooses between us and buying
// elsewhere by a logit (Guadagni & Little 1983). When our shop cannot serve it, it reacts as shoppers do at a
// stock-out (Gruen, Corsten & Bharadwaj 2002). Every delivery teaches it something. It may stop using us (churn,
// Fader & Hardie 2007), and new households join by word of mouth (Bass 1969). All of it runs on the seeded random
// streams, so the same seed gives the same run.
import { makeRng, type Rng } from '../core/rng';
import { HOUR_SHARE } from '../params';
import type { Cluster, Order } from '../model/types';
import { DAY, HOUR } from './time';
import type { Sim } from './sim';

export interface Household {
  id: number; cluster: Cluster; lat: number; lng: number; size: number;
  hubId: number;                 // the hub its tallies are kept on: the nearest at creation
  sub: boolean;                  // subscribes (scheduled deliveries) or orders on demand
  prefHour: number;              // the hour it likes to shop, drawn from the two-peak day (HLD p.11)
  ratePerDay: number;            // units of our produce it uses a weekday (more at the weekend)
  pantry: number; pantryT: number; // days of cover, at time pantryT
  loyalty: number; satisfaction: number; theta: number; // theta: weekly chance of leaving, before experience
  lastEta: number;               // the last delivery-time quote it saw, minutes
  lastOrderT: number; orders: number; active: boolean; pending: boolean;
  k: number;                     // its shopping trips so far: the name of each trip's random stream
}

// ---- the household rules, with their sources (every number here is an ASSUMPTION unless a source is named)
const REORDER_DAYS = 0.5;        // it shops when about half a day of produce is left
const ORDER_UP_TO_DAYS = 3.5;    // and buys enough for about three and a half days
const SUB_EVERY_DAYS = 3.5;      // a subscription delivers twice a week (exam A3: half the users subscribe)
const UNITS_PER_ORDER = 2.8;     // matches the statistical basket (2 lines x 1.4 units: scripts/simulate_orders.py)
const START_LOYALTY = 0.7, START_SATISFACTION = 0.8;
// Stock-out reactions when the whole shop fails a household: of the published grocery shares (switch item 19%,
// switch brand 26%, switch store 31%, postpone 15%, cancel 9%), item and brand switches happen inside our shop (the
// substitutes flow); the rest, renormalised, are what is left when our shop has nothing: store 56%, postpone 27%,
// do without 16%. Source: Helm & Hegenbart 2011, Table 1, after Gruen, Corsten & Bharadwaj 2002.
const REACT = { store: 0.56, postpone: 0.27 };
const LEARN = 0.3;               // how far one experience moves satisfaction (exponential smoothing, as Guadagni & Little's loyalty)

/** The logit choice between ordering from us and buying elsewhere. u = b0 + 3(L - 0.7) + 2(S - 0.8) - 0.05 x
 *  minutes of quote over 20; P(us) = 1 / (1 + e^-u). b0 = ln(0.92 / 0.08): a household as it starts chooses us 92%
 *  of the time. The coefficients are ASSUMPTIONS to be fitted to order logs (agents_and_sizing.md 3.3). */
export function chooseUs(h: Pick<Household, 'loyalty' | 'satisfaction' | 'lastEta'>): number {
  const u = Math.log(0.92 / 0.08) + 3 * (h.loyalty - START_LOYALTY) + 2 * (h.satisfaction - START_SATISFACTION) - 0.05 * Math.max(0, h.lastEta - 20);
  return 1 / (1 + Math.exp(-u));
}

/** A Beta(a, b) draw, from two Gamma draws (Marsaglia & Tsang). Used for the churn propensity, as in the
 *  shifted-beta-geometric model of Fader & Hardie (2007). */
export function betaDraw(r: Rng, a: number, b: number): number {
  const x = gammaDraw(r, a), y = gammaDraw(r, b);
  return x / (x + y);
}
function gammaDraw(r: Rng, k: number): number {
  if (k < 1) return gammaDraw(r, k + 1) * Math.pow(1 - r.next(), 1 / k);
  const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number, v: number;
    do { x = r.normal(); v = 1 + c * x; } while (v <= 0);
    v = v * v * v;
    const u = 1 - r.next();
    if (Math.log(u) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
}

/** Days of cover used between two moments: a weekend day uses SALES_WEEKEND_FACTOR days (scripts/generate_sales.py:46),
 *  and a demand lever scales everything. */
function used(s: Sim, t0: number, t1: number): number {
  let days = 0;
  for (let t = t0; t < t1;) {
    const end = Math.min(t1, (Math.floor(t / DAY) + 1) * DAY);
    const d = Math.floor(t / DAY);
    days += ((end - t) / DAY) * (s.isWeekend(d) ? s.p.weekendFactor : 1) * (s.p.festival ? s.p.festivalFactor : 1) * s.p.demandMult;
    t = end;
  }
  return days;
}
function pantryNow(s: Sim, h: Household): number { return h.pantry - used(s, h.pantryT, s.t); }
function setPantry(s: Sim, h: Household, days: number): void { h.pantry = days; h.pantryT = s.t; }

/** When the pantry will reach `level`, stepping through the days (a weekend day empties it faster). */
function whenPantryAt(s: Sim, h: Household, level: number): number {
  let left = pantryNow(s, h) - level, t = s.t;
  for (let guard = 0; left > 0 && guard < 60; guard++) {
    const d = Math.floor(t / DAY), end = (d + 1) * DAY;
    const rate = (s.isWeekend(d) ? s.p.weekendFactor : 1) * (s.p.festival ? s.p.festivalFactor : 1) * Math.max(0.05, s.p.demandMult);
    const span = ((end - t) / DAY) * rate;
    if (span >= left) return t + (left / rate) * DAY;
    left -= span; t = end;
  }
  return t;
}
/** The first moment at or after `t` inside the household's shopping hour. */
function atPrefHour(s: Sim, h: Household, t: number, r: Rng): number {
  let d = Math.floor(t / DAY);
  let at = d * DAY + h.prefHour * HOUR + r.next() * HOUR;
  if (at < t) { d++; at = d * DAY + h.prefHour * HOUR + r.next() * HOUR; }
  return at;
}

// ------------------------------------------------------------------ building the households
export function startHouseholds(s: Sim, shop: (s: Sim, c: Cluster, r: Rng, h: Household) => void): void {
  shopFn = shop;
  const r = makeRng(s.seed, 'households');
  const p0 = chooseUs({ loyalty: START_LOYALTY, satisfaction: START_SATISFACTION, lastEta: 20 });
  for (const c of s.clusters) {
    // As many households as make the cluster's statistical lookups a day: each shops every ~3 days and picks us p0
    // of the time.
    const n = Math.round((c.lookups * (ORDER_UP_TO_DAYS - REORDER_DAYS)) / p0);
    marketSize.set(c.idx, n / s.p.hhPenetration);
    for (let i = 0; i < n; i++) addHousehold(s, c, r, true);
  }
  // A daily round at 05:00: churn, and new households by word of mouth.
  const daily = () => { dailyRound(s); s.at((s.day + 1) * DAY + 5 * HOUR, daily); };
  s.at(5 * HOUR, daily);
}
let shopFn: (s: Sim, c: Cluster, r: Rng, h: Household) => void = () => {};
const marketSize = new Map<number, number>();

function addHousehold(s: Sim, c: Cluster, r: Rng, atStart: boolean): Household {
  const where = s.scatter(c, r);
  const size = 2 + r.weighted([0.15, 0.3, 0.3, 0.15, 0.1]);           // 2-6 people, mean about 3.75 (ASSUMPTION)
  const h: Household = {
    id: s.households.length, cluster: c, lat: where.lat, lng: where.lng, size, hubId: s.nearestHub(where.lat, where.lng).id,
    sub: r.chance(s.p.subShare), prefHour: r.weighted(HOUR_SHARE),
    ratePerDay: (UNITS_PER_ORDER / (ORDER_UP_TO_DAYS - REORDER_DAYS)) * (size / 3.75),
    pantry: atStart ? r.range(REORDER_DAYS, ORDER_UP_TO_DAYS) : REORDER_DAYS, pantryT: s.t,
    loyalty: atStart ? Math.min(1, Math.max(0, START_LOYALTY + 0.15 * r.normal())) : 0.6,
    satisfaction: START_SATISFACTION, theta: betaDraw(r, 1.5, 98.5),   // mean 1.5% a week (ASSUMPTION; to be fitted)
    lastEta: 20, lastOrderT: -1, orders: 0, active: true, pending: false, k: 0,
  };
  s.households.push(h);
  scheduleNext(s, h);
  return h;
}

/** Book the household's next shopping moment. */
function scheduleNext(s: Sim, h: Household): void {
  const r = makeRng(s.seed, `hh-when:${h.id}:${h.k}`);
  let t: number;
  if (h.sub) t = atPrefHour(s, h, Math.max(s.t + HOUR, (h.lastOrderT < 0 ? s.t + r.range(0, SUB_EVERY_DAYS) * DAY : h.lastOrderT + SUB_EVERY_DAYS * DAY - HOUR)), r);
  else t = atPrefHour(s, h, Math.max(s.t + 60, whenPantryAt(s, h, REORDER_DAYS)), r);
  s.at(t, () => need(s, h));
}

/** The moment a household needs produce. */
function need(s: Sim, h: Household): void {
  if (!h.active) return;
  h.k++;
  const r = makeRng(s.seed, `hh:${h.id}:${h.k}`);
  if (!s.p.householdMode) { setPantry(s, h, ORDER_UP_TO_DAYS); scheduleNext(s, h); return; }   // frozen: buys elsewhere, quietly
  if (h.pending) { scheduleNext(s, h); return; }                    // an order is still on its way
  const hub = s.hubById.get(h.hubId)!;
  if (!h.sub && !r.chance(chooseUs(h))) {                          // the logit: elsewhere this time
    s.count(hub, 'hhElsewhere');
    h.loyalty *= 0.97;
    setPantry(s, h, ORDER_UP_TO_DAYS); scheduleNext(s, h); return;
  }
  shopFn(s, h.cluster, r, h);
}

// ------------------------------------------------------------------ what the shop flow tells a household
/** How many units it wants now: enough to fill its pantry up to ORDER_UP_TO_DAYS. */
export function unitsWanted(s: Sim, h: Household): number {
  const days = h.sub ? SUB_EVERY_DAYS : ORDER_UP_TO_DAYS - Math.max(0, pantryNow(s, h));
  return Math.max(1, Math.min(14, Math.round(days * h.ratePerDay)));
}
export function quoted(h: Household, etaMin: number): void { h.lastEta = etaMin; }

/** The shop could not serve it: nothing on sale, the hold refused, outside every zone, or an outage. */
export function shopFailed(s: Sim, h: Household, why: 'stockout' | 'unserved' | 'outage' | 'abandoned'): void {
  const hub = s.hubById.get(h.hubId)!;
  const r = makeRng(s.seed, `hh-fail:${h.id}:${h.k}`);
  if (why !== 'abandoned') h.satisfaction += LEARN * (0.2 - h.satisfaction);
  s.count(hub, why === 'unserved' ? 'hhUnserved' : 'hhLetDown');
  const u = r.next();
  if (why === 'abandoned' || u >= REACT.store + REACT.postpone) {   // do without for now: the pantry runs on
    setPantry(s, h, Math.max(0, pantryNow(s, h))); scheduleNext(s, h); return;
  }
  if (u < REACT.store) {                                           // buys at another shop
    s.count(hub, 'hhLostToShop');
    h.loyalty *= 0.85;
    setPantry(s, h, ORDER_UP_TO_DAYS); scheduleNext(s, h); return;
  }
  s.count(hub, 'hhPostponed');                                     // tries us again in a few hours
  s.after(r.range(2, 6) * HOUR, () => { if (s.hourOfDay >= s.p.ordersHour0 && s.hourOfDay < s.p.ordersHour1) need(s, h); else scheduleNext(s, h); });
}

/** It paid: the order is on its way. */
export function paid(s: Sim, h: Household, order: Order): void {
  const hub = s.hubById.get(h.hubId)!;
  if (h.lastOrderT >= 0) s.sample(hub, 'orderGapDays', (s.t - h.lastOrderT) / DAY);
  if (h.sub) s.count(hub, 'subOrders');
  h.lastOrderT = s.t; h.orders++; h.pending = true;
  order.hh = h.id;
}

/** The order reached the door, or did not. `units` is what it got; the pantry fills by that much. */
export function delivered(s: Sim, order: Order, ok: boolean, onTime: boolean, unitsOrdered: number): void {
  const h = s.households[order.hh!];
  if (!h) return;
  h.pending = false;
  if (!ok) {                                                        // a failed delivery: the worst experience
    h.satisfaction += LEARN * (0 - h.satisfaction); h.loyalty = Math.max(0, h.loyalty - 0.1);
    setPantry(s, h, ORDER_UP_TO_DAYS);                              // it buys elsewhere the same day
  } else {
    const complete = order.units >= unitsOrdered;
    const score = onTime ? (complete ? 1 : 0.6) : (complete ? 0.4 : 0.2);
    h.satisfaction += LEARN * (score - h.satisfaction);
    h.loyalty += 0.1 * ((score >= 0.6 ? 1 : 0) - h.loyalty);
    setPantry(s, h, Math.max(0, pantryNow(s, h)) + order.units / h.ratePerDay);
  }
  h.satisfaction = Math.min(1, Math.max(0, h.satisfaction)); h.loyalty = Math.min(1, Math.max(0, h.loyalty));
  scheduleNext(s, h);                                               // a subscriber's next slot is set from its last order
}
/** The order was cancelled or its payment failed: nothing is coming. */
export function orderLost(s: Sim, h: Household): void {
  h.pending = false;
  shopFailed(s, h, 'stockout');
}

// ------------------------------------------------------------------ churn and word of mouth
function dailyRound(s: Sim): void {
  if (!s.p.householdMode) return;
  const r = makeRng(s.seed, `hh-day:${s.day}`);
  const adopters = new Map<number, number>();
  for (const h of s.households) {
    if (!h.active) continue;
    // Churn: the weekly chance theta, raised by an unhappy household (x up to 4 at satisfaction 0), taken daily.
    const weekly = Math.min(0.9, h.theta * (1 + 3 * (1 - h.satisfaction)) * s.p.churnMult);
    if (r.chance(1 - Math.pow(1 - weekly, 1 / 7))) {
      h.active = false;
      s.count(s.hubById.get(h.hubId)!, 'hhChurned');
      // An unhappy leaver tells two neighbours, who trust us a little less.
      if (h.satisfaction < 0.5) for (let told = 0, tries = 0; told < 2 && tries < 40; tries++) {
        const n = s.households[r.int(s.households.length)];
        if (n.active && n.cluster === h.cluster && n !== h) { n.loyalty = Math.max(0, n.loyalty - 0.05); told++; }
      }
      continue;
    }
    adopters.set(h.cluster.idx, (adopters.get(h.cluster.idx) ?? 0) + 1);
  }
  // Bass diffusion per cluster: new = (p + q A / M)(M - A) a day.
  for (const c of s.clusters) {
    const M = marketSize.get(c.idx) ?? 0, A = adopters.get(c.idx) ?? 0;
    if (M <= A) continue;
    const n = r.poisson((s.p.bassP + (s.p.bassQ * A) / M) * (M - A));
    for (let i = 0; i < n; i++) { addHousehold(s, c, r, false); s.count(s.nearestHub(c.lat, c.lng), 'hhAdopted'); }
  }
}
