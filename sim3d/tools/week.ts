// Baseline stock-outs day by day over a week, for one value of an assumption. npx tsx tools/week.ts requestMargin 0.2
import { Engine, DAY, METRICS } from '../engine/index';
const key = process.argv[2], v = Number(process.argv[3]);
const e = new Engine({ seed: 42, params: key ? ({ [key]: v } as any) : {} });
const k = METRICS.findIndex((x) => x.id === 'stockOutRate');
const out: string[] = [];
for (let d = 1; d <= 7; d++) {
  e.runUntil(d * DAY + DAY);
  const s = e.seriesOf(k, 'region', 288); let a = 0, n = 0;
  s.forEach((x, i) => { const hod = (i * 5) / 60; if (hod >= 10 && hod < 22) { a += x; n++; } });
  out.push(((a / n) * 100).toFixed(1) + '%');
}
const g = (id: string) => e.reportValue(METRICS.find((x) => x.id === id)!, 'region');
console.log(`${key}=${v}: stock-out 10-22h by day ${out.join(' ')} | lost lines ${g('linesUnavailable')} | spoilage ${((g('spoilage') ?? 0) * 100).toFixed(2)}% | rescue share ${((g('rescueShare') ?? 0) * 100).toFixed(1)}%`);
