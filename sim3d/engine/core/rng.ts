// Seeded random numbers. Every part of the model draws from its own named stream (demand, farms, picking...),
// so a lever on one part does not reshuffle the luck of another, and a baseline and a hindered run stay comparable.

function hash(text: string): () => number {                    // xmur3
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

export interface Rng {
  next(): number;                       // [0, 1)
  int(n: number): number;               // 0 .. n-1
  range(a: number, b: number): number;  // [a, b)
  chance(p: number): boolean;
  normal(): number;                     // mean 0, s.d. 1
  poisson(mean: number): number;
  exp(mean: number): number;
  pick<T>(items: readonly T[]): T;
  weighted(weights: readonly number[]): number;   // an index, by weight
}

export function makeRng(seed: number, stream: string): Rng {
  const h = hash(`${seed}:${stream}`);
  let a = h(), b = h(), c = h(), d = h();
  const next = () => {                                         // sfc32
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next();
  const rng: Rng = {
    next,
    int: (n) => Math.floor(next() * n),
    range: (lo, hi) => lo + next() * (hi - lo),
    chance: (p) => next() < p,
    normal: () => {
      const u = 1 - next(), v = next();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    // Knuth's method for small means, as scripts/generate_sales.py:52-58; a normal approximation above 30.
    poisson: (mean) => {
      if (mean <= 0) return 0;
      if (mean > 30) return Math.max(0, Math.round(mean + Math.sqrt(mean) * rng.normal()));
      const limit = Math.exp(-mean);
      let units = 0, product = next();
      while (product > limit) { units++; product *= next(); }
      return units;
    },
    exp: (mean) => -mean * Math.log(1 - next()),
    pick: (items) => items[Math.floor(next() * items.length)],
    weighted: (weights) => {
      let total = 0;
      for (const w of weights) total += w;
      let x = next() * total;
      for (let i = 0; i < weights.length; i++) { x -= weights[i]; if (x < 0) return i; }
      return weights.length - 1;
    },
  };
  return rng;
}
