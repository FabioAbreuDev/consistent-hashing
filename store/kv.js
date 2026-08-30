import { hashKey } from '../ring/hash.js';
import { getPool } from './pool.js';

export async function put(node, key, value) {
  const keyHash = hashKey(key);
  const pool = getPool(node);
  await pool.query(
    `INSERT INTO kv (key, value, key_hash)
     VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, key_hash = EXCLUDED.key_hash`,
    [key, value, String(keyHash)],
  );
  return keyHash;
}

export async function get(node, key) {
  const pool = getPool(node);
  const { rows } = await pool.query(
    'SELECT key, value, key_hash FROM kv WHERE key = $1',
    [key],
  );
  return rows[0] ?? null;
}

export async function del(node, key) {
  const pool = getPool(node);
  const { rowCount } = await pool.query('DELETE FROM kv WHERE key = $1', [key]);
  return rowCount;
}

export async function countAll(node) {
  const pool = getPool(node);
  const { rows } = await pool.query('SELECT COUNT(*)::bigint AS n FROM kv');
  return rows[0].n;
}

export async function countByPrefix(node, prefix) {
  const pool = getPool(node);
  const { rows } = await pool.query(
    'SELECT COUNT(*)::bigint AS n FROM kv WHERE key LIKE $1',
    [`${prefix}%`],
  );
  return rows[0].n;
}

/**
 * Count keys in arc (start, end]. When start > end the arc wraps through zero:
 * key_hash > start OR key_hash <= end.
 *
 * Boundaries are passed as strings because pg cannot serialize BigInt parameters.
 */
export async function countInRange(node, start, end) {
  const pool = getPool(node);
  const startStr = String(start);
  const endStr = String(end);

  let sql;
  let params;
  if (start < end) {
    sql = 'SELECT COUNT(*)::bigint AS n FROM kv WHERE key_hash > $1 AND key_hash <= $2';
    params = [startStr, endStr];
  } else if (start > end) {
    sql = 'SELECT COUNT(*)::bigint AS n FROM kv WHERE key_hash > $1 OR key_hash <= $2';
    params = [startStr, endStr];
  } else {
    return 0n;
  }

  const { rows } = await pool.query(sql, params);
  return rows[0].n;
}

/**
 * Fetch keys in arc (start, end] for migration. Same wraparound rules as countInRange.
 */
export async function fetchRange(node, start, end, { limit = 1000, offset = 0 } = {}) {
  const pool = getPool(node);
  const startStr = String(start);
  const endStr = String(end);

  let sql;
  let params;
  if (start < end) {
    sql = `SELECT key, value, key_hash FROM kv
           WHERE key_hash > $1 AND key_hash <= $2
           ORDER BY key_hash
           LIMIT $3 OFFSET $4`;
    params = [startStr, endStr, limit, offset];
  } else if (start > end) {
    sql = `SELECT key, value, key_hash FROM kv
           WHERE key_hash > $1 OR key_hash <= $2
           ORDER BY key_hash
           LIMIT $3 OFFSET $4`;
    params = [startStr, endStr, limit, offset];
  } else {
    return [];
  }

  const { rows } = await pool.query(sql, params);
  return rows;
}

/** Delete keys in arc (start, end] on source node. */
export async function deleteRange(node, start, end, keys) {
  if (keys.length === 0) return 0;
  const pool = getPool(node);
  const keyList = keys.map((r) => r.key);
  const { rowCount } = await pool.query(
    'DELETE FROM kv WHERE key = ANY($1::text[])',
    [keyList],
  );
  return rowCount;
}

/** Insert rows on destination; idempotent via ON CONFLICT DO NOTHING. */
export async function insertBatch(node, rows) {
  if (rows.length === 0) return 0;
  const pool = getPool(node);

  const values = [];
  const params = [];
  let i = 1;
  for (const row of rows) {
    values.push(`($${i}, $${i + 1}, $${i + 2})`);
    params.push(row.key, row.value, String(row.key_hash));
    i += 3;
  }

  const sql = `INSERT INTO kv (key, value, key_hash) VALUES ${values.join(', ')}
               ON CONFLICT (key) DO NOTHING`;
  const { rowCount } = await pool.query(sql, params);
  return rowCount;
}

/** Delete all keys matching prefix (for test cleanup). */
export async function deleteByPrefix(node, prefix) {
  const pool = getPool(node);
  const { rowCount } = await pool.query('DELETE FROM kv WHERE key LIKE $1', [`${prefix}%`]);
  return rowCount;
}

/** Total key count across nodes. */
export async function countAcrossNodes(nodes) {
  let total = 0n;
  for (const node of nodes) {
    total += await countAll(node);
  }
  return total;
}
