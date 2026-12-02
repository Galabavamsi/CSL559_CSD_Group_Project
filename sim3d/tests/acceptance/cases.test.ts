// The acceptance table of SIM_SPEC 10.3: each case is run against its baseline twin at seed 42, and the listed
// metrics must move the stated way during or right after the lever. Nothing in the engine scripts these effects.
import { describe, expect, test } from 'vitest';
import { compareCase } from '../../engine/compare';
import { CASES } from '../../engine/levers/cases';

describe('directional tests at seed 42 (SIM_SPEC 10.3)', () => {
  for (const c of CASES.filter((x) => !x.parts && (x.up.length || x.down.length))) {
    test(`${c.id} ${c.name}: ${[...c.up.map((m) => m + ' up'), ...c.down.map((m) => m + ' down')].join(', ')}`, () => {
      const r = compareCase(c.id, 42, c.id === 'C8' ? { baseCase: 'C7' } : {});
      const wrong = r.rows.filter((x) => x.ok === false).map((x) => `${x.id}: baseline ${x.base}, hindered ${x.hind}, expected ${x.expected}`);
      expect(wrong).toEqual([]);
    });
  }
  test('a case that is removed leaves the settings exactly as they were', () => {
    const r = compareCase('C7', 42);
    const hub = r.engineB.hubByCode('BH-01')!;
    expect(Object.keys(hub.p)).toEqual([]);                       // no override left behind once the case has ended
    expect(r.engineB.sim.p.pickers).toBe(4);
    expect(hub.pickers.filter((p) => !p.leaving).length).toBe(4);
  });
});
