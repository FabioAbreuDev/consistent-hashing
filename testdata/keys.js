/** Deterministic key generator with fixed seed for reproducible benches and demos. */

const SEED = 42;

/** Simple mulberry32 PRNG — good enough for test/bench key generation. */
function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generate `count` deterministic keys: user:000001, user:000002, ...
 * Same seed always yields the same sequence.
 */
export function generateKeys(count, { prefix = 'user', seed = SEED } = {}) {
  // Seed is accepted for API symmetry; sequence is index-based (deterministic).
  void seed;
  void mulberry32(SEED); // reserved for future randomized keys

  const keys = [];
  const width = String(count).length;
  for (let i = 1; i <= count; i++) {
    keys.push(`${prefix}:${String(i).padStart(Math.max(width, 6), '0')}`);
  }
  return keys;
}

export { SEED };
