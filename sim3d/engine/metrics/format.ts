// Formatting and target checks, shared by the engine's reports and the app.
export type Unit = 's' | 'min' | 'h' | '%' | 'n' | 'km' | 'kg' | 'INR' | 'x' | 'days' | '/h';
export interface Target { op: '<=' | '>=' | '=='; value: number }

/** Does a value meet a target? null when there is no data or no target. */
export function meets(v: number | null, t: Target | undefined): boolean | null {
  if (v === null || !t) return null;
  return t.op === '<=' ? v <= t.value + 1e-12 : t.op === '>=' ? v >= t.value - 1e-12 : Math.abs(v - t.value) < 1e-9;
}
export function formatValue(v: number | null, unit: Unit): string {
  if (v === null || Number.isNaN(v)) return 'No data';
  switch (unit) {
    case '%': return (v * 100).toFixed(v > 0 && v < 0.1 ? 2 : 1) + '%';
    case 's': return v >= 600 ? (v / 60).toFixed(1) + ' min' : v.toFixed(0) + ' s';
    case 'min': return v.toFixed(1) + ' min';
    case 'h': return v.toFixed(1) + ' h';
    case 'km': return v.toFixed(2) + ' km';
    case 'kg': return v.toFixed(0) + ' kg';
    case 'INR': return '₹' + Math.round(v).toLocaleString('en-IN');
    case 'days': return v.toFixed(2) + ' d';
    case '/h': return v.toFixed(0) + ' /h';
    case 'x': return v.toFixed(2) + '×';
    default: return Math.abs(v) >= 100 || Number.isInteger(v) ? Math.round(v).toLocaleString('en-IN') : v.toFixed(2);
  }
}
