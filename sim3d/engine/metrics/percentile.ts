/** The value at index int(q * (n - 1)) of the sorted values: the repository's own method.
 *  Source: app/modules/fulfilment/service.py:247-250. */
export function percentile(values: number[], q: number): number {
  if (!values.length) return NaN;
  const v = [...values].sort((a, b) => a - b);
  return v[Math.floor(q * (v.length - 1))];
}
