// Headless reports: deterministic markdown. The same seed and the same lever log give the same bytes.
import { Engine, WARM_END } from './index';
import { METRICS, formatValue, meets, type MetricDef, type Target } from './metrics/registry';
import type { CaseResult } from './compare';
import { checkInvariants } from './invariants';
import { HOUR, DAY } from './sim/time';
import { CASE_BY_ID } from './levers/cases';

const clock = (t: number) => { const d = Math.floor(t / DAY), s = t - d * DAY; return `day ${d} ${String(Math.floor(s / HOUR)).padStart(2, '0')}:${String(Math.floor((s % HOUR) / 60)).padStart(2, '0')}`; };
const tgt = (t: Target | undefined, m: MetricDef) => (t ? `${t.op === '<=' ? '≤' : t.op === '>=' ? '≥' : '='} ${formatValue(t.value, m.unit)}` : '—');
const verdict = (v: number | null, m: MetricDef) => { const b = meets(v, m.build), h = meets(v, m.hld); const one = (x: boolean | null) => (x === null ? '—' : x ? 'met' : 'MISSED'); return `${one(b)} / ${one(h)}`; };

/** Mean of a state metric's series between two hours of the day (over the whole window). */
function meanBetween(e: Engine, id: string, level: string, h0: number, h1: number): number | null {
  const k = METRICS.findIndex((m) => m.id === id);
  const s = e.seriesOf(k, level, 2016);
  const tEnd = e.now();
  let sum = 0, n = 0;
  s.forEach((v, i) => {
    const t = tEnd - (s.length - 1 - i) * 300, hod = (t % DAY) / HOUR;
    if (!Number.isNaN(v) && hod >= h0 && hod < h1) { sum += v; n++; }
  });
  return n ? sum / n : null;
}

export function baselineReport(e: Engine, title: string): string {
  const out: string[] = [];
  const days = (e.now() - WARM_END) / DAY;
  out.push(`# ${title}`, '');
  out.push(`- Seed ${e.seed}. Window: ${clock(WARM_END)} to ${clock(e.now())} (${days.toFixed(2)} days). Day 0 is the hidden warm-up day; day 1 is Tuesday 1 December 2026.`);
  out.push(`- Hubs ${e.sim.hubs.length}, farms ${e.sim.farms.length}, items ${e.sim.skus.length}.`);
  const log = e.leverLog();
  out.push(`- Lever log: ${log.length ? '' : 'empty (baseline).'}`);
  for (const l of log) out.push(`  - ${clock(l.t)}: ${l.key} = ${l.value}${l.hubId ? ` at hub ${l.hubId}` : ''} (${l.note})`);
  out.push('', 'Figures are over the whole window. A state figure (stock-out rate, bags waiting, units on hand) is the mean of its 5-minute readings.');
  out.push('', '## The KPI board (region, whole window)', '', '| # | KPI | Value | Build target | HLD target | Build / HLD |', '| --- | --- | --- | --- | --- | --- |');
  for (const m of METRICS.filter((x) => x.board).sort((x, y) => x.board! - y.board!)) {
    const v = e.reportValue(m, 'region');
    out.push(`| ${m.board} | ${m.name} | ${formatValue(v, m.unit)} | ${tgt(m.build, m)} | ${tgt(m.hld, m)} | ${verdict(v, m)} |`);
  }
  out.push('', '## The HLD\'s targets (region, whole window)', '', '| Metric | Value | HLD target | Verdict |', '| --- | --- | --- | --- |');
  for (const m of METRICS.filter((x) => x.hld && !x.board)) {
    const v = e.reportValue(m, 'region');
    const ok = meets(v, m.hld);
    out.push(`| ${m.name} | ${formatValue(v, m.unit)} | ${tgt(m.hld, m)} | ${ok === null ? '—' : ok ? 'met' : 'MISSED'} |`);
  }
  out.push('', '## Baseline sanity (SIM_SPEC 10.2)', '');
  const so = meanBetween(e, 'stockOutRate', 'region', 10, 22), pf = meanBetween(e, 'poolingFactor', 'region', 18, 21), ptr = meanBetween(e, 'packedToRiderP90', 'region', 12, 16);
  out.push(`- Stock-out rate after 10:00 (mean of 5-minute readings, 10:00–22:00): ${formatValue(so, '%')} (target ≤ 2%).`);
  out.push(`- Pooling factor at peak (18:00–21:00): ${formatValue(pf, 'n')} (target ≥ 3).`);
  out.push(`- Packed to rider p90 off-peak (12:00–16:00): ${formatValue(ptr, 's')}. Expected to miss 300 s: a lone bag waits up to 10 minutes for company.`);
  out.push('', '## Per hub (whole window)', '', `| KPI | ${e.sim.hubs.map((h) => h.code).join(' | ')} |`, `| --- | ${e.sim.hubs.map(() => '---').join(' | ')} |`);
  for (const id of ['ordersPerHubDay', 'orderToPackedP90', 'fillRate', 'packedToRiderP90', 'poolingFactor', 'kmPerOrder', 'orderToDoorP50', 'onTime', 'wastage', 'spoilage', 'qcRejection', 'linesUnavailable', 'misses']) {
    const m = METRICS.find((x) => x.id === id)!;
    out.push(`| ${m.name} | ${e.sim.hubs.map((h) => formatValue(e.reportValue(m, `hub:${h.id}`), m.unit)).join(' | ')} |`);
  }
  out.push('', '## Every metric (region, whole window)', '', '| Code | Metric | Value | Formula |', '| --- | --- | --- | --- |');
  for (const m of METRICS) out.push(`| ${m.code} | ${m.name} | ${formatValue(e.reportValue(m, 'region'), m.unit)} | ${m.formula} |`);
  const bad = checkInvariants(e.sim);
  out.push('', '## Invariants at the end of the run', '', bad.length ? bad.map((b) => `- BROKEN: ${b}`).join('\n') : '- All hold: stock never negative, reserved ≤ on hand, bins within capacity, every unit in one place, ledger equals stock.');
  return out.join('\n') + '\n';
}

export function caseReport(r: CaseResult): string {
  const def = CASE_BY_ID.get(r.caseId)!;
  const out: string[] = [];
  out.push(`# Case ${def.id}: ${def.name}`, '');
  out.push(`- Lever: ${def.lever}. ${def.what}`);
  out.push(`- Seed ${r.seed}. Starts at ${String(r.startHour).padStart(2, '0')}:00 on day 1 and lasts ${r.hours >= 1 ? r.hours + ' h' : Math.round(r.hours * 3600) + ' s'}. Baseline and hindered runs share the seed.`);
  if (def.needs) out.push(`- Needs ${def.needs}.`);
  out.push('', '## Expected directions (SIM_SPEC 10.3)', '', '| Metric | Baseline | Hindered | Expected | Result |', '| --- | --- | --- | --- | --- |');
  for (const row of r.rows.filter((x) => x.expected)) {
    out.push(`| ${row.name} | ${formatValue(row.base, row.unit as any)} | ${formatValue(row.hind, row.unit as any)} | ${row.expected} | ${row.ok ? 'as expected' : 'NOT as expected'} |`);
  }
  out.push('', '## What moved most', '', '| Metric | Baseline | Hindered | Change |', '| --- | --- | --- | --- |');
  const moved = r.rows.filter((x) => x.base !== null && x.hind !== null && x.base !== x.hind)
    .map((x) => ({ x, rel: Math.abs(x.hind! - x.base!) / Math.max(Math.abs(x.base!), Math.abs(x.hind!), 1e-9) }))
    .sort((p, q) => q.rel - p.rel || (p.x.id < q.x.id ? -1 : 1)).slice(0, 25);
  for (const { x } of moved) {
    const ch = x.base ? ((x.hind! - x.base!) / Math.abs(x.base!)) * 100 : Infinity;
    out.push(`| ${x.name} | ${formatValue(x.base, x.unit as any)} | ${formatValue(x.hind, x.unit as any)} | ${Number.isFinite(ch) ? (ch > 0 ? '+' : '') + ch.toFixed(0) + '%' : 'new'} |`);
  }
  out.push('', `Lever log: ${r.engineB.leverLog().map((l) => `${clock(l.t)} ${l.key}=${l.value}${l.hubId ? '@hub' + l.hubId : ''}`).join('; ')}`);
  return out.join('\n') + '\n';
}
