// The sizing panel's arithmetic (engine/sizing.ts) against the hand-worked numbers in
// sim3d-brief/research/agents_and_sizing.md section 2, and the capacity read from a running model.
import { describe, expect, test } from 'vitest';
import { Engine, WARM_END, DAY } from '../../engine/index';
import { capacity, examSizing, EXAM_DEFAULTS } from '../../engine/sizing';

describe('the exam\'s sizing (A3)', () => {
  const r = examSizing(EXAM_DEFAULTS);
  test('warehouses, land and farmers', () => {
    expect(r.pop).toBe(567000);
    expect(r.warehouses).toBe(4);
    expect(r.landKm2).toBe(250);
    expect(r.farmers).toBe(25000);
    expect(r.kgPerWh / 1000).toBeCloseTo(108.4, 1);
  });
  test('the cart costs about Rs 2.2 a kg and the auto about Rs 1.0, and the auto is limited by its doors', () => {
    const [cart, auto] = r.vehicles;
    expect(cart.costPerKg).toBeCloseTo(2.21, 1);
    expect(auto.costPerKg).toBeCloseTo(1.02, 1);
    expect(cart.tripsPerDay).toBe(10);
    expect(auto.tripsPerDay).toBeLessThan(10);
    expect(cart.fleetForHalf).toBe(127);
    expect(auto.fleetForHalf).toBe(51);
  });
  test('the digital side', () => {
    expect(Math.round(r.digital.peakApi)).toBe(162);
    expect(Math.round(r.digital.ondemand + r.digital.sub)).toBe(50625);
  });
});

describe('capacity of the running model', () => {
  test('a station binds; one picker makes picking the limit; people served follow from it', () => {
    const e = new Engine({ seed: 42 });
    e.runUntil(WARM_END + DAY);
    const c = capacity(e, 'hub:3');
    expect(c.rows.filter((r) => r.binding)).toHaveLength(1);
    expect(c.peopleServed!).toBeGreaterThan(0);
    const f = new Engine({ seed: 42, params: { pickers: 1, pickSpeed: 0.25 } });
    f.runUntil(WARM_END + DAY);
    expect(capacity(f, 'hub:3').limit).toMatch(/Pickers/);
  });
});
