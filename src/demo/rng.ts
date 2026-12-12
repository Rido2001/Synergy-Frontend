// Seeded randomness for the demo world, so every run (and every screenshot) shows the same data.

function hash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A deterministic generator in [0, 1) for a seed string (mulberry32). */
export function rng(seed: string): () => number {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One deterministic number in [min, max) for a seed. */
export function between(seed: string, min: number, max: number): number {
  return min + rng(seed)() * (max - min);
}

export function pick<T>(seed: string, items: readonly T[]): T {
  return items[Math.floor(rng(seed)() * items.length)];
}

export const round = (n: number, step = 1) => Math.round(n / step) * step;
