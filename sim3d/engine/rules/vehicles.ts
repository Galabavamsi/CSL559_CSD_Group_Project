// Delivery vehicles: what each kind carries, how far it goes on a charge, how long a charge takes, and what it costs.
// The Python app has no vehicles (an agent is a person), so every value here is a simulator ASSUMPTION or comes from
// the exam brief (CSL559 end-semester, A3) and the sources in sim3d-brief/research/agents_and_sizing.md.
import { bearing, distanceKm, type LatLng } from '../geo/distance';
import { pyRound } from '../core/pymath';
import { route } from './pooling';

export interface VehicleSpec {
  name: string;
  payloadKg: number;       // most kg on one trip
  rangeKm: number;         // road km on a full charge, when new
  maxKmh: number;          // the vehicle's own top speed in town; the riding speed is the lower of this and rideKmh
  maxStops: number;        // most orders on one trip; 0 = the code's TRIP_MAX_ORDERS
  chargeFullMin: number;   // minutes to charge from empty to full at the hub's plug
  capexINR: number;        // price new
  lifeYears: number;       // years before it is replaced
  kWhPerKm: number;        // energy used per road km
  upkeepPerDayINR: number; // tyres, brakes, servicing, insurance, spread over the days
  source: string;
}

export const VEHICLES: readonly VehicleSpec[] = [
  { name: 'E-scooter', payloadKg: 25, rangeKm: 80, maxKmh: 40, maxStops: 0, chargeFullMin: 240, capexINR: 90000, lifeYears: 4,
    kWhPerKm: 0.03, upkeepPerDayINR: 25,
    source: 'ASSUMPTION: the model\'s scooter (25 kg, as before); 80 km and 4 h on a home-style plug are typical of a city e-scooter' },
  { name: 'Battery cart', payloadKg: 50, rangeKm: 40, maxKmh: 20, maxStops: 0, chargeFullMin: 180, capexINR: 40000, lifeYears: 3,
    kWhPerKm: 0.03, upkeepPerDayINR: 20,
    source: 'Exam A3: Rs 40,000, 50 kg, 40 km a charge. ASSUMPTION: 20 km/h in town (a low-speed EV), 3 h to charge, 3 years' },
  { name: 'Electric auto', payloadKg: 300, rangeKm: 70, maxKmh: 25, maxStops: 25, chargeFullMin: 210, capexINR: 200000, lifeYears: 5,
    kWhPerKm: 0.12, upkeepPerDayINR: 50,
    source: 'Exam A3: Rs 2,00,000, 300 kg, 70 km a charge. ASSUMPTION: 25 stops a trip, 3.5 h to charge, 5 years' },
  { name: 'Bicycle', payloadKg: 15, rangeKm: 9999, maxKmh: 14, maxStops: 3, chargeFullMin: 0, capexINR: 8000, lifeYears: 3,
    kWhPerKm: 0, upkeepPerDayINR: 5,
    source: 'ASSUMPTION: a cargo bicycle with a front basket and a rear box, 15 kg, 3 stops, about 14 km/h in town; no battery, so its range is the rider\'s (params.bikeMaxTripKm)' },
];
/** Short names, used in counter names and on screen; the index is the vehicle kind. */
export const KIND_KEY = ['scooter', 'cart', 'auto', 'bike'] as const;
export type KindKey = (typeof KIND_KEY)[number];

export function vehicleOf(kind: number): VehicleSpec {
  return VEHICLES[Math.max(0, Math.min(VEHICLES.length - 1, Math.round(kind)))];
}

/** Riding speed on road km: the lower of the street (rideKmh) and the vehicle. */
export function speedKmh(v: VehicleSpec, rideKmh: number): number { return Math.min(rideKmh, v.maxKmh); }

/** Road km left on a charge, with the battery's fade: capacity falls linearly to 80% at the end of its life
 *  (ASSUMPTION: the usual end-of-life mark for a traction battery). `health` is 1 when new, 0.8 at end of life. */
export function rangeKm(v: VehicleSpec, health: number): number { return v.rangeKm * Math.max(0.5, Math.min(1, health)); }

/** Minutes to charge from `leftKm` back to full. Linear, which is close for the bulk of a lithium charge. With a
 *  battery swap the time is the swap, whatever the level. */
export function chargeMinutes(v: VehicleSpec, leftKm: number, fullKm: number, swapMin: number): number {
  if (swapMin > 0) return swapMin;
  return v.chargeFullMin * Math.max(0, Math.min(1, 1 - leftKm / fullKm));
}

/** Cost of running one vehicle for a day, before its driver: what it loses in value, its upkeep, and its energy.
 *  Rs per kWh is the Chhattisgarh EV-charging tariff for 2025-26 (Rs 7.02, The Hitavada, 12 July 2025). */
export function vehicleDayCostINR(v: VehicleSpec, km: number, inrPerKWh: number): number {
  return v.capexINR / (v.lifeYears * 365) + v.upkeepPerDayINR + km * v.kWhPerKm * inrPerKWh;
}

/** Which waiting orders share a trip, now that a trip is limited by kg as well as by count. The ranking is the code's
 *  (pooling.oneLoad: the longest-waiting order, then the nearest in compass direction); orders are then taken in that
 *  rank while they still fit. The longest-waiting order always goes, even alone over the payload, so nothing waits
 *  for ever. When nothing is over the payload this is exactly oneLoad. */
export function loadWithin<T extends LatLng & { kg: number }>(hub: LatLng, queue: readonly T[], size: number, maxKg: number): T[] {
  let ranked: T[];
  if (queue.length <= size) ranked = [...queue];
  else {
    const turn = bearing(hub, queue[0]);
    const apart = (o: T) => { const d = Math.abs(bearing(hub, o) - turn) % 360; return Math.min(d, 360 - d); };
    const others = queue.slice(1).map((o, place) => ({ o, place, d: apart(o) })).sort((a, b) => a.d - b.d || a.place - b.place);
    ranked = [queue[0], ...others.map((x) => x.o)];
  }
  const out: T[] = [];
  let kg = 0;
  for (const o of ranked) {
    if (out.length >= size) break;
    if (out.length && kg + o.kg > maxKg) continue;
    out.push(o); kg += o.kg;
  }
  // keep the queue's own order when every waiting order fits, as oneLoad does
  return out;
}

/** The order of the stops. Up to 7 stops: every order is tried, as the code does (pooling.route). More stops (an
 *  auto's trip) cannot be tried one by one (25! orders), so the nearest stop is taken next and the route is then
 *  improved by 2-opt, reversing a stretch whenever that shortens it, until no reversal helps. */
export function planRoute<T extends LatLng>(hub: LatLng, load: readonly T[], roadFactor: number): { stops: T[]; km: number } {
  if (load.length <= 7) return route(hub, load, roadFactor);
  const pts: LatLng[] = [hub, ...load];
  const n = pts.length;
  const d = pts.map((a) => pts.map((b) => distanceKm(a.lat, a.lng, b.lat, b.lng)));
  const tour = [0];
  const used = new Array<boolean>(n).fill(false); used[0] = true;
  for (let k = 1; k < n; k++) {
    const last = tour[tour.length - 1];
    let best = -1;
    for (let j = 1; j < n; j++) if (!used[j] && (best < 0 || d[last][j] < d[last][best])) best = j;
    tour.push(best); used[best] = true;
  }
  tour.push(0);
  for (let improved = true; improved;) {
    improved = false;
    for (let i = 1; i < tour.length - 2; i++) for (let j = i + 1; j < tour.length - 1; j++) {
      const delta = d[tour[i - 1]][tour[j]] + d[tour[i]][tour[j + 1]] - d[tour[i - 1]][tour[i]] - d[tour[j]][tour[j + 1]];
      if (delta < -1e-9) { tour.splice(i, j - i + 1, ...tour.slice(i, j + 1).reverse()); improved = true; }
    }
  }
  let km = 0;
  for (let i = 0; i + 1 < tour.length; i++) km += d[tour[i]][tour[i + 1]];
  return { stops: tour.slice(1, -1).map((i) => load[i - 1]), km: pyRound(km * roadFactor, 2) };
}
