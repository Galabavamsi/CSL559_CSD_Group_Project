// Substitutes: something the customer might take instead of units that cannot be found: same category, enough on
// sale, no dearer, nearest in price. Source: app/modules/pickpack/service.py:183-207.
export interface Candidate { skuId: number; name: string; price: number; atp: number }

export function offerFor(qty: number, price: number, candidates: readonly Candidate[]): Candidate | null {
  const options = candidates.filter((row) => row.atp >= qty);
  if (!options.length) return null;
  return options.reduce((best, row) => {
    const a = [Math.abs(row.price - price), row.price], b = [Math.abs(best.price - price), best.price];
    if (a[0] !== b[0]) return a[0] < b[0] ? row : best;
    if (a[1] !== b[1]) return a[1] < b[1] ? row : best;
    return row.name < best.name ? row : best;
  });
}
