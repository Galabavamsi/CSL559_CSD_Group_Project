// Use-by times. A batch may be sold through its use-by day (use-by = harvest + shelf life, farms/service.py), so
// it runs out at the end of that day. ASSUMPTION (cases C6, C10): time outside the cold takes hours off that.
import type { Batch } from '../model/types';
const DAY = 86400;
export const expiresAt = (b: Batch): number => (b.expiryDay + 1) * DAY - b.lifeLostS;
export const isExpired = (b: Batch, t: number): boolean => t >= expiresAt(b);
/** Whole days of sale left after today: 0 in the last day. */
export const daysLeft = (b: Batch, t: number): number => Math.ceil((expiresAt(b) - t) / DAY) - 1;
