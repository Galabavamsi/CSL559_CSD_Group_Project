// A/B comparison: two engines with the same seed, one left alone (baseline) and one with a case applied.
// Used by the acceptance tests, the headless reports and docs/SCENARIOS.md.
import { CASE_BY_ID } from './levers/cases';
import { Engine, WARM_END } from './index';
import { METRICS } from './metrics/registry';
import { HOUR } from './sim/time';

export interface CaseRow { id: string; name: string; unit: string; base: number | null; hind: number | null; expected: 'up' | 'down' | ''; ok: boolean | null }
export interface CaseResult { caseId: string; seed: number; startHour: number; hours: number; rows: CaseRow[]; pass: boolean; engineA: Engine; engineB: Engine }

/** Hour of day 1 at which a case starts in headless runs: short cases at a peak, long ones before the morning drop. */
export const CASE_START: Record<string, number> = { C7: 17, C8: 17, C13: 18, C19: 17, C20: 17, C17: 19, C26: 19, C27: 19, C10: 7, P1: 17 };

/** Hours watched after the lever ends, where the effect takes time to show: a cold-room failure ages stock today
 *  and the write-offs follow the next morning. */
export const CASE_TAIL: Record<string, number> = { C10: 30 };

export function measure(e: Engine, level = 'region'): (number | null)[] {
  return METRICS.map((m) => e.reportValue(m, level));
}

/** Run a case against its baseline twin. Both engines run to the start, the report window is restarted, the case
 *  is applied to one, and both run to the end of the lever (plus a tail, so effects that take time can show). */
export function compareCase(caseId: string, seed = 42, opts: { hours?: number; intensity?: number; tailHours?: number; level?: string; baseCase?: string } = {}): CaseResult {
  const def = CASE_BY_ID.get(caseId)!;
  const startHour = CASE_START[caseId] ?? 5;
  const hours = opts.hours ?? def.hours;
  const tail = opts.tailHours ?? CASE_TAIL[caseId] ?? (hours < 12 ? 1 : 0);
  const a = new Engine({ seed }), b = new Engine({ seed });
  const t0 = WARM_END + (startHour - 5) * HOUR;
  a.runUntil(t0); b.runUntil(t0);
  a.resetMetrics(); b.resetMetrics();
  if (opts.baseCase) a.applyCase(opts.baseCase, 1, hours);       // e.g. C8 is judged against a hub that is short of pickers either way
  b.applyCase(caseId, opts.intensity ?? 1, hours);
  const t1 = t0 + (hours + tail) * HOUR;
  a.runUntil(t1); b.runUntil(t1);
  const level = opts.level ?? 'region';
  const va = measure(a, level), vb = measure(b, level);
  const rows: CaseRow[] = METRICS.map((m, k) => {
    const expected = def.up.includes(m.id) ? 'up' : def.down.includes(m.id) ? 'down' : '';
    const x = va[k], y = vb[k];
    let ok: boolean | null = null;
    if (expected) ok = y !== null && (expected === 'up' ? y > (x ?? 0) : y < (x ?? Infinity));
    return { id: m.id, name: m.name, unit: m.unit, base: x, hind: y, expected, ok };
  });
  return { caseId, seed, startHour, hours, rows, pass: rows.every((r) => r.ok !== false), engineA: a, engineB: b };
}
