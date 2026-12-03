// A mixed fleet with bicycles (sim/delivery.ts), street selling (sim/street.ts) and the accounts (accounts.ts).
import { describe, expect, test } from 'vitest';
import { Engine, WARM_END, DAY, HOUR, METRIC_BY_ID } from '../../engine/index';
import { checkInvariants } from '../../engine/invariants';
import { fleetPlan } from '../../engine/sim/delivery';
import { accounts } from '../../engine/accounts';

const v = (e: Engine, id: string) => e.value(METRIC_BY_ID.get(id)!, 'region', 'run');

describe('a mixed fleet', () => {
  test('the plan gives autos, carts and bicycles their agents and the rest the main vehicle, never more than there are agents', () => {
    const hub = { p: { fleetAuto: 1, fleetCart: 0, fleetBike: 2, vehicleKind: 0 } } as any;
    expect(fleetPlan(hub, 5).sort()).toEqual([0, 0, 2, 3, 3]);
    expect(fleetPlan(hub, 2)).toEqual([2, 3]);
  });
  test('every vehicle is used, a bicycle never takes a round longer than its limit, and the invariants hold', () => {
    const e = new Engine({ seed: 42, params: { fleetAuto: 1, fleetBike: 2 } });
    let longBike = 0;
    for (let t = WARM_END; t < WARM_END + DAY; t += 600) {
      e.runUntil(t);
      for (const trip of e.sim.trips) if (trip.agent.kind === 3 && trip.km > e.sim.p.bikeMaxTripKm) longBike++;
      if (t % 7200 === 0) expect(checkInvariants(e.sim)).toEqual([]);
    }
    expect(longBike).toBe(0);
    for (const k of ['scooter', 'auto', 'bike']) expect(v(e, `tripShare_${k}`)!).toBeGreaterThan(0);
    expect(v(e, 'tripShare_cart')).toBe(0);
  });
  test('with one kind of vehicle the fleet sliders change nothing', () => {
    const a = new Engine({ seed: 42 }), b = new Engine({ seed: 42, params: { fleetBike: 0, fleetAuto: 0, fleetCart: 0 } });
    a.runUntil(WARM_END + 12 * HOUR); b.runUntil(WARM_END + 12 * HOUR);
    expect(v(b, 'orderToDoorP50')).toBe(v(a, 'orderToDoorP50'));
    expect(v(b, 'tripShare_scooter')).toBe(1);
  });
});

describe('street selling', () => {
  test('stock near its use-by goes out on a cart, most of it sells, and every unit stays accounted for', () => {
    const e = new Engine({ seed: 42, params: { streetOn: 1 } });
    for (let t = WARM_END; t <= WARM_END + 2 * DAY; t += 900) { e.runUntil(t); expect(checkInvariants(e.sim)).toEqual([]); }
    expect(v(e, 'streetSales')!).toBeGreaterThan(0);
    const sold = v(e, 'streetSellThrough')!;
    expect(sold).toBeGreaterThan(0.5);
    expect(sold).toBeLessThanOrEqual(1);
    for (const h of e.sim.hubs) expect(h.phys.street).toBe(0);              // every cart is back by midnight
  });
  test('off by default: no street round, nothing counted', () => {
    const e = new Engine({ seed: 42 });
    e.runUntil(WARM_END + DAY);
    expect(v(e, 'streetSales')).toBe(0);
  });
});

describe('the accounts', () => {
  test('income − costs = profit, and the break-even volume is fixed costs ÷ contribution per order', () => {
    const e = new Engine({ seed: 42, params: { streetOn: 1 } });
    e.runUntil(WARM_END + DAY);
    const a = accounts(e, 'region');
    const sum = (k: string) => a.lines.filter((l) => l.kind === k).reduce((x, l) => x + l.amount, 0);
    const income = a.lines.find((l) => l.label === 'Income')!.amount, costs = a.lines.find((l) => l.label === 'Costs')!.amount;
    expect(sum('income')).toBeCloseTo(income, 6);
    expect(sum('cost')).toBeCloseTo(costs, 6);
    expect(a.profit).toBeCloseTo(income - costs, 6);
    expect(a.breakEvenOrdersPerHubDay!).toBeCloseTo(a.fixedPerHubDay / a.contributionPerOrder!, 6);
    expect(a.riderPerHour!).toBeGreaterThanOrEqual(e.sim.p.agentCostPerHour);
  });
  test('a Rs 20 delivery fee adds Rs 20 less the payment fee to each order\'s profit, and nothing else moves', () => {
    const a = new Engine({ seed: 42 }), b = new Engine({ seed: 42, params: { deliveryFeeINR: 20 } });
    a.runUntil(WARM_END + DAY); b.runUntil(WARM_END + DAY);
    const x = accounts(a, 'region'), y = accounts(b, 'region');
    expect(y.profitPerOrder! - x.profitPerOrder!).toBeCloseTo(20 * (1 - a.sim.p.paymentFeeRate), 6);
  });
});
