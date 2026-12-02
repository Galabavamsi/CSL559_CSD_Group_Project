import { Engine, WARM_END, HOUR, DAY } from '../engine/index';
const e = new Engine({ seed: 42 });
const s = e.sim;
const hub = s.hubs[Number(process.argv[2] ?? 0)];
const firstOut: (number | null)[] = s.skus.map(() => null);
const start = s.skus.map((k) => hub.levels[k.id].onHand);
for (let t = WARM_END; t <= 2 * DAY; t += 300) {
  e.runUntil(t);
  s.skus.forEach((k) => { if (t > DAY + 10 * HOUR && firstOut[k.id] === null && s.atp(hub, k.id) <= 0) firstOut[k.id] = (t - DAY) / HOUR; });
}
console.log(hub.code, 'chilled cap 600');
for (const k of s.skus) {
  const l = hub.levels[k.id];
  const lots = s.listings.filter((x) => x.hubId === hub.id && x.skuId === k.id && x.dropFrom > DAY);
  console.log(k.item.padEnd(13), k.zone.padEnd(8), 'fc', l.forecast.toFixed(0).padStart(4), 'sd', l.std.toFixed(1).padStart(5), 'start', String(start[k.id]).padStart(4),
    'lots', lots.map((x) => `${(x.qtyG / 1000).toFixed(0)}kg${x.noShow ? '(NOSHOW)' : ''}${x.status === 'listed' && !x.noShow ? '(pending)' : ''}`).join(',').padEnd(28),
    'sold', String(hub.sales[k.id].get(1) ?? 0).padStart(4), 'left', String(l.onHand).padStart(4), 'outAt', firstOut[k.id]?.toFixed(1) ?? '-');
}
