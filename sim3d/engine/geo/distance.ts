// Distances, the delivery-time quote, compass bearing and the map projection.
import { pyMod } from '../core/pymath';

export interface LatLng { lat: number; lng: number }
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle (haversine) distance in km. Source: app/modules/serviceability/service.py:28-34. */
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 6371.0;
  const p1 = rad(lat1), p2 = rad(lat2);
  const dp = p2 - p1, dl = rad(lng2 - lng1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}
export const km = (a: LatLng, b: LatLng) => distanceKm(a.lat, a.lng, b.lat, b.lng);

/** The customer's quote: pack time + travel time, + a penalty when the hub is busy.
 *  Source: app/modules/serviceability/service.py:74-78; app/config.py:221-223. */
export function etaMinutes(status: string, distKm: number, packMin = 2, minPerKm = 3, busyPenalty = 5): number {
  let eta = packMin + distKm * minPerKm;
  if (status === 'busy') eta += busyPenalty;
  return Math.ceil(eta);
}

/** Compass direction of `to` seen from `from`, in degrees: 0 north, 90 east.
 *  Source: app/modules/delivery/service.py:62-68. */
export function bearing(from: LatLng, to: LatLng): number {
  const lat1 = rad(from.lat), lat2 = rad(to.lat), dLng = rad(to.lng - from.lng);
  const x = Math.sin(dLng) * Math.cos(lat2);
  const y = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return pyMod((Math.atan2(x, y) * 180) / Math.PI, 360);
}

// Map projection (SIM_SPEC 7.6): equirectangular around (21.22, 81.45); x east in km, z south in km.
export const MAP_REF = { lat: 21.22, lng: 81.45 };
const KX = Math.cos(rad(MAP_REF.lat)) * 111.32, KZ = 110.57;
export function project(lat: number, lng: number): { x: number; z: number } {
  return { x: (lng - MAP_REF.lng) * KX, z: (MAP_REF.lat - lat) * KZ };
}
export function unproject(x: number, z: number): LatLng {
  return { lat: MAP_REF.lat - z / KZ, lng: MAP_REF.lng + x / KX };
}
