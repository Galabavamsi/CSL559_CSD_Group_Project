// Households as agents (engine/sim/households.ts): calibrated to the statistical model, deterministic, and a
// hindrance leaves a tail that lasts after its lever is off.
import { describe, expect, test } from 'vitest';
import { Engine, WARM_END, DAY, HOUR, METRIC_BY_ID } from '../../engine/index';
import { checkInvariants } from '../../engine/invariants';
import { baselineReport } from '../../engine/report';
import { makeRng } from '../../engine/core/rng';
import { betaDraw, chooseUs } from '../../engine/sim/households';

const v = (e: Engine, id: string) => e.value(METRIC_BY_ID.get(id)!, 'region', 'run');

describe('household rules', () => {
  test('the choice logit rises with loyalty and satisfaction and falls with a long quote', () => {
    const base = { loyalty: 0.7, satisfaction: 0.8, lastEta: 20 };
    expect(chooseUs(base)).toBeCloseTo(0.92, 5);
    expect(chooseUs({ ...base, loyalty: 0.9 })).toBeGreaterThan(chooseUs(base));
    expect(chooseUs({ ...base, satisfaction: 0.3 })).toBeLessThan(chooseUs(base));
    expect(chooseUs({ ...base, lastEta: 60 })).toBeLessThan(chooseUs(base));
  });
  test('Beta draws for the churn propensity have the right mean (a ÷ (a + b))', () => {
    const r = makeRng(1, 'beta');
    let sum = 0; const n = 4000;
    for (let i = 0; i < n; i++) sum += betaDraw(r, 1.5, 98.5);
    expect(sum / n).toBeGreaterThan(0.013);
    expect(sum / n).toBeLessThan(0.017);
  });
});

describe('household mode in the running model', () => {
  test('it is calibrated to the statistical model: orders per hub a day within 15% over three days', () => {
    const a = new Engine({ seed: 42 }), b = new Engine({ seed: 42, params: { householdMode: 1 } });
    a.runUntil(WARM_END + 3 * DAY); b.runUntil(WARM_END + 3 * DAY);
    const x = v(a, 'ordersPerHubDay')!, y = v(b, 'ordersPerHubDay')!;
    expect(Math.abs(y - x) / x).toBeLessThan(0.15);
    expect(v(b, 'hhActive')!).toBeGreaterThan(4000);
    expect(v(b, 'peopleServed')!).toBeGreaterThan(v(b, 'hhActive')!);
    expect(v(b, 'subShareOrders')!).toBeGreaterThan(0.3);
    expect(checkInvariants(b.sim)).toEqual([]);
  });
  test('the same seed gives the same household run', () => {
    const run = () => { const e = new Engine({ seed: 9, params: { householdMode: 1 } }); e.runUntil(WARM_END + 2 * DAY); return baselineReport(e, 'x'); };
    expect(run()).toBe(run());
  });
  test('with households off, household metrics say "no data" and nothing is counted for them', () => {
    const e = new Engine({ seed: 42 });
    e.runUntil(WARM_END + DAY);
    expect(v(e, 'hhActive')).toBeNull();
    expect(v(e, 'hhLostToShop')).toBe(0);
  });
  test('a bad day leaves a tail: two days after the agents are back, households are less satisfied and more have left', () => {
    const a = new Engine({ seed: 42, params: { householdMode: 1 } }), b = new Engine({ seed: 42, params: { householdMode: 1 } });
    const t0 = WARM_END + 2 * HOUR;
    a.runUntil(t0); b.runUntil(t0);
    b.setLever('agents', 1); b.setLever('failRate', 0.15);         // one agent a hub, and many failed doors, for a day
    a.runUntil(t0 + DAY); b.runUntil(t0 + DAY);
    b.setLever('agents', 5); b.setLever('failRate', 0.02);
    a.runUntil(t0 + 3 * DAY); b.runUntil(t0 + 3 * DAY);
    expect(v(b, 'hhSatisfaction')!).toBeLessThan(v(a, 'hhSatisfaction')!);
    expect(v(b, 'hhChurned')!).toBeGreaterThan(v(a, 'hhChurned')!);
    expect(v(b, 'hhLostToShop')!).toBeGreaterThan(v(a, 'hhLostToShop')!);
    expect(checkInvariants(b.sim)).toEqual([]);
  });
  test('stronger word of mouth brings more households in', () => {
    const a = new Engine({ seed: 42, params: { householdMode: 1 } }), b = new Engine({ seed: 42, params: { householdMode: 1, bassQ: 0.03 } });
    a.runUntil(WARM_END + 2 * DAY); b.runUntil(WARM_END + 2 * DAY);
    expect(v(b, 'hhAdopted')!).toBeGreaterThan(v(a, 'hhAdopted')!);
  });
});
