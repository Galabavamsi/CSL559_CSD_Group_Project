// The pure rules, checked against the Python they are ported from (same inputs, same answers).
import { describe, expect, test } from 'vitest';
import { pyRound, pyMod, floorDiv } from '../../engine/core/pymath';
import { makeRng } from '../../engine/core/rng';
import { EventQueue } from '../../engine/core/queue';
import { distanceKm, etaMinutes, bearing, project } from '../../engine/geo/distance';
import { rebuildZones, servingHub, cellOf } from '../../engine/geo/zones';
import { due, oneLoad, route } from '../../engine/rules/pooling';
import { doorCode } from '../../engine/rules/doorcode';
import { inRescue, rescuePrice } from '../../engine/rules/rescue';
import { nextDropSlot, unitsFromLot, daysLeftAtDrop } from '../../engine/rules/intake';
import { movingAverage, weekdayAverage, expSmoothing, reorderLevels, wape } from '../../engine/rules/forecast';
import { suggestSites } from '../../engine/rules/planning';
import { offerFor } from '../../engine/rules/substitute';

const BH = [
  { id: 1, name: 'BH-01 Civic Centre', lat: 21.1938, lng: 81.3509, radiusKm: 3, status: 'open' as const },
  { id: 2, name: 'BH-02 Nehru Nagar', lat: 21.209, lng: 81.326, radiusKm: 3, status: 'open' as const },
  { id: 3, name: 'BH-03 Durg', lat: 21.1904, lng: 81.2849, radiusKm: 3, status: 'open' as const },
  { id: 4, name: 'BH-04 IIT Bhilai', lat: 21.24, lng: 81.317, radiusKm: 3, status: 'open' as const },
];

describe('python-compatible arithmetic', () => {
  test('round goes half to even, as Python does', () => {
    expect(pyRound(24.5)).toBe(24);
    expect(pyRound(31.5)).toBe(32);
    expect(pyRound(0.5)).toBe(0);
    expect(pyRound(1.5)).toBe(2);
    expect(pyRound(-2.5)).toBe(-2);
    expect(pyRound(2.675, 2)).toBe(2.67);
  });
  test('modulo of a negative number is positive, and floor division rounds down', () => {
    expect(pyMod(-30, 360)).toBe(330);
    expect(floorDiv(-7, 2)).toBe(-4);
    expect(floorDiv(11500, 500)).toBe(23);
  });
});

describe('seeded random numbers and the event queue', () => {
  test('the same seed and stream name give the same numbers; another stream differs', () => {
    const a = makeRng(42, 'demand'), b = makeRng(42, 'demand'), c = makeRng(42, 'farms');
    const xs = [a.next(), a.next(), a.next()], ys = [b.next(), b.next(), b.next()];
    expect(xs).toEqual(ys);
    expect(c.next()).not.toBe(xs[0]);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  });
  test('a Poisson draw has the mean asked for', () => {
    const r = makeRng(7, 'p');
    let sum = 0;
    for (let i = 0; i < 4000; i++) sum += r.poisson(3);
    expect(sum / 4000).toBeGreaterThan(2.85);
    expect(sum / 4000).toBeLessThan(3.15);
  });
  test('events come out by time, and at one instant in the order they were put in', () => {
    const q = new EventQueue<string>();
    q.push(5, 'c'); q.push(1, 'a'); q.push(5, 'd'); q.push(1, 'b'); q.push(0.5, 'first');
    const out: string[] = [];
    while (q.size) out.push(q.pop()!.item);
    expect(out).toEqual(['first', 'a', 'b', 'c', 'd']);
  });
});

describe('geography (serviceability/service.py:28-34, 74-78)', () => {
  test('hub-to-hub distances match the ones derived from the code', () => {
    expect(distanceKm(BH[0].lat, BH[0].lng, BH[1].lat, BH[1].lng)).toBeCloseTo(3.09, 2);
    expect(distanceKm(BH[0].lat, BH[0].lng, BH[2].lat, BH[2].lng)).toBeCloseTo(6.85, 2);
    expect(distanceKm(BH[1].lat, BH[1].lng, BH[3].lat, BH[3].lng)).toBeCloseTo(3.57, 2);
    expect(distanceKm(21.1938, 81.3509, 21.2514, 81.6296)).toBeCloseTo(29.59, 1);
  });
  test('the quote is 2 minutes plus 3 a kilometre, rounded up, plus 5 when the hub is busy', () => {
    expect(etaMinutes('open', 0.66)).toBe(4);
    expect(etaMinutes('busy', 0.66)).toBe(9);
    expect(etaMinutes('open', 3)).toBe(11);
  });
  test('compass bearing: north is 0 and east is 90 (tests/test_delivery.py:241-242)', () => {
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0.02, lng: 0 })).toBeCloseTo(0, 2);
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 0.02 })).toBeCloseTo(90, 2);
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: -0.02 })).toBeCloseTo(270, 2);
  });
  test('the map projection puts the reference point at the origin, east as +x and north as -z', () => {
    expect(project(21.22, 81.45)).toEqual({ x: 0, z: 0 });
    expect(project(21.22, 81.55).x).toBeCloseTo(0.1 * Math.cos((21.22 * Math.PI) / 180) * 111.32, 6);
    expect(project(21.32, 81.45).z).toBeCloseTo(-0.1 * 110.57, 6);
  });
});

describe('delivery zones (serviceability/service.py:81-104, tests/test_open_hub.py)', () => {
  const zones = rebuildZones(BH);
  const count = (id: number) => [...zones.values()].filter((z) => z.hubId === id).length;
  test('the four Bhilai hubs own the cell counts the Python h3 gives', () => {
    expect([count(1), count(2), count(3), count(4)]).toEqual([209, 159, 247, 220]);
  });
  test('a lone 3 km hub has about 257 cells', () => {
    const lone = rebuildZones([BH[2]]);
    expect(lone.size).toBeGreaterThan(245);
    expect(lone.size).toBeLessThan(270);
  });
  test('Supela, IIT Bhilai and Durg Station Road are served; Risali and Kumhari are not', () => {
    const hubs = new Map(BH.map((h) => [h.id, h]));
    expect(servingHub(zones, hubs, cellOf(21.207, 81.344))?.id).toBe(1);
    expect(servingHub(zones, hubs, cellOf(21.2444, 81.3176))?.id).toBe(4);
    expect(servingHub(zones, hubs, cellOf(21.1904, 81.2849))?.id).toBe(3);
    expect(servingHub(zones, hubs, cellOf(21.165, 81.34))).toBeNull();
    expect(servingHub(zones, hubs, cellOf(21.266, 81.519))).toBeNull();
  });
  test('a busy hub serves only cells within 0.7 of its radius, and a closed hub none', () => {
    const far = cellOf(21.1938 + 2.5 / 110.57, 81.3509);       // 2.5 km north of BH-01: inside 3 km, outside 2.1
    const near = cellOf(21.1938 + 1.0 / 110.57, 81.3509);
    const busy = new Map(BH.map((h) => [h.id, h.id === 1 ? { ...h, status: 'busy' as const } : h]));
    const closed = new Map(BH.map((h) => [h.id, h.id === 1 ? { ...h, status: 'closed' as const } : h]));
    const open = new Map(BH.map((h) => [h.id, h]));
    expect(servingHub(zones, open, far)?.id).toBe(1);
    expect(servingHub(zones, busy, far)).toBeNull();
    expect(servingHub(zones, busy, near)?.id).toBe(1);
    expect(servingHub(zones, closed, near)).toBeNull();
  });
});

describe('pooling and routing (delivery/service.py:54-100, tests/test_delivery.py:117-260)', () => {
  const at = (lat: number, lng: number, id = 0) => ({ lat, lng, id });
  const hub = at(0, 0);
  const rule = { poolMinOrders: 4, poolMaxWaitMin: 10, tripMaxOrders: 6, roadFactor: 1.7 };
  test('one order waits for company until it has waited ten minutes', () => {
    expect(due([{ packedAt: 0 }], 599, rule)).toBe(false);
    expect(due([{ packedAt: 0 }], 600, rule)).toBe(true);
    expect(due([], 9999, rule)).toBe(false);
  });
  test('the fourth order makes a trip due at once', () => {
    const q = [0, 1, 2].map((t) => ({ packedAt: t }));
    expect(due(q, 5, rule)).toBe(false);
    expect(due([...q, { packedAt: 3 }], 5, rule)).toBe(true);
  });
  test('the stops are made in the shortest round', () => {
    const eastNear = at(0, 0.01, 1), eastFar = at(0, 0.03, 2), north = at(0.02, 0, 3);
    const { stops, km } = route(hub, [eastFar, north, eastNear], 1.7);
    expect([[1, 2, 3], [3, 2, 1]]).toContainEqual(stops.map((s) => s.id));
    let straight = 0;
    const path = [hub, ...stops, hub];
    for (let i = 0; i + 1 < path.length; i++) straight += distanceKm(path[i].lat, path[i].lng, path[i + 1].lat, path[i + 1].lng);
    expect(km).toBe(pyRound(straight * 1.7, 2));
    expect(straight).toBeGreaterThan(9.4);
    expect(straight).toBeLessThan(9.7);
  });
  test('a round is the same every time it is worked out', () => {
    const load = [1, 2, 3].map((n) => at(0.01, 0.01, n));
    expect(route(hub, load, 1.7).stops.map((s) => s.id)).toEqual([1, 2, 3]);
  });
  test('when more wait than a trip takes, neighbours by direction go together', () => {
    const north = [at(0.02, -0.002, 1), at(0.02, 0, 2), at(0.02, 0.002, 3)];
    const south = [at(-0.02, -0.002, 4), at(-0.02, 0, 5), at(-0.02, 0.002, 6)];
    const a = oneLoad(hub, [south[1], north[0], south[0], north[1], south[2], north[2]], 3);
    const b = oneLoad(hub, [north[2], south[0], north[0], south[1], south[2], north[1]], 3);
    expect(a.map((o) => o.id).sort()).toEqual([4, 5, 6]);
    expect(b.map((o) => o.id).sort()).toEqual([1, 2, 3]);
    expect(a[0].id).toBe(5);                                   // the longest wait leads the load
  });
  test('a queue no longer than a trip goes whole', () => {
    const q = [at(0.01, 0, 1), at(-0.01, 0, 2)];
    expect(oneLoad(hub, q, 6)).toEqual(q);
  });
});

describe('door code (orders/service.py:61-66)', () => {
  test('matches Python hmac-sha256 with the same key, as four digits', () => {
    expect(doorCode('O-1')).toBe('9362');
    expect(doorCode('O-42')).toBe('6001');
    expect(doorCode('BH01-000123')).toBe('1825');
  });
});

describe('rescue price (catalogue/service.py:24-31)', () => {
  test('30% off in whole rupees, never under one, rounded as Python rounds', () => {
    expect([28, 35, 45, 24, 90, 12, 1].map((p) => rescuePrice(p, 0.3))).toEqual([20, 24, 31, 17, 63, 8, 1]);
  });
  test('a batch is in rescue in its last day', () => {
    expect(inRescue(10, 9, 1)).toBe(true);
    expect(inRescue(10, 10, 1)).toBe(true);
    expect(inRescue(10, 8, 1)).toBe(false);
  });
});

describe('farm intake (farms/service.py:143-149, 186-187, 257-275)', () => {
  const H = 3600, D = 86400;
  test('the next drop slot is the next 06:00-09:00 that has not started', () => {
    expect(nextDropSlot(5 * H, 0, 6, 3)).toEqual({ from: 6 * H, until: 9 * H });           // before 06:00: today
    expect(nextDropSlot(7 * H, 0, 6, 3)).toEqual({ from: D + 6 * H, until: D + 9 * H });   // started: tomorrow
    expect(nextDropSlot(21 * H, 0, 6, 3)).toEqual({ from: D + 6 * H, until: D + 9 * H });
    expect(nextDropSlot(21 * H, 3, 6, 3)).toEqual({ from: 3 * D + 6 * H, until: 3 * D + 9 * H }); // not before harvest
  });
  test('kilograms become whole packs, and the rest is trim', () => {
    expect(unitsFromLot(12000, 500, 500)).toEqual({ acceptedG: 11500, units: 23, trimG: 0 });      // test_demo_supply.py:79
    expect(unitsFromLot(20400, 300, 1000)).toEqual({ acceptedG: 20100, units: 20, trimG: 100 });   // handbook 6-metrics:124
    expect(unitsFromLot(15000, 300, 1000)).toEqual({ acceptedG: 14700, units: 14, trimG: 700 });
  });
  test('a lot with under half its shelf life left at the drop is too old', () => {
    expect(daysLeftAtDrop(2, 1, 0)).toBe(1);        // spinach, a day old: 1 of 2 days left, exactly half: allowed
    expect(daysLeftAtDrop(2, 2, 0)).toBe(0);
    expect(daysLeftAtDrop(5, 1, -2)).toBe(2);       // tomato harvested 3 days before the drop: 2 of 5 left
  });
});

describe('forecast (forecasting/service.py:73-74, 103-129)', () => {
  const hist = new Map<number, number>();
  for (let d = 0; d < 28; d++) hist.set(d, d % 7 === 5 || d % 7 === 6 ? 20 : 10);          // weekends sell double
  test('weekday average forecasts a Saturday from Saturdays', () => {
    expect(weekdayAverage(hist, 33)).toBe(20);      // day 33 has the weekday of days 26, 19, 12, 5
    expect(weekdayAverage(hist, 28)).toBe(10);
  });
  test('moving average is the mean of the last seven days', () => {
    expect(movingAverage(hist, 28, 7)).toBeCloseTo((10 * 5 + 20 * 2) / 7, 9);
  });
  test('smoothing weighs yesterday most', () => {
    const h = new Map([[0, 0], [1, 0], [2, 100]]);
    expect(expSmoothing(h, 3, 0.3)).toBeCloseTo(100 / (1 + 0.7 + 0.49), 9);
  });
  test('days before the first sale are unknown, not zero; no history forecasts zero', () => {
    expect(movingAverage(new Map([[27, 14]]), 28, 7)).toBe(14);
    expect(weekdayAverage(new Map(), 28)).toBe(0);
  });
  test('reorder point and target stock', () => {
    expect(reorderLevels(21, 3, 1, 1.65, 3)).toEqual({ rop: 26, target: 26 + 63 });
  });
  test('WAPE is the summed absolute error over the summed actual, or no data', () => {
    expect(wape(30, 100)).toBe(0.3);
    expect(wape(5, 0)).toBeNull();
  });
});

describe('network planning (network_planning/service.py:63-103)', () => {
  test('the first site sits where the most unmet demand is, and demand is not counted twice', () => {
    const unmet = new Map<string, number>();
    const risali = cellOf(21.16, 81.338), kumhari = cellOf(21.266, 81.519);
    unmet.set(risali, 40); unmet.set(cellOf(21.162, 81.34), 10); unmet.set(kumhari, 12);
    const sites = suggestSites(unmet, new Set(), 3, 3.0);
    expect(sites.length).toBe(2);
    expect(sites[0].demandGained).toBe(50);
    expect(sites[1].demandGained).toBe(12);
    expect(distanceKm(sites[0].lat, sites[0].lng, 21.16, 81.338)).toBeLessThan(0.5);
  });
  test('cells already inside a zone cannot be sites', () => {
    const c = cellOf(21.16, 81.338);
    expect(suggestSites(new Map([[c, 9]]), new Set([c]), 3, 3.0)).toEqual([]);
  });
});

describe('substitutes (pickpack/service.py:201-207)', () => {
  test('the offer is the nearest in price among those with enough to sell', () => {
    const cands = [{ skuId: 2, name: 'B', price: 40, atp: 5 }, { skuId: 3, name: 'C', price: 30, atp: 1 }, { skuId: 4, name: 'D', price: 20, atp: 9 }];
    expect(offerFor(2, 45, cands)?.skuId).toBe(2);
    expect(offerFor(6, 45, cands)?.skuId).toBe(4);
    expect(offerFor(10, 45, cands)).toBeNull();
  });
});

import { EDGES, upstream } from '../../engine/metrics/causal';
import { METRIC_BY_ID } from '../../engine/metrics/registry';
import { PARAM_DEFS as DEFS } from '../../engine/params';
import { CASES as ALL_CASES, STRESS } from '../../engine/levers/cases';
describe('the causal graph and the cases point at things that exist', () => {
  test('every node of the causal graph is a real setting or a real metric', () => {
    for (const ed of EDGES) for (const n of [ed.from, ed.to]) {
      if (n.startsWith('p:')) expect(Object.keys(DEFS), n).toContain(n.slice(2)); else expect(METRIC_BY_ID.has(n), n).toBe(true);
    }
  });
  test('order-to-packed has picker count upstream of it', () => {
    expect(upstream('orderToPackedP90').map((u) => u.node)).toContain('p:pickers');
  });
  test('every case names real settings and metrics, and every stress mapping names a real case', () => {
    for (const c of ALL_CASES) {
      for (const l of c.levers) expect(Object.keys(DEFS), `${c.id} ${l.key}`).toContain(l.key);
      for (const m of [...c.up, ...c.down]) expect(METRIC_BY_ID.has(m), `${c.id} ${m}`).toBe(true);
    }
    for (const [metric, id] of Object.entries(STRESS)) { expect(METRIC_BY_ID.has(metric), metric).toBe(true); expect(ALL_CASES.some((c) => c.id === id), id).toBe(true); }
  });
});
