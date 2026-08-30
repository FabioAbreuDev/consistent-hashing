import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { getPool, isDockerUp, closeAllPools } from '../store/pool.js';
import { ALL_NODES } from '../store/config.js';

describe('pg BIGINT type parser', () => {
  let dockerUp = false;

  before(async () => {
    dockerUp = await isDockerUp();
  });

  after(async () => {
    await closeAllPools();
  });

  it('returns BigInt for values above Number.MAX_SAFE_INTEGER', async (t) => {
    if (!dockerUp) {
      t.skip('Docker Postgres not reachable');
      return;
    }

    const pool = getPool('pg-a');
    const big = 9007199254740993n; // 2^53 + 1

    await pool.query('CREATE TEMP TABLE _bigint_test (id bigint)');
    await pool.query('INSERT INTO _bigint_test VALUES ($1)', [String(big)]);
    const { rows } = await pool.query('SELECT id FROM _bigint_test');

    assert.equal(typeof rows[0].id, 'bigint');
    assert.equal(rows[0].id, big);
  });
});

describe('pg BigInt query parameters', () => {
  let dockerUp = false;

  before(async () => {
    dockerUp = await isDockerUp();
  });

  after(async () => {
    await closeAllPools();
  });

  it('accepts string-serialized BigInt in WHERE clauses', async (t) => {
    if (!dockerUp) {
      t.skip('Docker Postgres not reachable');
      return;
    }

    const pool = getPool('pg-a');
    const val = 9007199254740993n;
    await pool.query('CREATE TEMP TABLE _range_test (h bigint)');
    await pool.query('INSERT INTO _range_test VALUES ($1)', [String(val)]);
    const { rows } = await pool.query(
      'SELECT h FROM _range_test WHERE h > $1 AND h <= $2',
      [String(val - 1n), String(val)],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].h, val);
  });
});
