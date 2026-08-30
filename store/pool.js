import pg from 'pg';
import { getNodeConfig, ALL_NODES } from './config.js';

const { Pool } = pg;

/**
 * pg returns BIGINT (oid 20) as string to avoid JS Number precision loss.
 * Register a global parser so row.key_hash is BigInt, not "12345…".
 * Covered by test/pg-bigint.test.js — bugs here only show above 2^53.
 */
pg.types.setTypeParser(20, (val) => BigInt(val));

const pools = new Map();

export function getPool(node) {
  if (!pools.has(node)) {
    const cfg = getNodeConfig(node);
    pools.set(node, new Pool({ ...cfg, max: 10 }));
  }
  return pools.get(node);
}

export async function closeAllPools() {
  await Promise.all([...pools.values()].map((p) => p.end()));
  pools.clear();
}

/** True if pg_isready-equivalent succeeds (simple SELECT 1). */
export async function isNodeReachable(node) {
  try {
    const pool = getPool(node);
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

/** True if all configured nodes respond. */
export async function isDockerUp() {
  const results = await Promise.all(ALL_NODES.map(isNodeReachable));
  return results.every(Boolean);
}

export async function withPool(node, fn) {
  const pool = getPool(node);
  return fn(pool);
}
