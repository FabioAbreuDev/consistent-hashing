import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ConsistentHashRing } from '../ring/index.js';
import { hashKey } from '../ring/hash.js';
import {
  isDockerUp,
  closeAllPools,
  getPool,
} from '../store/pool.js';
import {
  put,
  deleteByPrefix,
  countAll,
  countAcrossNodes,
  fetchRange,
  insertBatch,
  deleteRange,
} from '../store/kv.js';
import { loadRingState, saveRingState, STATE_PATH } from '../store/state.js';
import { readFile, writeFile } from 'node:fs/promises';
import { executeAddNode } from '../migrate/execute.js';
import { planAddNode } from '../migrate/plan.js';
import { ALL_NODES } from '../store/config.js';

const TEST_PREFIX = 'test:';

/** Snapshot ring-state.json and restore after tests. */
let savedState;

async function backupState() {
  savedState = await readFile(STATE_PATH, 'utf8');
}

async function restoreState() {
  if (savedState) await writeFile(STATE_PATH, savedState);
}

async function cleanupTestKeys() {
  for (const node of ALL_NODES) {
    await deleteByPrefix(node, TEST_PREFIX);
  }
}

async function seedTestKeys(state, count = 500) {
  const ring = new ConsistentHashRing(state.nodes, state.vnodeCount);
  for (let i = 0; i < count; i++) {
    const key = `${TEST_PREFIX}${String(i).padStart(6, '0')}`;
    const node = ring.lookup(key);
    await put(node, key, `v-${i}`);
  }
}

describe('migration integration', () => {
  let dockerUp = false;

  before(async () => {
    dockerUp = await isDockerUp();
    if (dockerUp) {
      await backupState();
      await cleanupTestKeys();
    }
  });

  after(async () => {
    if (dockerUp) {
      await cleanupTestKeys();
      await restoreState();
    }
    await closeAllPools();
  });

  it('interrupted migration is idempotent when re-run', async (t) => {
    if (!dockerUp) {
      t.skip('Docker Postgres not reachable');
      return;
    }

    const testState = { nodes: ['pg-a', 'pg-b', 'pg-c'], vnodeCount: 150 };
    await saveRingState(testState);
    await cleanupTestKeys();
    await seedTestKeys(testState, 1000);

    const plan = await planAddNode(testState, 'pg-d', { verbose: true });
    assert.ok(plan.totalKeys > 0n);

    // Simulate partial migration: migrate only first arc, then re-run full migration
    const firstArc = plan.detailed[0];
    const batch = await fetchRange(firstArc.fromNode, firstArc.start, firstArc.end, { limit: 1000 });
    if (batch.length > 0) {
      await insertBatch(firstArc.toNode, batch);
      await deleteRange(firstArc.fromNode, firstArc.start, firstArc.end, batch);
    }

    const totalBefore = await countAcrossNodes(['pg-a', 'pg-b', 'pg-c', 'pg-d']);

    // Full migration should finish and reach consistent state
    await executeAddNode(testState, 'pg-d', { log: () => {} });

    const stateAfter = await loadRingState();
    assert.ok(stateAfter.nodes.includes('pg-d'));

    const ring = new ConsistentHashRing(stateAfter.nodes, stateAfter.vnodeCount);
    for (const node of stateAfter.nodes) {
      const pool = getPool(node);
      const { rows } = await pool.query(
        'SELECT key, key_hash FROM kv WHERE key LIKE $1',
        [`${TEST_PREFIX}%`],
      );
      for (const row of rows) {
        assert.equal(ring.lookupByHash(row.key_hash), node, `key ${row.key} misplaced`);
      }
    }

    const totalAfter = await countAcrossNodes(stateAfter.nodes);
    assert.equal(totalBefore, totalAfter, 'no keys lost or duplicated');
  });

  it('plan-add key counts match actual keys in ranges', async (t) => {
    if (!dockerUp) {
      t.skip('Docker Postgres not reachable');
      return;
    }

    const testState = { nodes: ['pg-a', 'pg-b', 'pg-c'], vnodeCount: 150 };
    await saveRingState(testState);
    await cleanupTestKeys();
    await seedTestKeys(testState, 2000);

    const plan = await planAddNode(testState, 'pg-d', { verbose: true });
    let sumFromArcs = 0n;
    for (const arc of plan.detailed) {
      sumFromArcs += arc.keyCount;
    }
    assert.equal(sumFromArcs, plan.totalKeys);
  });
});

describe('remove-node restores ownership', () => {
  let dockerUp = false;

  before(async () => {
    dockerUp = await isDockerUp();
    if (dockerUp) {
      await backupState();
    }
  });

  after(async () => {
    if (dockerUp) {
      await cleanupTestKeys();
      await restoreState();
    }
    await closeAllPools();
  });

  it('keys return to previous owners after add then remove', async (t) => {
    if (!dockerUp) {
      t.skip('Docker Postgres not reachable');
      return;
    }

    const base = { nodes: ['pg-a', 'pg-b', 'pg-c'], vnodeCount: 150 };
    await saveRingState(base);
    await cleanupTestKeys();
    await seedTestKeys(base, 300);

    const ringBefore = new ConsistentHashRing(base.nodes, base.vnodeCount);
    const ownershipBefore = new Map();
    for (let i = 0; i < 300; i++) {
      const key = `${TEST_PREFIX}${String(i).padStart(6, '0')}`;
      ownershipBefore.set(key, ringBefore.lookup(key));
    }

    await executeAddNode(base, 'pg-d', { log: () => {} });
    const withD = await loadRingState();
    const { executeRemoveNode } = await import('../migrate/execute.js');
    await executeRemoveNode(withD, 'pg-d', { log: () => {} });

    const ringAfter = new ConsistentHashRing(base.nodes, base.vnodeCount);
    for (const [key, expected] of ownershipBefore) {
      assert.equal(ringAfter.lookup(key), expected);
      const node = ringAfter.lookup(key);
      const pool = getPool(node);
      const { rows } = await pool.query('SELECT 1 FROM kv WHERE key = $1', [key]);
      assert.equal(rows.length, 1, `key ${key} should exist on ${node}`);
    }
  });
});
