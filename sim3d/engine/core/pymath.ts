// Arithmetic that behaves as Python's does, so rules ported from the team repository give the same answers.

/** Python's round(): halves go to the even neighbour, judged on the number's exact decimal value. */
export function pyRound(x: number, ndigits = 0): number {
  if (!Number.isFinite(x)) return x;
  const neg = x < 0;
  const s = Math.abs(x).toFixed(Math.min(100, ndigits + 60));   // toFixed gives the exact expansion of a double
  const dot = s.indexOf('.');
  const kept = s.slice(0, dot + (ndigits > 0 ? ndigits + 1 : 0)).replace('.', '');
  const rest = s.slice(dot + 1 + ndigits);
  let n = BigInt(kept || '0');
  const first = rest.charCodeAt(0) - 48;
  const tailZero = /^0*$/.test(rest.slice(1));
  if (first > 5 || (first === 5 && !tailZero) || (first === 5 && tailZero && n % 2n === 1n)) n += 1n;
  const out = Number(n) / 10 ** ndigits;
  return neg ? -out : out;
}

/** Python's %: the result has the sign of the divisor. */
export function pyMod(a: number, b: number): number {
  return ((a % b) + b) % b;
}

/** Python's //: rounds towards minus infinity. */
export function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}
