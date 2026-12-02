// Tests that pin the defects a fresh reviewer found in the engine. Each failed before its fix.
import { describe, expect, test } from 'vitest';
import { Engine, WARM_END, DAY, HOUR, METRICS } from '../../engine/index';
import { checkInvariants } from '../../engine/invariants';
import { errorSpread, weekdayAverage } from '../../engine/rules/forecast';
import { onWayUnits } from '../../engine/sim/supply';
import { PARAM_DEFS } from '../../engine/params';
import { followStory, hubSnap } from '../../engine/snapshot';

const metric = (id: string) => METRICS.find((m) => m.id === id)!;

describe('overlapping cases restore every lever (review finding 1)', () => {
  test('C7 then C8 on the same hub: when both have ended, the hub is as it was', () => {
    const e = new Engine({ seed: 5 });
    e.runUntil(WARM_END + 12 * HOUR);
    e.applyCase('C7', 1, 1);
    e.runUntil(e.now() + 600);
    e.applyCase('C8', 1, 2);
    const hub = e.hubByCode('BH-01')!;
    e.runUntil(e.now() + 1.5 * HOUR);                             // C7 has ended, C8 still holds the hub
    expect(hub.p.pickers).toBe(1);
    expect(e.sim.p.batchPickingOn).toBe(0);
    e.runUntil(e.now() + 3 * HOUR);
    expect(Object.keys(hub.p)).toEqual([]);
    expect(e.sim.p.batchPickingOn).toBe(1);
    expect(hub.pickers.filter((p) => !p.leaving).length).toBe(4);
  });
  test('C20 then C21 share the failed-delivery lever: the later value holds while both run, the default returns after', () => {
    const e = new Engine({ seed: 5 });
    e.runUntil(WARM_END + 12 * HOUR);
    e.applyCase('C20', 1, 2);
    e.applyCase('C21', 1, 1);
    expect(e.sim.p.failRate).toBe(0.15);
    e.runUntil(e.now() + 1.5 * HOUR);                             // C21 has ended: C20's value is back
    expect(e.sim.p.failRate).toBe(0.08);
    expect(e.sim.p.rideKmh).toBe(12.5);
    e.runUntil(e.now() + 1 * HOUR);
    expect(e.sim.p.failRate).toBe(PARAM_DEFS.failRate.value);
    expect(e.sim.p.wrongCodeRate).toBe(PARAM_DEFS.wrongCodeRate.value);
    expect(e.sim.p.rideKmh).toBe(PARAM_DEFS.rideKmh.value);
  });
  test('a slider the user moved before a case is what the case gives back', () => {
    const e = new Engine({ seed: 5 });
    e.setLever('failRate', 0.05);
    e.applyCase('C21', 1, 1);
    e.runUntil(e.now() + 2 * HOUR);
    expect(e.sim.p.failRate).toBe(0.05);
  });
});

describe('empty shelves never take what an unpaid cart holds (review findings 2 and 3)', () => {
  test('with heavy shrinkage and many abandoned carts, reserved never passes on hand', () => {
    for (const seed of [1, 2, 3]) {
      const e = new Engine({ seed });
      e.setLever('shrinkPerDay', 0.05); e.setLever('abandonRate', 0.7); e.setLever('demandMult', 2.5); e.setLever('holdMinutes', 30);
      for (let t = WARM_END; t <= WARM_END + 42 * HOUR; t += 60) {
        e.runUntil(t);
        const bad = checkInvariants(e.sim);
        if (bad.length) throw new Error(`seed ${seed} at t=${t}: ${bad.slice(0, 3).join(' | ')}`);
      }
      expect(e.value(metric('shortEvents'), 'region', 'run')).toBeGreaterThan(10);
    }
  });
});

describe('a lot whose farmer never came stops counting as "on its way" (review finding 4)', () => {
  test('after the drop window has closed, a no-show lot no longer shrinks the next request', () => {
    const e = new Engine({ seed: 9 });
    e.setLever('noShowRate', 0.6);
    e.runUntil(WARM_END + 7 * HOUR);                              // 12:00 on day 1: the window shut at 09:00
    for (const hub of e.sim.hubs) {
      expect(hub.expected.filter((l) => l.noShow).length).toBeGreaterThan(0);
      expect(onWayUnits(e.sim, hub).reduce((a, b) => a + b, 0)).toBe(0);
    }
  });
});

describe('crate slots are never oversubscribed (review finding 5)', () => {
  test('with no agents and five slots, no more than five bags are ever staged and every bag has a real slot', () => {
    const e = new Engine({ seed: 4 });
    const hub = e.hubByCode('BH-02')!;
    e.setLever('stagingBags', 5, hub.id); e.setLever('agents', 1, hub.id); e.setLever('demandMult', 2.5);
    let blocked = 0;
    for (let t = WARM_END + HOUR; t <= WARM_END + 16 * HOUR; t += 20) {
      e.runUntil(t);
      expect(hub.crate.filter(Boolean).length).toBeLessThanOrEqual(5);
      for (const o of hub.waiting) expect(o.crateSlot).toBeGreaterThanOrEqual(0);
      blocked = Math.max(blocked, hub.packBlocked.length);
    }
    expect(checkInvariants(e.sim)).toEqual([]);
    expect(blocked).toBeGreaterThan(1);                           // several pickers really were held up at once
    e.setLever('agents', 5, hub.id); e.setLever('stagingBags', 40, hub.id);
    expect(hub.packBlocked.length).toBe(0);                       // more slots: they get going again at once
    expect(hub.pickers.every((p) => p.state === 'packing')).toBe(true);
    for (let t = e.now(), end = t + 2 * HOUR; t <= end; t += 60) {    // the backlog fills the 40 slots, and never more
      e.runUntil(t);
      expect(hub.crate.filter(Boolean).length).toBeLessThanOrEqual(40);
    }
    expect(checkInvariants(e.sim)).toEqual([]);
  });
});

describe('a payment after the hold has run out is refused (review finding 6)', () => {
  test('no order is ever paid after its hold expired, even before the sweeper has passed', () => {
    const e = new Engine({ seed: 6 });
    e.setLever('holdMinutes', 3);
    e.runUntil(WARM_END + 8 * HOUR);
    expect(e.sim.recentOrders.length).toBeGreaterThan(50);
    for (const o of e.sim.recentOrders) expect(o.tPaid).toBeLessThanOrEqual(o.hold.expiresAt);
  });
});

describe('forecast error spread as the Python computes it (review finding 7)', () => {
  const hist = new Map<number, number>();
  for (let d = 0; d < 28; d++) hist.set(d, 10 + ((d * 7) % 5) + (d % 7 === 5 || d % 7 === 6 ? 6 : 0));
  const days = Array.from({ length: 14 }, (_, i) => 14 + i);
  test('the population standard deviation of the errors on the scored days', () => {
    expect(errorSpread(hist, days, weekdayAverage)).toBeCloseTo(1.907029899752165, 9);
  });
  test('with under a week of scored days, the spread of the sales themselves stands in', () => {
    const short = new Map([...hist].filter(([d]) => d >= 20));
    expect(errorSpread(short, days, weekdayAverage)).toBeCloseTo(3.2691742076555053, 9);
  });
});

describe('smaller findings', () => {
  test('wastage divides by the value sold at list price, not by takings at the rescue price (finding 8)', () => {
    const e = new Engine({ seed: 42 });
    e.applyCase('C15');
    e.runUntil(WARM_END + 2.9 * DAY);
    const p = e.parts(metric('wastage'), 'region', 'run')!;
    expect(p.num).toBeGreaterThan(0);
    expect(p.den).toBeGreaterThan(e.value(metric('revenue'), 'region', 'run')!);
  });
  test('a hub\'s coverage never passes 100% while a neighbour is closed (finding 11)', () => {
    const e = new Engine({ seed: 42 });
    e.runUntil(WARM_END + 13 * HOUR);
    e.applyCase('C13');
    e.runUntil(e.now() + 3 * HOUR);
    for (const h of e.sim.hubs) { const v = e.value(metric('coverage'), `hub:${h.id}`, 'run'); if (v !== null) expect(v).toBeLessThanOrEqual(1); }
  });
  test('a hub opened while every hub is closed starts closed (finding 9)', () => {
    const e = new Engine({ seed: 42 });
    e.setLever('hubClosed', 1);
    const r = e.sim.openHub('BH-05 Risali', 21.16, 81.338);
    expect(r.ok && r.hub.status).toBe('closed');
  });
  test('lists that the run adds to do not grow without bound (finding 12)', () => {
    const e = new Engine({ seed: 42 });
    e.runUntil(WARM_END + 6 * DAY);
    expect(e.sim.listings.length).toBeLessThan(900);
    expect(e.sim.movers.length).toBeLessThan(300);
  });
});

describe('"follow one order" stays with one order to the door (found by eye in the guided demo, step 3)', () => {
  test('newer paid orders do not take the card over before the first one is delivered', () => {
    const e = new Engine({ seed: 42 });
    e.runUntil(WARM_END + 3 * HOUR);                              // 08:00 on the first full day: an order paid most minutes
    let f = followStory(e, null);
    const first = f.story!.id;
    const done = () => ['delivered', 'delivery_failed', 'cancelled'].includes(f.story!.status);
    const t0 = e.now();
    for (let t = t0 + 60; t <= t0 + 3 * HOUR && !done(); t += 60) {
      e.runUntil(t);
      f = followStory(e, f.follow);
      expect(f.story!.id).toBe(first);
    }
    expect(done()).toBe(true);
  });
});

describe('the cold-room label shows the ageing the engine uses (found by eye in the guided demo, step 6)', () => {
  test('the hub picture carries the ageing factor while the cold room is down', () => {
    const e = new Engine({ seed: 42 });
    e.runUntil(WARM_END + 2 * HOUR);
    const hub = e.hubByCode('BH-04')!;
    e.applyCase('C10', 1, 12, hub.id);
    e.runUntil(e.now() + 600);
    const snap = hubSnap(e, hub.id)!;
    expect(snap.cold).toBe(true);
    expect(snap.coldAging).toBe(hub.p.coldAging);
    expect(snap.coldAging).toBe(8);                                 // params.ts default (MODEL.md, decision 5)
  });
});
