// Print how a case moves chosen metrics against its baseline twin, at several seeds, to choose a case's expected
// directions honestly before writing them down.  npx tsx tools/peek.ts C28 expiredUnits,wastage 42,43,44
import { compareCase } from '../engine/compare';

const [id, ids, seeds] = process.argv.slice(2);
for (const seed of (seeds ?? '42').split(',').map(Number)) {
  const r = compareCase(id, seed);
  const rows = r.rows.filter((x) => (ids ? ids.split(',').includes(x.id) : x.base !== x.hind));
  console.log(`seed ${seed}: ` + rows.map((x) => `${x.id} ${fmt(x.base)} → ${fmt(x.hind)}`).join(' | '));
}
function fmt(v: number | null): string { return v === null ? '—' : Math.abs(v) < 10 ? v.toFixed(3) : v.toFixed(0); }
