// Headless runner.
//   npm run sim -- --scenario baseline --seed 42 --days 1     -> reports/baseline-42.md
//   npm run sim -- --scenario C7 --seed 42                    -> reports/C7-42.md (baseline against hindered)
//   npm run sim -- --scenario all --seed 42                   -> every case
import { mkdirSync, writeFileSync } from 'node:fs';
import { Engine, WARM_END, DAY, CASES } from '../engine/index';
import { compareCase } from '../engine/compare';
import { baselineReport, caseReport } from '../engine/report';

const arg = (name: string, dflt: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : dflt; };
const scenario = arg('scenario', 'baseline'), seed = Number(arg('seed', '42')), days = Number(arg('days', '1'));
mkdirSync(new URL('../reports/', import.meta.url), { recursive: true });
const write = (name: string, text: string) => { writeFileSync(new URL(`../reports/${name}`, import.meta.url), text); console.log('wrote reports/' + name); };

if (scenario === 'baseline') {
  const t = Date.now();
  const e = new Engine({ seed });
  e.runUntil(WARM_END + days * DAY - 5 * 3600);                   // to midnight at the end of the last day
  console.log(`${days} day(s) in ${Date.now() - t} ms`);
  write(`baseline-${seed}.md`, baselineReport(e, `Baseline, ${days} day(s), seed ${seed}`));
} else {
  const ids = scenario === 'all' ? CASES.filter((c) => !c.parts).map((c) => c.id) : [scenario];
  for (const id of ids) {
    const r = compareCase(id, seed, id === 'C8' ? { baseCase: 'C7' } : {});
    write(`${id}-${seed}.md`, caseReport(r));
    console.log(`${id}: ${r.pass ? 'as expected' : 'NOT as expected: ' + r.rows.filter((x) => x.ok === false).map((x) => x.id).join(', ')}`);
  }
}
