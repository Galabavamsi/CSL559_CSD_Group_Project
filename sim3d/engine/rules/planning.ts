// Network planning: where to open the next hubs. Greedy maximum coverage of unmet demand.
// Source: app/modules/network_planning/service.py:63-103. unmet[cell] = misses + 5 x requests (config.py:141).
import { cellToLatLng } from 'h3-js';
import { distanceKm } from '../geo/distance';

export interface Site { cell: string; lat: number; lng: number; radiusKm: number; demandGained: number }
export const MAX_CANDIDATES = 300;

export function suggestSites(unmetIn: ReadonlyMap<string, number>, excluded: ReadonlySet<string>, k: number, radiusKm: number): Site[] {
  const unmet = new Map(unmetIn);
  const candidates = [...unmet.keys()].filter((c) => !excluded.has(c))
    .sort((a, b) => unmet.get(b)! - unmet.get(a)! || (a < b ? -1 : a > b ? 1 : 0));
  // The Python walks grid_disk(site, rings) and keeps the cells within the radius; measuring every demand cell
  // against the site gives the same set (the disk is only a net wide enough to hold the radius) and is far cheaper.
  const centre = new Map<string, [number, number]>();
  const at = (cell: string) => { let c = centre.get(cell); if (!c) centre.set(cell, (c = cellToLatLng(cell))); return c; };
  const demandCells = [...unmet.keys()].sort();
  const reach = new Map<string, Map<string, number>>();        // candidate -> demand cells in its radius, with km
  for (const site of candidates.slice(0, MAX_CANDIDATES)) {
    const [lat, lng] = at(site);
    const cells = new Map<string, number>();
    for (const cell of demandCells) {
      const [clat, clng] = at(cell);
      if (Math.abs(clat - lat) * 111 > radiusKm) continue;
      const d = distanceKm(lat, lng, clat, clng);
      if (d <= radiusKm) cells.set(cell, d);
    }
    reach.set(site, cells);
  }
  const sites: Site[] = [];
  for (let round = 0; round < k; round++) {
    let bestGain = 0, bestSpread = 0, best: { site: string; covered: string[] } | null = null;
    for (const [site, cells] of reach) {
      let gain = 0, spread = 0;
      const covered: string[] = [];
      for (const [cell, d] of cells) {
        const u = unmet.get(cell);
        if (u === undefined) continue;
        covered.push(cell); gain += u; spread += u * d;
      }
      // ties go to the most central site: the larger (gain, -spread) wins, the first seen keeps a full tie
      if (gain && (best === null || gain > bestGain || (gain === bestGain && -spread > -bestSpread))) {
        bestGain = gain; bestSpread = spread; best = { site, covered };
      }
    }
    if (best === null) break;
    const [lat, lng] = cellToLatLng(best.site);
    sites.push({ cell: best.site, lat, lng, radiusKm, demandGained: bestGain });
    for (const cell of best.covered) unmet.delete(cell);
  }
  return sites;
}
