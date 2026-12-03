// How many people can the network serve, and what limits it; and the exam's sizing arithmetic (CSL559 A3).
// Two halves:
//   capacity()     reads the running model: for each station of a hub, how many orders a day it could handle at the
//                  rate it is working now, and which one binds. People served follow from the binding one.
//   examSizing()   pure arithmetic from the exam's inputs: warehouses, land, farmers, vehicles, cost per kg, and the
//                  load on the digital side. sim3d-brief/research/agents_and_sizing.md section 2 works it by hand.
import { makeCtx, type Ctx } from './metrics/registry';
import type { Engine, LevelKey } from './index';
import { HOUR_SHARE } from './params';
import { KIND_KEY, VEHICLES, vehicleDayCostINR, type VehicleSpec } from './rules/vehicles';
import type { CounterName } from './metrics/counters';

export interface FleetRow { name: string; agents: number; trips: number; kg: number; costPerKg: number | null; tripShare: number | null }
export type Fleet = FleetRow[];
/** Each vehicle the hubs in view use: its agents now, and its trips, kg delivered and cost per kg over the run. */
export function fleet(e: Engine, level: LevelKey): Fleet {
  const hubs = e.hubsOf(level), c = makeCtx(e.sim, hubs, Infinity), trips = c.d('trips');
  return KIND_KEY.map((k, i) => {
    const t = c.d(`trips_${k}` as CounterName), kg = c.d(`kg_${k}` as CounterName), spend = c.d(`spend_${k}` as CounterName);
    return { name: VEHICLES[i].name, agents: hubs.reduce((x, h) => x + h.agents.filter((a) => !a.leaving && a.kind === i).length, 0), trips: t, kg, costPerKg: kg > 0 ? spend / kg : null, tripShare: trips > 0 ? t / trips : null };
  }).filter((r) => r.agents > 0 || r.trips > 0);
}

export interface CapacityRow { station: string; perDay: number | null; formula: string; binding: boolean }
export interface Capacity { hubs: number; ordersNow: number | null; rows: CapacityRow[]; limit: string; peopleServed: number | null; peopleFormula: string }

const OPEN_H = 16;              // the shop is open 06:00-22:00 (HLD p.11)
const TARGET_UTIL = 0.85;       // run a station at most 85% busy, or queues grow without bound (M/M/c: waits blow up as load nears 1)
const PEOPLE_PER_HOUSEHOLD = 3.75;   // the household model's mean size (sim/households.ts)
const DAYS_BETWEEN_ORDERS = 3;       // a household shops every ~3 days (sim/households.ts)

/** Orders a day each station of the hubs at `level` could handle, at the rates measured in this run. */
export function capacity(e: Engine, level: LevelKey): Capacity {
  const hubs = e.hubsOf(level);
  const c: Ctx = makeCtx(e.sim, hubs, Infinity);
  const orders = c.d('orders'), days = c.days;
  const perHub = (f: (h: (typeof hubs)[number]) => number) => hubs.reduce((x, h) => x + f(h), 0);
  const rows: CapacityRow[] = [];
  const row = (station: string, perDay: number | null, formula: string) => rows.push({ station, perDay: perDay !== null && Number.isFinite(perDay) ? perDay : null, formula, binding: false });

  // Picking and packing: picker-seconds each order takes, measured.
  const secPerOrder = c.d('jobsPacked') > 0 ? c.d('pickerSeconds') / c.d('jobsPacked') : null;
  const pickers = perHub((h) => h.pickers.filter((p) => !p.leaving).length);
  row('Pickers (pick and pack)', secPerOrder ? (pickers * OPEN_H * 3600 * TARGET_UTIL) / secPerOrder : null,
    `${pickers} pickers × 16 h × 85% ÷ ${secPerOrder ? secPerOrder.toFixed(0) : '?'} picker-seconds an order`);
  // Delivery: agent-seconds each order takes on a trip, measured.
  const agentSecPerOrder = c.d('tripOrders') > 0 ? c.d('agentBusySeconds') / c.d('tripOrders') : null;
  const agents = perHub((h) => h.agents.filter((a) => !a.leaving).length);
  row('Delivery agents', agentSecPerOrder ? (agents * OPEN_H * 3600 * TARGET_UTIL) / agentSecPerOrder : null,
    `${agents} agents × 16 h × 85% ÷ ${agentSecPerOrder ? (agentSecPerOrder / 60).toFixed(1) : '?'} agent-minutes an order (trip time shared by its orders)`);
  // Shelves: a hub is restocked once a day, so a zone sells at most what its shelves hold a day, less the safety
  // stock (z = 1.65 x the day-to-day swing, forecasting/service.py:73) and the nightly request's margin.
  const unitsPerOrder = orders > 0 ? c.d('unitsSold') / Math.max(1, c.d('jobsPacked')) : null;
  const headroom = 1 + 1.65 * e.sim.p.tasteNoise + e.sim.p.requestMargin;
  for (const zone of ['chilled', 'ambient'] as const) {
    const share = e.sim.skus.filter((s) => s.zone === zone).reduce((x, s) => x + s.popularity, 0) / e.sim.skus.reduce((x, s) => x + s.popularity, 0);
    const cap = perHub((h) => h.bins.filter((b) => b.zone === zone).reduce((x, b) => x + b.capacity, 0));
    row(zone === 'chilled' ? 'Cold room shelves (one drop a day)' : 'Ambient shelves (one drop a day)', unitsPerOrder ? cap / headroom / (unitsPerOrder * share) : null,
      `${cap} ${zone} units of shelf ÷ ${headroom.toFixed(2)} (safety stock and margin) ÷ (${unitsPerOrder ? unitsPerOrder.toFixed(2) : '?'} units an order × ${(share * 100).toFixed(0)}% ${zone}). Leaves out the item mix inside the zone, so the real limit is lower`);
  }
  // Receiving: weighing takes a base time a lot plus time per 10 kg. More demand means bigger lots, not more lots,
  // so the window's minutes, less each lot's base time, cap the kg that can come in.
  const receivers = perHub((h) => h.receivers.filter((r) => !r.leaving).length);
  const lotsDay = c.d('lotsReceived') / days, kgIn = c.d('receivedG') / 1000;
  const freeMin = receivers * e.sim.p.intakeHours * 60 - lotsDay * e.sim.p.weighBaseMin;
  const kgMax = (freeMin * 10) / Math.max(0.01, e.sim.p.weighPer10KgMin);
  row('Receivers (drop window)', orders > 0 && kgIn > 0 ? kgMax / (kgIn / orders) : null,
    `(${receivers} QC stations × ${e.sim.p.intakeHours} h − ${lotsDay.toFixed(0)} lots × ${e.sim.p.weighBaseMin} min) ÷ ${e.sim.p.weighPer10KgMin} min per 10 kg = ${Math.round(kgMax)} kg a day, ÷ ${orders > 0 ? (kgIn / orders).toFixed(2) : '?'} kg taken in an order`);
  // Staging shelves (Little's law, L = λW): bags held ÷ hours a bag waits = bags an hour at the peak.
  const waits = c.smp('toRider');
  const waitH = waits.length ? waits.reduce((x, v) => x + v, 0) / waits.length / 3600 + 0.05 : null;   // + 3 min on the shelf before packing ends
  const peakShare = Math.max(...HOUR_SHARE);
  row('Staging shelves (Little)', waitH ? ((hubs.length * e.sim.p.stagingBags) / waitH) / peakShare : null,
    `${hubs.length * e.sim.p.stagingBags} bag places ÷ ${waitH ? (waitH * 60).toFixed(1) : '?'} min a bag waits = bags an hour at the peak, ÷ ${(peakShare * 100).toFixed(0)}% of the day in the peak hour`);

  let min: CapacityRow | null = null;
  if (orders > 0) for (const r of rows) if (r.perDay !== null && (!min || r.perDay < min.perDay!)) min = r;
  if (min) min.binding = true;
  const ordersNow = orders > 0 ? orders / days : null;
  const peopleServed = min?.perDay ? min.perDay * DAYS_BETWEEN_ORDERS * PEOPLE_PER_HOUSEHOLD : null;
  return {
    hubs: hubs.length, ordersNow, rows, limit: min?.station ?? '—', peopleServed,
    peopleFormula: `${min?.perDay ? Math.round(min.perDay) : '?'} orders a day at the limit × a household ordering every ${DAYS_BETWEEN_ORDERS} days × ${PEOPLE_PER_HOUSEHOLD} people a household`,
  };
}

// ------------------------------------------------------------------ the exam's sizing (A3)
export interface ExamInputs {
  cityKm2: number; density: number; radiusKm: number; peoplePerKm2Farm: number; holdingM2: number; urbanPop: number;
  kgPerFamilyWeek: number; familySize: number; adoption: number; orderKg: number; roadFactor: number;
  stopMin: number; shiftH: number; driverPerMonth: number; workDays: number; inrPerKWh: number; subShare: number;
  ondemandPerWeek: number; subPerWeek: number; callsPerOrder: number; peakShare: number; festival: number;
}
export const EXAM_DEFAULTS: ExamInputs = {
  cityKm2: 324, density: 1750, radiusKm: 6, peoplePerKm2Farm: 4000, holdingM2: 10000, urbanPop: 1_000_000,
  kgPerFamilyWeek: 21.42, familySize: 4, adoption: 1, orderKg: 10.7, roadFactor: 1.34,
  stopMin: 4, shiftH: 10.5, driverPerMonth: 22500, workDays: 26, inrPerKWh: 7.02, subShare: 0.5,
  ondemandPerWeek: 3, subPerWeek: 2, callsPerOrder: 80, peakShare: 0.12, festival: 2,
};
export interface VehiclePlan { name: string; ordersPerTrip: number; kgPerTrip: number; tripKm: number; tripMin: number; tripsPerDay: number; kgPerDay: number; costPerDay: number; costPerKg: number; costPerOrder: number; charges: number; fleetForHalf: number }

/** The exam's sizing, worked from its inputs. Formulas and sources: agents_and_sizing.md section 2. */
export function examSizing(x: ExamInputs) {
  const pop = x.cityKm2 * x.density, families = pop / x.familySize;
  const circle = Math.PI * x.radiusKm ** 2, hex = (3 * Math.sqrt(3) / 2) * x.radiusKm ** 2;
  const warehouses = Math.ceil(x.cityKm2 / hex);
  const landKm2 = x.urbanPop / x.peoplePerKm2Farm, farmers = (landKm2 * 1e6) / x.holdingM2;
  const kgDay = (families * x.kgPerFamilyWeek * x.adoption) / 7, kgPerWh = kgDay / warehouses;
  // Daganzo: a trip is 2 × the mean distance to the centre of a disc (2R/3) plus the hops between stops, 0.7124 ÷ √(stops per km² in an hour).
  const ordersDay = kgPerWh / x.orderKg, area = circle, densityHour = ordersDay / area / 16, hop = 0.7124 / Math.sqrt(Math.max(densityHour, 1e-6));
  const plan = (v: VehicleSpec, speed: number): VehiclePlan => {
    const n = Math.max(1, Math.min(v.maxStops || 99, Math.floor((v.payloadKg * 0.9) / x.orderKg)));
    const tripKm = (2 * (2 * x.radiusKm) / 3 + n * hop) * x.roadFactor;
    const tripMin = (tripKm / speed) * 60 + n * x.stopMin + 5;
    const tripsPerDay = Math.min(10, Math.floor((x.shiftH * 60) / tripMin));
    const km = tripsPerDay * tripKm, kgPerDayV = tripsPerDay * n * x.orderKg;
    const costPerDay = vehicleDayCostINR(v, km, x.inrPerKWh) + x.driverPerMonth / x.workDays;
    return { name: v.name, ordersPerTrip: n, kgPerTrip: n * x.orderKg, tripKm, tripMin, tripsPerDay, kgPerDay: kgPerDayV, costPerDay,
      costPerKg: costPerDay / kgPerDayV, costPerOrder: costPerDay / (tripsPerDay * n), charges: Math.max(0, Math.ceil(km / v.rangeKm) - 1),
      fleetForHalf: Math.ceil((kgPerWh / 2) / kgPerDayV) };
  };
  const vehicles = [plan(VEHICLES[1], 20), plan(VEHICLES[2], 25), plan(VEHICLES[3], 14)];
  // The digital side: orders a day, the peak, API calls, storage.
  const fam = families * x.adoption;
  const ondemand = (fam * (1 - x.subShare) * x.ondemandPerWeek) / 7, sub = (fam * x.subShare * x.subPerWeek) / 7;
  const peakOrdersS = (ondemand * x.peakShare * x.festival) / 3600, peakApi = peakOrdersS * x.callsPerOrder;
  const ordersAll = ondemand + sub;
  return {
    pop, families, circle, hex, warehouses, landKm2, landShare: landKm2 / 2000, farmers, kgDay, kgPerWh, ordersDay, hop, vehicles,
    digital: { ondemand, sub, peakOrdersS, peakApi, inFlight: peakApi * 0.05, rowsMBDay: (ordersAll * 3300) / 1e6, photosGBDay: (ordersAll * 150e3) / 1e9 },
  };
}
