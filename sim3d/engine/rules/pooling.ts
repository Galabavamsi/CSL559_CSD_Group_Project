// Delivery pooling: when a trip is due, which orders share it, and the order of the stops.
// Source: app/modules/delivery/service.py:54-100; tests mirrored from tests/test_delivery.py:117-260.
import { pyRound } from '../core/pymath';
import { bearing, distanceKm, type LatLng } from '../geo/distance';

export interface PoolRule { poolMinOrders: number; poolMaxWaitMin: number; tripMaxOrders: number; roadFactor: number }

/** Should a trip leave now? Yes when enough orders wait, or the oldest has waited long enough (service.py:54-59).
 *  `queue` is ordered longest wait first. */
export function due(queue: readonly { packedAt: number }[], now: number, rule: PoolRule): boolean {
  if (!queue.length) return false;
  return queue.length >= rule.poolMinOrders || now - queue[0].packedAt >= rule.poolMaxWaitMin * 60;
}

/** Which waiting orders travel together when more wait than one trip takes: the longest-waiting one, and those
 *  nearest to it in compass direction from the hub. Of two equally near, the longer wait goes (service.py:71-85). */
export function oneLoad<T extends LatLng>(hub: LatLng, queue: readonly T[], size: number): T[] {
  if (queue.length <= size) return [...queue];
  const turn = bearing(hub, queue[0]);
  const apart = (o: T) => {
    const degrees = Math.abs(bearing(hub, o) - turn) % 360;
    return Math.min(degrees, 360 - degrees);
  };
  const others = queue.slice(1).map((o, place) => ({ o, place, d: apart(o) }))
    .sort((a, b) => a.d - b.d || a.place - b.place);
  return [queue[0], ...others.slice(0, size - 1).map((x) => x.o)];
}

/** The order of the stops with the least travel from the hub and back, found by trying every one, and that round
 *  in road km. The first of two equal rounds is kept (service.py:88-100). Permutations run in Python's
 *  itertools order, so ties break the same way. */
export function route<T extends LatLng>(hub: LatLng, load: readonly T[], roadFactor: number): { stops: T[]; km: number } {
  const n = load.length;
  if (n === 0) return { stops: [], km: 0 };
  const pts: LatLng[] = [hub, ...load];
  const d: number[][] = pts.map((a) => pts.map((b) => distanceKm(a.lat, a.lng, b.lat, b.lng)));
  let best: number[] = [], bestKm = Infinity;
  const perm: number[] = [];
  const used = new Array<boolean>(n).fill(false);
  const walk = (soFar: number) => {
    if (perm.length === n) {
      const total = soFar + d[perm[n - 1] + 1][0];
      if (total < bestKm - 1e-9) { bestKm = total; best = [...perm]; }
      return;
    }
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      used[i] = true;
      const from = perm.length ? perm[perm.length - 1] + 1 : 0;
      perm.push(i);
      walk(soFar + d[from][i + 1]);
      perm.pop();
      used[i] = false;
    }
  };
  walk(0);
  return { stops: best.map((i) => load[i]), km: pyRound(bestKm * roadFactor, 2) };
}
