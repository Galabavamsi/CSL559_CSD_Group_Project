// Farm intake arithmetic. Times are seconds of India time since the run's day 0 at 00:00, so a day is 86400 s.
import { floorDiv } from '../core/pymath';

/** The next intake window that has not started yet and is not before the harvest day.
 *  Source: app/modules/farms/service.py:143-149; hours from app/config.py:147-148. */
export function nextDropSlot(now: number, notBeforeDay: number, startHour: number, hours: number): { from: number; until: number } {
  const today = Math.floor(now / 86400);
  const day = now - today * 86400 < startHour * 3600 ? today : today + 1;
  const from = Math.max(day, notBeforeDay) * 86400 + startHour * 3600;
  return { from, until: from + hours * 3600 };
}

/** Days of shelf life left when the lot reaches the hub (farms/service.py:187). */
export function daysLeftAtDrop(shelfLifeDays: number, dropDay: number, harvestDay: number): number {
  return shelfLifeDays - (dropDay - harvestDay);
}

/** Kilograms into whole packs: accepted = received - rejected; units = accepted // unit grams; the rest is trim,
 *  which leaves stock. Source: app/modules/farms/service.py:257-263 and the quality check that follows. */
export function unitsFromLot(receivedG: number, rejectedG: number, unitGrams: number): { acceptedG: number; units: number; trimG: number } {
  const acceptedG = Math.max(0, receivedG - rejectedG);
  const units = floorDiv(acceptedG, unitGrams);
  return { acceptedG, units, trimG: acceptedG - units * unitGrams };
}
