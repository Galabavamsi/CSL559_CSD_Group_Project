import { formatValue, meets, type Unit } from '../engine/metrics/format';
import type { MetricInfo } from '../engine/snapshot';
export { formatValue, meets };

const DAY0 = Date.UTC(2026, 10, 30);          // day 0 is Monday 30 November 2026 (the hidden warm-up day)
export function clock(t: number): string {
  const d = new Date(DAY0 + Math.floor(t) * 1000);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()], mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  const p = (n: number) => String(n).padStart(2, '0');
  return `${wd} ${d.getUTCDate()} ${mon} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}
export const hhmm = (t: number) => { const s = ((t % 86400) + 86400) % 86400; return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
export const fmt = (v: number | null | undefined, unit: string) => formatValue(v === undefined || v === null || Number.isNaN(v) ? null : v, unit as Unit);
export const targetText = (t: { op: string; value: number } | undefined, unit: string) => (t ? `${t.op === '<=' ? '≤' : t.op === '>=' ? '≥' : '='} ${fmt(t.value, unit)}` : '');

export type Status = 'good' | 'near' | 'bad' | 'none';
/** A tile's state against its build target, or its HLD target when it has no build target. "Near" is a miss by
 *  under 15% of the target. The state is always shown as words and a mark as well as a colour. */
export function statusOf(m: MetricInfo, v: number): Status {
  const t = m.build ?? m.hld;
  if (!t || Number.isNaN(v)) return 'none';
  if (meets(v, t as any)) return 'good';
  const gap = Math.abs(v - t.value) / Math.max(Math.abs(t.value), 1e-9);
  return gap < 0.15 ? 'near' : 'bad';
}
export const STATUS_WORD: Record<Status, string> = { good: 'On target', near: 'Near target', bad: 'Off target', none: '' };
export const STATUS_MARK: Record<Status, string> = { good: '✓', near: '!', bad: '✕', none: '' };
export const WINDOW_WORD: Record<string, string> = { hour: 'last hour', run: 'this run', now: 'now' };
