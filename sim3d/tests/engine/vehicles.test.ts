// Vehicles: payload, range, charging, speed and cost (engine/rules/vehicles.ts and its use in sim/delivery.ts).
import { describe, expect, test } from 'vitest';
import { Engine, WARM_END, DAY, METRIC_BY_ID } from '../../engine/index';
import { checkInvariants } from '../../engine/invariants';
import { oneLoad, route } from '../../engine/rules/pooling';
import { chargeMinutes, loadWithin, planRoute, rangeKm, vehicleDayCostINR, VEHICLES } from '../../engine/rules/vehicles';

const hub = { lat: 21.2, lng: 81.35 };
const at = (dLat: number, dLng: number, kg = 1) => ({ lat: hub.lat + dLat, lng: hub.lng + dLng, kg });

describe('vehicle rules', () => {
  test('with nothing over the payload, a load is exactly the code\'s oneLoad', () => {
    const q = [at(0.01, 0), at(-0.01, 0), at(0.012, 0.001), at(0, 0.02), at(0.009, -0.002), at(-0.02, 0.01), at(0.011, 0.003)];
    for (const size of [1, 3, 4, 6, 8]) expect(loadWithin(hub, q, size, 1000)).toEqual(oneLoad(hub, q, size));
  });
  test('the payload limits a load, but the longest-waiting order always goes', () => {
    const q = [at(0.01, 0, 30), at(0.011, 0, 15), at(0.012, 0, 12), at(0.013, 0, 5)];
    const load = loadWithin(hub, q, 6, 25);
    expect(load[0]).toBe(q[0]);
    expect(load).toHaveLength(1);                                  // 30 kg alone is over 25 kg; nothing else fits
    const load2 = loadWithin(hub, q.slice(1), 6, 25);
    expect(load2.reduce((s, o) => s + o.kg, 0)).toBeLessThanOrEqual(25);
  });
  test('up to 7 stops the route is the code\'s exact one; more stops use nearest-neighbour + 2-opt, never worse than nearest-neighbour', () => {
    const small = [at(0.01, 0), at(-0.01, 0.01), at(0.003, 0.02), at(0.02, -0.01)];
    expect(planRoute(hub, small, 1.7)).toEqual(route(hub, small, 1.7));
    const big = Array.from({ length: 25 }, (_, i) => at(Math.sin(i * 2.3) * 0.03, Math.cos(i * 1.7) * 0.03));
    const r = planRoute(hub, big, 1.7);
    expect(new Set(r.stops).size).toBe(25);
    // a 25-stop route inside a ~6 km square: BHH puts the optimum near 0.7124 * sqrt(n * A)
    const straight = r.km / 1.7, bhh = 0.7124 * Math.sqrt(25 * 6.6 * 6.6);
    expect(straight).toBeLessThan(bhh * 1.6);
  });
  test('range fades with battery health; charging is linear, or the swap time', () => {
    const cart = VEHICLES[1];
    expect(rangeKm(cart, 1)).toBe(40);
    expect(rangeKm(cart, 0.8)).toBeCloseTo(32);
    expect(chargeMinutes(cart, 0, 40, 0)).toBe(180);
    expect(chargeMinutes(cart, 20, 40, 0)).toBe(90);
    expect(chargeMinutes(cart, 0, 40, 3)).toBe(3);
  });
  test('the exam\'s cart costs about Rs 2.2 a kg with a Rs 865 driver (agents_and_sizing.md 2.2)', () => {
    const cart = VEHICLES[1];
    const perDay = vehicleDayCostINR(cart, 123, 7.02) + 22500 / 26;
    expect(perDay / 428).toBeGreaterThan(2.1);
    expect(perDay / 428).toBeLessThan(2.3);
  });
});

describe('vehicles in the running model', () => {
  const day = (params: Record<string, number>) => {
    const e = new Engine({ seed: 42, params });
    e.runUntil(WARM_END + DAY);
    return e;
  };
  test('carts on plug charging (no swap) go on charge in the day, and the invariants hold', () => {
    const e = day({ vehicleKind: 1, swapMin: 0 });
    const v = (id: string) => e.value(METRIC_BY_ID.get(id)!, 'region', 'run');
    expect(v('charges')!).toBeGreaterThan(0);
    expect(v('chargeShare')!).toBeGreaterThan(0);
    expect(checkInvariants(e.sim)).toEqual([]);
  });
  test('an electric auto carries more orders a trip than a scooter, and its trips are longer', () => {
    const scooter = day({ vehicleKind: 0, poolMinOrders: 12, poolMaxWaitMin: 30 });
    const auto = day({ vehicleKind: 2, poolMinOrders: 12, poolMaxWaitMin: 30 });
    const v = (e: Engine, id: string) => e.value(METRIC_BY_ID.get(id)!, 'region', 'run')!;
    expect(v(auto, 'poolingFactor')).toBeGreaterThan(v(scooter, 'poolingFactor'));
    expect(v(auto, 'tripMinutes')).toBeGreaterThan(v(scooter, 'tripMinutes'));
    expect(checkInvariants(auto.sim)).toEqual([]);
  });
  test('cost per kg and per order are reported, and a worn battery means more charges', () => {
    const fresh = day({ vehicleKind: 1, swapMin: 0, batteryHealth: 1 });
    const worn = day({ vehicleKind: 1, swapMin: 0, batteryHealth: 0.6 });
    const v = (e: Engine, id: string) => e.value(METRIC_BY_ID.get(id)!, 'region', 'run')!;
    expect(v(fresh, 'costPerKg')).toBeGreaterThan(0);
    expect(v(fresh, 'deliveryCost')).toBeGreaterThan(0);
    expect(v(worn, 'charges')).toBeGreaterThan(v(fresh, 'charges'));
  });
});
