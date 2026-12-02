// The whole engine: the same seed gives the same run, the invariants hold at every minute, and a day is fast.
import { describe, expect, test } from 'vitest';
import { Engine, WARM_END, DAY, HOUR, METRICS } from '../../engine/index';
import { checkInvariants } from '../../engine/invariants';
import { baselineReport } from '../../engine/report';
import { makeRng } from '../../engine/core/rng';
import { CASES } from '../../engine/levers/cases';
import { PARAM_DEFS, clampParam, type ParamKey } from '../../engine/params';

const endOfDay1 = 2 * DAY;

describe('determinism (SIM_SPEC 10.1)', () => {
  test('the same seed gives a byte-identical report, and another seed a different one', () => {
    const run = (seed: number) => { const e = new Engine({ seed }); e.runUntil(endOfDay1); return baselineReport(e, 'x'); };
    const a = run(42), b = run(42), c = run(43);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
  test('the same seed and the same lever log give the same report', () => {
    const run = () => { const e = new Engine({ seed: 7 }); e.runUntil(WARM_END + 12 * HOUR); e.applyCase('C7'); e.applyCase('C20', 1, 2); e.runUntil(endOfDay1); return baselineReport(e, 'x'); };
    expect(run()).toBe(run());
  });
});

describe('performance and memory (SIM_SPEC 10.1)', () => {
  test('one simulated day for every hub runs in under 10 seconds', () => {
    const t = Date.now();
    const e = new Engine({ seed: 42 });
    e.runUntil(endOfDay1);
    expect(Date.now() - t).toBeLessThan(10_000);
  });
  test('seven days keep the same series length as one: ring buffers, nothing grows without bound', () => {
    const e = new Engine({ seed: 42 });
    e.runUntil(WARM_END + 7.5 * DAY);
    expect(e.seriesOf(0, 'region', 99999).length).toBe(2016);
    expect(e.sim.events.length).toBeLessThanOrEqual(600);
    expect(e.sim.recentOrders.length).toBeLessThanOrEqual(400);
    for (const h of e.sim.hubs) expect(h.items.length).toBeLessThan(400);
    expect(checkInvariants(e.sim)).toEqual([]);
  });
});

describe('invariants (SIM_SPEC 10.1), checked every simulated minute', () => {
  test('a baseline day keeps every invariant', () => {
    const e = new Engine({ seed: 42, warm: false });
    for (let t = 60; t <= endOfDay1; t += 60) {
      e.runUntil(t);
      const bad = checkInvariants(e.sim);
      if (bad.length) throw new Error(`at t=${t}: ${bad.slice(0, 5).join(' | ')}`);
    }
  });
  test('levers pulled and removed at random moments never break an invariant (review focus 1)', () => {
    const ids = CASES.filter((c) => !c.parts).map((c) => c.id);
    for (let seed = 1; seed <= 6; seed++) {
      const r = makeRng(seed, 'fuzz');
      const e = new Engine({ seed });
      for (let t = WARM_END; t <= WARM_END + 30 * HOUR; t += 120) {
        if (r.chance(0.03)) e.applyCase(r.pick(ids), r.range(0.2, 2), r.range(0.05, 6));
        if (r.chance(0.01) && e.active.size) e.clearCase(r.pick([...e.active.keys()]));
        e.runUntil(t);
        const bad = checkInvariants(e.sim);
        if (bad.length) throw new Error(`seed ${seed} at t=${t} with ${[...e.active.keys()]}: ${bad.slice(0, 5).join(' | ')}`);
      }
    }
  });
  test('extreme settings are clamped and nothing divides by zero (review focus 2)', () => {
    const e = new Engine({ seed: 3 });
    const set = (k: ParamKey, v: number) => e.setLever(k, v);
    set('pickers', 0); set('agents', -5); set('demandMult', 0); set('poolMinOrders', 99); set('tripMaxOrders', 0);
    set('rideKmh', NaN); set('receivers', 0); set('pickSpeed', 0);
    expect(e.sim.p.agents).toBe(0);
    expect(e.sim.p.poolMinOrders).toBe(PARAM_DEFS.poolMinOrders.max);
    expect(e.sim.p.tripMaxOrders).toBe(1);
    expect(e.sim.p.rideKmh).toBe(PARAM_DEFS.rideKmh.value);
    expect(e.sim.p.pickSpeed).toBe(PARAM_DEFS.pickSpeed.min);
    expect(clampParam('demandMult', Infinity)).toBe(PARAM_DEFS.demandMult.value);
    e.runUntil(WARM_END + 20 * HOUR);
    expect(checkInvariants(e.sim)).toEqual([]);
    for (const level of e.levels()) for (const v of e.values(level)) expect(v === null || Number.isFinite(v)).toBe(true);
    e.clearAll(); set('pickers', 4); set('agents', 5); set('demandMult', 1); set('receivers', 2); set('pickSpeed', 1); set('poolMinOrders', 4); set('tripMaxOrders', 6);
    e.runUntil(WARM_END + 44 * HOUR);
    expect(checkInvariants(e.sim)).toEqual([]);
    expect(e.value(METRICS.find((m) => m.id === 'ordersPerHour')!, 'region', 'run')).toBeGreaterThan(100);
  });
});

describe('metrics', () => {
  test('an empty window reads "No data", never NaN', () => {
    const e = new Engine({ seed: 42 });
    for (const m of METRICS) { const v = e.value(m, 'hub:1'); expect(v === null || Number.isFinite(v)).toBe(true); }
    expect(e.value(METRICS.find((m) => m.id === 'orderToPackedP90')!, 'hub:1')).toBeNull();
  });
  test('every metric has a formula, a source and a unique id', () => {
    expect(new Set(METRICS.map((m) => m.id)).size).toBe(METRICS.length);
    for (const m of METRICS) { expect(m.formula.length).toBeGreaterThan(5); expect(m.source.length).toBeGreaterThan(2); }
    expect(METRICS.filter((m) => m.board).map((m) => m.board).sort((a, b) => a! - b!)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});
