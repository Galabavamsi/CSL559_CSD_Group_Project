// Forecast models, reorder levels and forecast error. `history` maps a day number to the units sold that day.
// Source: app/modules/forecasting/service.py:73-74 (reorder levels), :86-129 (models), :128-129 (WAPE).
import { pyRound } from '../core/pymath';

export type History = Map<number, number>;

/** `days` without the ones before the first recorded sale: those are unknown, not zero (service.py:92-97). */
function knownDays(history: History, days: number[]): number[] {
  if (!history.size) return [];
  let first = Infinity;
  for (const d of history.keys()) if (d < first) first = d;
  return days.filter((d) => d >= first);
}
function mean(history: History, days: number[]): number {
  if (!days.length) return 0;
  let s = 0;
  for (const d of days) s += history.get(d) ?? 0;
  return s / days.length;
}
const back = (target: number, n: number, step = 1) => Array.from({ length: n }, (_, i) => target - (i + 1) * step);

export function movingAverage(history: History, targetDay: number, window = 7): number {
  return mean(history, knownDays(history, back(targetDay, window)));
}
/** The same weekday in the last four weeks. The default model (app/config.py:91). */
export function weekdayAverage(history: History, targetDay: number, weeks = 4): number {
  return mean(history, knownDays(history, back(targetDay, weeks, 7)));
}
export const SMOOTHING_DAYS = 28;
export function expSmoothing(history: History, targetDay: number, alpha = 0.3): number {
  const days = knownDays(history, back(targetDay, SMOOTHING_DAYS));
  if (!days.length) return 0;
  let num = 0, den = 0;
  days.forEach((day, n) => { const w = (1 - alpha) ** n; num += w * (history.get(day) ?? 0); den += w; });
  return num / den;
}
export const MODELS = { moving_average: movingAverage, weekday_average: weekdayAverage, exp_smoothing: expSmoothing } as const;
export type ModelName = keyof typeof MODELS;

/** Reorder point = ceil(d*L + z*sigma*sqrt(L)); target = ROP + max(1, ceil(d * cover days)). */
export function reorderLevels(dailyDemand: number, dailyStd: number, leadDays: number, z: number, coverDays: number): { rop: number; target: number } {
  const rop = Math.ceil(dailyDemand * leadDays + z * dailyStd * Math.sqrt(leadDays));
  return { rop, target: rop + Math.max(1, Math.ceil(dailyDemand * coverDays)) };
}
export function wape(absError: number, actual: number): number | null {
  return actual ? pyRound(absError / actual, 4) : null;
}
export const WARM_UP_DAYS = 7;     // a model is judged only on days with a week of the item's sales before them
/** The days a model can fairly be judged on (forecasting/service.py:151-159). */
export function scoredDays(history: History, days: number[]): number[] {
  if (!history.size) return [];
  let first = Infinity;
  for (const d of history.keys()) if (d < first) first = d;
  return days.filter((d) => d - WARM_UP_DAYS >= first);
}
function pstdev(xs: number[]): number {
  if (!xs.length) return 0;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / xs.length);
}
/** Standard deviation of the model's errors on the scored days: the spread that sizes safety stock. With under a
 *  week of scored days, the spread of the daily sales on the known days stands in.
 *  Source: app/modules/forecasting/service.py:162-172. */
export function errorSpread(history: History, testDays: number[], model: (h: History, d: number) => number): number {
  const scored = scoredDays(history, testDays);
  if (scored.length >= WARM_UP_DAYS) return pstdev(scored.map((d) => (history.get(d) ?? 0) - model(history, d)));
  const known = knownDays(history, testDays);
  return known.length ? pstdev(known.map((d) => history.get(d) ?? 0)) : 0;
}
