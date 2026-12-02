// How fast produce ages with temperature: the Q10 rule. A fruit or vegetable keeps respiring after harvest, and its
// respiration (and so its loss of shelf life) roughly doubles for every 10 °C it is warmer (NC State Extension,
// "Postharvest Engineering 1: Introduction"; the usual Q10 for produce between 0 and 30 °C is 2 to 3).
//   ageing speed at T, relative to T_ref = Q10 ^ ((T - T_ref) / 10)
// The shelf lives in the catalogue are taken to hold in the cold room at its rated temperature, RATED_COLD_C.
import type { Hub } from '../model/types';

/** The temperature the catalogue's shelf lives for chilled items assume (ASSUMPTION: a produce cold room is held
 *  near 4 °C). */
export const RATED_COLD_C = 4;

/** How many times faster than in a healthy cold room something ages at `tempC`. Never below 1: a colder room than
 *  rated is not modelled as adding life. */
export function q10Factor(q10: number, tempC: number, refC = RATED_COLD_C): number {
  return Math.max(1, Math.pow(q10, (tempC - refC) / 10));
}

/** Chilled stock outside a working cold room (the room is down, or a lot waits on the dock): it sits at the hub's
 *  room temperature. With Q10 = 2.2 and 30 °C that is about 7.8×, close to the 8× the model used before as a plain
 *  ASSUMPTION (docs/MODEL.md, decision 5). */
export function outOfColdFactor(hub: Hub): number { return q10Factor(hub.p.q10, hub.p.ambientC); }

/** Chilled stock in the cold room: 1 when the room holds its rated temperature, more when it runs warm. */
export function inColdFactor(hub: Hub): number { return hub.p.coldDown ? outOfColdFactor(hub) : q10Factor(hub.p.q10, hub.p.coldRoomC); }

/** The room temperature up to which ambient produce keeps its catalogue shelf life (ASSUMPTION: onion, potato and
 *  banana are sold from open shelves in Indian shops at around 30 °C). */
export const AMBIENT_REF_C = 30;

/** Ambient stock: 1 up to AMBIENT_REF_C, faster by Q10 in a heat wave. */
export function ambientFactor(hub: Hub): number { return q10Factor(hub.p.q10, hub.p.ambientC, AMBIENT_REF_C); }
