// Builds data/region.json: everything about the Durg-Bhilai-Raipur region that the team repository does not hold.
// Run once (npx tsx tools/make_region.ts); the result is frozen and committed. Fixed world seed 42 (SIM_SPEC 7.2).
import { writeFileSync, readFileSync } from 'node:fs';
import { makeRng } from '../engine/core/rng';
import { cellOf, rebuildZones } from '../engine/geo/zones';
import { suggestSites } from '../engine/rules/planning';
import { distanceKm } from '../engine/geo/distance';

const seedRegion = JSON.parse(readFileSync(new URL('../data/seed_region.json', import.meta.url), 'utf8'));
const catalogue = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url), 'utf8'));
const WORLD_SEED = 42;

const cities = [
  { slug: 'durg', name: 'Durg', lat: 21.1904, lng: 81.2849, radiusKm: 5, hubRadiusKm: 3,
    note: 'ASSUMPTION radius. Centre from the code\'s hub BH-03 (app/seed.py:110). The code treats Durg as part of Bhilai.' },
  { slug: 'bhilai', name: 'Bhilai', lat: 21.1938, lng: 81.3509, radiusKm: 8, hubRadiusKm: 3, note: 'app/seed.py:32' },
  { slug: 'raipur', name: 'Raipur', lat: 21.2514, lng: 81.6296, radiusKm: 10, hubRadiusKm: 3,
    note: 'ASSUMPTION radius. Centre from tests/test_open_hub.py:19. The code refuses hubs here as outside_city.' },
];

// Demand clusters. `lookups` is address lookups on an ordinary weekday at demand x1.
// [code] rows come from scripts/generate_demand.py:38-42 and the phone app's preset places; the daily volumes
// and everything in Raipur are ASSUMPTIONS (SIM_SPEC 7.4: Raipur is about 1.5x Bhilai's demand).
const clusters = [
  { name: 'Civic Centre', city: 'bhilai', lat: 21.197, lng: 81.348, spreadKm: 1.0, lookups: 190, source: 'scripts/generate_demand.py:39' },
  { name: 'Supela', city: 'bhilai', lat: 21.207, lng: 81.344, spreadKm: 0.6, lookups: 110, source: 'presetAreas.ts:16' },
  { name: 'Nehru Nagar', city: 'bhilai', lat: 21.209, lng: 81.326, spreadKm: 0.7, lookups: 110, source: 'presetAreas.ts:17' },
  { name: 'Smriti Nagar', city: 'bhilai', lat: 21.219, lng: 81.318, spreadKm: 0.6, lookups: 80, source: 'presetAreas.ts:18' },
  { name: 'IIT Bhilai', city: 'bhilai', lat: 21.2444, lng: 81.3176, spreadKm: 0.6, lookups: 230, source: 'presetAreas.ts:15' },
  { name: 'Durg Station Road', city: 'durg', lat: 21.1904, lng: 81.2849, spreadKm: 1.0, lookups: 240, source: 'presetAreas.ts:20' },
  { name: 'Risali', city: 'bhilai', lat: 21.160, lng: 81.338, spreadKm: 0.5, lookups: 60, source: 'scripts/generate_demand.py:40 (no hub)' },
  { name: 'Kumhari', city: 'bhilai', lat: 21.266, lng: 81.519, spreadKm: 0.5, lookups: 20, source: 'scripts/generate_demand.py:41 (no hub)' },
  { name: 'Raipur Central', city: 'raipur', lat: 21.2514, lng: 81.6296, spreadKm: 1.5, lookups: 240, source: 'ASSUMPTION' },
  { name: 'Raipur North', city: 'raipur', lat: 21.283, lng: 81.640, spreadKm: 1.0, lookups: 190, source: 'ASSUMPTION' },
  { name: 'Raipur East', city: 'raipur', lat: 21.245, lng: 81.668, spreadKm: 1.0, lookups: 180, source: 'ASSUMPTION' },
  { name: 'Raipur South-west', city: 'raipur', lat: 21.222, lng: 81.600, spreadKm: 1.0, lookups: 180, source: 'ASSUMPTION' },
];

const KM_LAT = 110.57, kmLng = (lat: number) => Math.cos((lat * Math.PI) / 180) * 111.32;

// Raipur's hubs: the planner's own greedy rule (Flow H) on Raipur's demand, then frozen.
const rng = makeRng(WORLD_SEED, 'raipur-placement');
const unmet = new Map<string, number>();
for (const c of clusters.filter((c) => c.city === 'raipur')) {
  for (let i = 0; i < c.lookups * 10; i++) {
    const lat = c.lat + (rng.normal() * c.spreadKm) / KM_LAT, lng = c.lng + (rng.normal() * c.spreadKm) / kmLng(c.lat);
    const cell = cellOf(lat, lng);
    unmet.set(cell, (unmet.get(cell) ?? 0) + 1);
  }
}
const raipur = cities[2];
const sites = suggestSites(unmet, new Set(), 3, 3.0);
const label = (s: { lat: number; lng: number }) => {
  const dn = (s.lat - raipur.lat) * KM_LAT, de = (s.lng - raipur.lng) * kmLng(raipur.lat);
  if (Math.hypot(dn, de) < 1.0) return 'Central';
  const names = ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'];
  return names[Math.round((((Math.atan2(de, dn) * 180) / Math.PI + 360) % 360) / 45) % 8];
};
const bhilaiHubs = seedRegion.hubs.value.map((h: any, i: number) => ({
  id: i + 1, code: h.name.slice(0, 5), name: h.name, city: i === 2 ? 'durg' : 'bhilai', lat: h.lat, lng: h.lng, radiusKm: 3,
  source: `${seedRegion.hubs.source} (+${i})`,
}));
const raipurHubs = sites.map((s, i) => ({
  id: 5 + i, code: `RP-0${i + 1}`, name: `RP-0${i + 1} Raipur ${label(s)}`, city: 'raipur',
  lat: +s.lat.toFixed(5), lng: +s.lng.toFixed(5), radiusKm: 3,
  source: `placed by suggest_sites on Raipur demand, world seed 42; covers ${s.demandGained} of ${[...unmet.values()].reduce((a, b) => a + b, 0)} sample lookups`,
}));
const hubs = [...bhilaiHubs, ...raipurHubs];
for (const a of hubs) for (const b of hubs) if (a.id < b.id && distanceKm(a.lat, a.lng, b.lat, b.lng) < 0.5) throw new Error('hubs too close');
for (const h of raipurHubs) if (distanceKm(h.lat, h.lng, raipur.lat, raipur.lng) > raipur.radiusKm) throw new Error('hub outside Raipur');

// Farms: the code's four demo farms, and about 100 more in a ring outside the cities (HLD p.15-16), with more to
// the east and south-east of Raipur. ASSUMPTION: positions, crops.
const items: string[] = catalogue.produce.value.map((p: any) => p.name);
const frng = makeRng(WORLD_SEED, 'farms');
const farms: any[] = seedRegion.demo_farms.value.map((f: any, i: number) => ({
  id: i + 1, name: f.name, lat: f.lat, lng: f.lng, demo: true, source: seedRegion.demo_farms.source,
  items: [[0, 1, 2, 3], [4, 5, 6, 7, 8], [10, 11, 0], [8, 9, 7, 3]][i].map((n) => items[n]),
}));
const anchors = [{ c: cities[1], w: 0.33, lo: 9, hi: 30 }, { c: cities[0], w: 0.17, lo: 6, hi: 28 }, { c: cities[2], w: 0.5, lo: 11, hi: 34 }];
while (farms.length < 104) {
  const a = anchors[frng.weighted(anchors.map((x) => x.w))];
  let angle = frng.range(0, 2 * Math.PI);
  if (a.c.slug === 'raipur' && frng.chance(0.5)) angle = frng.range(Math.PI * 0.35, Math.PI * 0.95);   // east to south-east
  const dist = frng.range(a.lo, a.hi);
  const lat = a.c.lat + (Math.cos(angle) * dist) / KM_LAT, lng = a.c.lng + (Math.sin(angle) * dist) / kmLng(a.c.lat);
  if (cities.some((c) => distanceKm(lat, lng, c.lat, c.lng) < c.radiusKm + 1)) continue;        // outside the built-up areas
  const n = 2 + frng.int(3), grown = new Set<string>();
  while (grown.size < n) grown.add(items[frng.int(items.length)]);
  farms.push({ id: farms.length + 1, name: `Farm F-${String(farms.length + 1).padStart(3, '0')}`, lat: +lat.toFixed(5), lng: +lng.toFixed(5),
    demo: false, source: 'ASSUMPTION', items: [...grown] });
}
// every item must be grown by a few farms within reach of every hub
for (const h of hubs) for (const it of items) {
  const near = farms.filter((f) => f.items.includes(it) && distanceKm(f.lat, f.lng, h.lat, h.lng) <= 60).length;
  if (near < 3) throw new Error(`${it} has only ${near} farms near ${h.name}`);
}

const zones = rebuildZones(hubs.map((h) => ({ ...h, status: 'open' as const })));
const region = {
  _meta: { made_by: 'tools/make_region.ts', world_seed: WORLD_SEED, note: 'Frozen. Values not from the team repository are ASSUMPTIONS (SIM_SPEC 7).' },
  cities, hubs,
  mother_hub: { name: 'Mother hub, Kumhari', lat: 21.266, lng: 81.519, note: 'ASSUMPTION (SIM_SPEC 7.2): on the NH-53 corridor between Bhilai and Raipur' },
  nh53: [[21.1904, 81.2849], [21.1938, 81.3509], [21.2130, 81.4300], [21.266, 81.519], [21.2580, 81.5800], [21.2514, 81.6296]],
  clusters, farms,
  preset_places: seedRegion.preset_places.value,
  zone_cells: hubs.map((h) => ({ hub: h.code, cells: [...zones.values()].filter((z) => z.hubId === h.id).length })),
};
writeFileSync(new URL('../data/region.json', import.meta.url), JSON.stringify(region, null, 1) + '\n');
console.log(raipurHubs.map((h) => `${h.name} ${h.lat},${h.lng}`).join('\n'));
console.log(region.zone_cells.map((z) => `${z.hub}:${z.cells}`).join(' '), 'farms', farms.length);
