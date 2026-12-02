import { Sim } from '../engine/sim/sim';
import { COUNTERS } from '../engine/metrics/counters';
const t0 = Date.now();
const s = new Sim({ seed: 42 });
console.log('built in', Date.now() - t0, 'ms; hubs', s.hubs.length, 'farms', s.farms.length);
for (let d = 0; d < 4; d++) {
  const t1 = Date.now();
  s.runUntil((d + 1) * 86400);
  console.log(`day ${d} ran in`, Date.now() - t1, 'ms');
  for (const h of s.hubs) {
    const c = (n: string) => h.c.v[COUNTERS.indexOf(n as any)];
    console.log(h.code, 'lookups', c('lookupsServed'), 'orders', c('orders'), 'packed', c('jobsPacked'), 'trips', c('trips'), 'deliv', c('stopsDelivered'),
      'lots', c('lotsReceived'), 'unitsRecv', c('unitsReceived'), 'sold', c('unitsSold'), 'refused', c('holdRefused'), 'unavail', c('linesUnavailable'),
      'expired', c('expiredUnits'), 'dock', h.dock.length, 'onhand', h.levels.reduce((a, l) => a + l.onHand, 0), 'busyT', c('busyTimes'));
  }
}
