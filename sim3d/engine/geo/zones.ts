// Delivery zones: H3 resolution-9 cells, each owned by the nearest hub whose radius reaches the cell's centre.
// Source: app/modules/serviceability/service.py:81-104 (rebuild_zones) and :179-240 (who serves a cell now).
import { latLngToCell, gridDisk, cellToLatLng, getHexagonEdgeLengthAvg } from 'h3-js';
import { distanceKm } from './distance';

export const H3_RESOLUTION = 9;                               // app/config.py:211
export interface ZoneHub { id: number; lat: number; lng: number; radiusKm: number; status: 'open' | 'busy' | 'closed' }
export interface ZoneCell { hubId: number; km: number }
export type Zones = Map<string, ZoneCell>;

export const cellOf = (lat: number, lng: number, res = H3_RESOLUTION): string => latLngToCell(lat, lng, res);

/** Which hub owns each cell. Hubs are taken in id order, and a later hub wins a cell only when strictly nearer.
 *  A closed hub claims nothing: the simulator's "hub closed" lever rebuilds the zones without it (SIM_SPEC C13). */
export function rebuildZones(hubs: readonly ZoneHub[]): Zones {
  const edgeKm = getHexagonEdgeLengthAvg(H3_RESOLUTION, 'km');
  const nearest: Zones = new Map();
  for (const hub of [...hubs].sort((a, b) => a.id - b.id)) {
    if (hub.status === 'closed') continue;
    const home = latLngToCell(hub.lat, hub.lng, H3_RESOLUTION);
    const rings = Math.ceil(hub.radiusKm / edgeKm) + 1;
    for (const cell of gridDisk(home, rings)) {
      const [lat, lng] = cellToLatLng(cell);
      const d = distanceKm(hub.lat, hub.lng, lat, lng);
      const had = nearest.get(cell);
      if (d <= hub.radiusKm && (had === undefined || d < had.km)) nearest.set(cell, { hubId: hub.id, km: d });
    }
  }
  return nearest;
}

/** The hub that delivers to this cell right now, or null. A busy hub serves only cells within BUSY_RADIUS_FACTOR of
 *  its radius (app/config.py:213); a closed hub serves none. */
export function servingHub<H extends ZoneHub>(zones: Zones, hubs: Map<number, H>, cell: string, busyFactor = 0.7): H | null {
  const z = zones.get(cell);
  if (!z) return null;
  const hub = hubs.get(z.hubId);
  if (!hub || hub.status === 'closed') return null;
  if (hub.status === 'busy' && z.km > hub.radiusKm * busyFactor) return null;
  return hub;
}
