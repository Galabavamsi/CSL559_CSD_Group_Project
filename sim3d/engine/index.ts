// The engine's public face. The worker in the app, the headless runner and the tests all use exactly this.
import { CASE_BY_ID, CASES, type CaseDef } from './levers/cases';
import { METRICS, METRIC_BY_ID, makeCtx, type MetricDef } from './metrics/registry';
import { PARAM_DEFS, type ParamKey, type Params } from './params';
import type { Hub } from './model/types';
import { Sim, type LeverLogEntry } from './sim/sim';
import { DAY, HOUR } from './sim/time';

export { CASES, CASE_BY_ID, METRICS, METRIC_BY_ID, PARAM_DEFS, DAY, HOUR };
export type { CaseDef, MetricDef, ParamKey, Params, Hub, LeverLogEntry };

/** The visible run begins at 05:00 on day 1 (Tuesday 1 December 2026), after one hidden warm-up day that fills the
 *  shelves and gives the forecast a first day of the run's own sales. */
export const WARM_END = DAY + 5 * HOUR;
export const SERIES_STEP = 300;       // one point every 5 simulated minutes
export const SERIES_LEN = 2016;       // 7 days of them: a ring, so memory never grows

export type LevelKey = string;        // 'region' | 'city:<slug>' | 'hub:<id>'
interface ActiveCase { id: string; until: number; token: number }
/** One setting (for every hub, or for one) that running cases hold. `base` is what it goes back to when the last
 *  case lets go (undefined = the hub had no setting of its own); `stack` is who holds it, the newest last. */
interface Slot { key: ParamKey; hubId: number | null; base: number | undefined; stack: { id: string; value: number }[] }

export class Engine {
  readonly sim: Sim;
  readonly seed: number;
  private series = new Map<string, Float32Array>();
  private seriesN = 0;
  private minute = 0;
  active = new Map<string, ActiveCase>();
  private slots = new Map<string, Slot>();
  private token = 0;

  constructor(opts: { seed: number; params?: Partial<Params>; warm?: boolean }) {
    this.seed = opts.seed;
    this.sim = new Sim({ seed: opts.seed, params: opts.params });
    this.sim.onSample = () => { if (++this.minute % (SERIES_STEP / 60) === 0) this.recordSeries(); };
    if (opts.warm !== false) {
      this.sim.runUntil(WARM_END);
      this.resetMetrics();
    }
  }
  /** Start the report window here: tallies, samples-in-window and series all count from now. */
  resetMetrics(): void {
    for (const h of this.sim.hubs) h.c.resetWindow();
    this.sim.metricsFrom = this.sim.t;
    this.sim.misses.clear(); this.sim.requests.clear(); this.sim.suggestions = [];
    this.series.clear(); this.seriesN = 0;
  }
  now(): number { return this.sim.t; }
  runUntil(t: number): void { this.sim.runUntil(t); }

  // ------------------------------------------------------------------ levels
  levels(): LevelKey[] { return ['region', ...this.sim.cities.map((c) => `city:${c.slug}`), ...this.sim.hubs.map((h) => `hub:${h.id}`)]; }
  hubsOf(level: LevelKey): Hub[] {
    if (level === 'region') return this.sim.hubs;
    if (level.startsWith('city:')) return this.sim.hubs.filter((h) => h.city === level.slice(5));
    const h = this.sim.hubById.get(Number(level.slice(4)));
    return h ? [h] : [];
  }
  levelName(level: LevelKey): string {
    if (level === 'region') return 'Region';
    if (level.startsWith('city:')) return this.sim.cities.find((c) => c.slug === level.slice(5))?.name ?? level;
    return this.sim.hubById.get(Number(level.slice(4)))?.code ?? level;
  }

  // ------------------------------------------------------------------ metrics
  /** One metric's value. window 'natural' uses the metric's own window (the last hour for flow KPIs, the run for
   *  stock KPIs, now for state); 'run' forces the whole run. null means "No data". */
  value(m: MetricDef, level: LevelKey, window: 'natural' | 'run' = 'natural'): number | null {
    const ws = window === 'run' || m.window === 'run' ? Infinity : m.window === 'hour' ? HOUR : 0;
    const v = m.compute(makeCtx(this.sim, this.hubsOf(level), ws));
    return v === null || !Number.isFinite(v) ? null : v;
  }
  /** The figure a report quotes for a window: a state metric (stock-out rate, bags waiting) is the mean of its
   *  5-minute readings over the window; every other metric is its value over the whole window. */
  reportValue(m: MetricDef, level: LevelKey): number | null {
    if (m.window !== 'now') return this.value(m, level, 'run');
    const s = this.seriesOf(METRICS.indexOf(m), level, SERIES_LEN);
    let sum = 0, n = 0;
    for (const v of s) if (!Number.isNaN(v)) { sum += v; n++; }
    return n ? sum / n : this.value(m, level);
  }
  values(level: LevelKey, window: 'natural' | 'run' = 'natural'): (number | null)[] { return METRICS.map((m) => this.value(m, level, window)); }
  parts(m: MetricDef, level: LevelKey, window: 'natural' | 'run' = 'natural') {
    const ws = window === 'run' || m.window === 'run' ? Infinity : m.window === 'hour' ? HOUR : 0;
    return m.parts ? m.parts(makeCtx(this.sim, this.hubsOf(level), ws)) : null;
  }
  private recordSeries(): void {
    const i = this.seriesN % SERIES_LEN;
    for (const level of this.levels()) {
      METRICS.forEach((m, k) => {
        const key = `${level}|${k}`;
        let ring = this.series.get(key);
        if (!ring) this.series.set(key, (ring = new Float32Array(SERIES_LEN).fill(NaN)));
        const v = this.value(m, level);
        ring[i] = v === null ? NaN : v;
      });
    }
    this.seriesN++;
  }
  /** The last `n` points of a metric's series, oldest first (NaN = no data). */
  seriesOf(metricIndex: number, level: LevelKey, n = 288): Float32Array {
    const ring = this.series.get(`${level}|${metricIndex}`);
    const have = Math.min(n, this.seriesN, SERIES_LEN);
    const out = new Float32Array(have);
    if (!ring) return out.fill(NaN);
    for (let j = 0; j < have; j++) out[j] = ring[(this.seriesN - have + j) % SERIES_LEN];
    return out;
  }
  seriesCount(): number { return this.seriesN; }

  // ------------------------------------------------------------------ levers and cases
  /** Move a slider. If a running case holds this setting, the slider's value is also what the case gives back. */
  setLever(key: ParamKey, value: number, hubId: number | null = null): void {
    const slot = this.slots.get(`${key}|${hubId ?? 'all'}`);
    this.sim.setParam(key, value, hubId, 'lever');
    if (slot) slot.base = hubId === null ? this.sim.p[key] : this.sim.hubById.get(hubId)?.p[key];
  }
  hubByCode(code: string): Hub | undefined { return this.sim.hubs.find((h) => h.code === code); }

  /** Apply a case: its levers are set (scaled by `intensity`, 1 = the case as specified), and removed again after
   *  `hours`. `hubId` moves a single-hub case to another hub. Applying a case twice restarts it.
   *  Two cases may hold the same setting: the newer one's value shows while both run; when one ends the other's
   *  value shows; when the last ends the setting goes back to what it was before any case touched it. */
  applyCase(id: string, intensity = 1, hours?: number, hubId?: number): void {
    const def = CASE_BY_ID.get(id);
    if (!def) return;
    if (def.parts) { for (const part of def.parts) this.applyCase(part, intensity, hours ?? def.hours, hubId); return; }
    this.clearCase(id, true);
    const k = Math.min(3, Math.max(0, Number.isFinite(intensity) ? intensity : 1));
    for (const lv of def.levers) {
      const hub = lv.hub ? (hubId !== undefined ? this.sim.hubById.get(hubId) : this.hubByCode(lv.hub)) : null;
      if (lv.hub && !hub) continue;
      const slotKey = `${lv.key}|${hub ? hub.id : 'all'}`;
      let slot = this.slots.get(slotKey);
      if (!slot) {
        const base = hub ? (Object.prototype.hasOwnProperty.call(hub.p, lv.key) ? hub.p[lv.key] : undefined) : this.sim.p[lv.key];
        this.slots.set(slotKey, (slot = { key: lv.key, hubId: hub ? hub.id : null, base, stack: [] }));
      }
      const from = slot.base ?? this.sim.p[lv.key];               // intensity scales from the setting without any case
      const isSwitch = PARAM_DEFS[lv.key].max === 1 && PARAM_DEFS[lv.key].step === 1;
      const value = isSwitch ? (k > 0 ? lv.value : from) : from + (lv.value - from) * k;
      slot.stack.push({ id, value });
      if (hub) this.sim.heldOverrides.add(slotKey);
      this.sim.setParam(lv.key, value, slot.hubId, `case ${id}`);
    }
    const token = ++this.token;
    const h = Math.max(1 / 3600, hours ?? def.hours);
    const until = this.sim.t + h * HOUR;
    this.active.set(id, { id, until, token });
    this.sim.at(until, () => { if (this.active.get(id)?.token === token) this.clearCase(id); });
    this.sim.emit('lever', null, `Case ${id} on: ${def.name} (${def.lever})`);
  }
  clearCase(id: string, quiet = false): void {
    const def = CASE_BY_ID.get(id);
    if (def?.parts) { for (const part of def.parts) this.clearCase(part, quiet); return; }
    if (!this.active.delete(id)) return;
    for (const [slotKey, slot] of [...this.slots]) {
      const i = slot.stack.findIndex((x) => x.id === id);
      if (i < 0) continue;
      const wasTop = i === slot.stack.length - 1;
      slot.stack.splice(i, 1);
      if (slot.stack.length) {
        if (wasTop) this.sim.setParam(slot.key, slot.stack[slot.stack.length - 1].value, slot.hubId, `case ${id} off`);
        continue;
      }
      this.slots.delete(slotKey);
      this.sim.heldOverrides.delete(slotKey);
      if (slot.base === undefined) this.sim.clearParam(slot.key, slot.hubId!);
      else this.sim.setParam(slot.key, slot.base, slot.hubId, `case ${id} off`);
    }
    if (!quiet) this.sim.emit('lever', null, `Case ${id} off: ${def?.name ?? ''}`);
  }
  clearAll(): void { for (const id of [...this.active.keys()]) this.clearCase(id); }
  leverLog(): LeverLogEntry[] { return this.sim.leverLog; }
}

export function createEngine(opts: { seed: number; params?: Partial<Params>; warm?: boolean }): Engine { return new Engine(opts); }
