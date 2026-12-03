// A week with households as agents next to the statistical model, day by day.
//   npx tsx tools/households.ts [seed] [days] [key=value ...]     e.g. npx tsx tools/households.ts 42 7 churnMult=3
import { Engine, WARM_END, DAY, METRIC_BY_ID } from '../engine/index';
import { checkInvariants } from '../engine/invariants';

const seed = Number(process.argv[2] ?? 42), days = Number(process.argv[3] ?? 7);
const extra = Object.fromEntries(process.argv.slice(4).map((kv) => { const [k, v] = kv.split('='); return [k, Number(v)]; }));
const ids = ['ordersPerHubDay', 'stockOutRate', 'onTime', 'hhActive', 'peopleServed', 'hhSatisfaction', 'hhLoyalty', 'hhChurned', 'hhAdopted', 'hhLostToShop', 'subShareOrders', 'orderGapDays', 'costPerKg'];
const runs = { statistical: new Engine({ seed }), households: new Engine({ seed, params: { householdMode: 1, ...extra } }) };
const t = Date.now();
for (let d = 1; d <= days; d++) {
  for (const [name, e] of Object.entries(runs)) {
    e.runUntil(WARM_END + d * DAY - 5 * 3600);
    const vals = ids.map((id) => { const v = e.value(METRIC_BY_ID.get(id)!, 'region', 'run'); return `${id} ${v === null ? '—' : Math.abs(v) < 10 ? v.toFixed(3) : v.toFixed(0)}`; });
    const bad = checkInvariants(e.sim);
    console.log(`day ${d} ${name.padEnd(11)} ${vals.join(' | ')}${bad.length ? '  INVARIANTS: ' + bad.slice(0, 2).join('; ') : ''}`);
  }
}
console.log(`${days} days in ${((Date.now() - t) / 1000).toFixed(1)} s`);
