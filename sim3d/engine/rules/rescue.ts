// Rescue price: a batch in its last day sells at a discount. Source: app/modules/catalogue/service.py:24-31.
import { pyRound } from '../core/pymath';

/** `expiryDay` and `today` are day numbers. In rescue when the days left are at most `withinDays` (config.py:130). */
export function inRescue(expiryDay: number, today: number, withinDays: number): boolean {
  return expiryDay - today <= withinDays;
}
/** The full price less the discount, in whole rupees and never under one (config.py:131). */
export function rescuePrice(price: number, discount: number): number {
  return Math.max(1, pyRound(price * (1 - discount)));
}
