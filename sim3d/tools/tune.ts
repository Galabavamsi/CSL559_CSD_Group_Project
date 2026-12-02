// Try a few values of one or two assumptions and print the baseline KPIs they give (3 days, seed 42).
import { Engine, WARM_END, DAY, METRICS } from '../engine/index';
import { formatValue } from '../engine/metrics/format';
const ids = ['stockOutRate', 'linesUnavailable', 'spoilage', 'wastage', 'rescueShare', 'chilledFill', 'ordersPerHubDay', 'orderToPackedP90', 'poolingFactor', 'onTime', 'inventoryDays', 'noHubWithRoom'];
const key = process.argv[2], values = process.argv.slice(3).map(Number);
for (const v of values) {
  const e = new Engine({ seed: 42, params: { [key]: v } as any });
  e.runUntil(WARM_END + 3 * DAY - 5 * 3600);
  console.log(`${key}=${v}: ` + ids.map((id) => { const m = METRICS.find((x) => x.id === id)!; return `${id} ${formatValue(e.reportValue(m, 'region'), m.unit)}`; }).join(' | '));
}
