import { fetchRange, insertBatch, deleteRange, countAcrossNodes } from '../store/kv.js';
import { planAddNode, planRemoveNode } from './plan.js';
import { saveRingState } from '../store/state.js';
import { ConsistentHashRing } from '../ring/ring.js';

/**
 * Migrate keys for each arc: copy to destination in batches, then delete from source.
 * Order matters — never delete before insert is confirmed (retomável + seguro).
 */
export async function executeArcMigration(arc, { batchSize = 1000, log = console.log } = {}) {
  const { fromNode, toNode, start, end } = arc;
  const t0 = performance.now();
  let moved = 0n;
  let offset = 0;

  while (true) {
    const batch = await fetchRange(fromNode, start, end, { limit: batchSize, offset: 0 });
    if (batch.length === 0) break;

    await insertBatch(toNode, batch);
    await deleteRange(fromNode, start, end, batch);
    moved += BigInt(batch.length);
    offset += batch.length;

    if (batch.length < batchSize) break;
  }

  const ms = (performance.now() - t0).toFixed(0);
  const wrap = start > end ? ' (wrap)' : '';
  log(
    `  arc ${fromNode} → ${toNode}  (${String(start)}, ${String(end)}]${wrap}  ${moved} rows  ${ms}ms`,
  );
  return moved;
}

export async function executeAddNode(state, newNode, opts = {}) {
  const plan = await planAddNode(state, newNode, { verbose: true });
  const log = opts.log ?? console.log;

  log(`Migrating ${plan.totalKeys} keys to ${newNode} across ${plan.totalArcs} arcs…`);

  let totalMoved = 0n;
  for (const arc of plan.detailed) {
    totalMoved += await executeArcMigration(arc, opts);
  }

  const newState = {
    nodes: [...state.nodes, newNode].sort(),
    vnodeCount: state.vnodeCount,
  };
  await saveRingState(newState);

  const allNodes = newState.nodes;
  const grandTotal = await countAcrossNodes(allNodes);
  const pct = grandTotal > 0n
    ? (Number(totalMoved) / Number(grandTotal) * 100).toFixed(2)
    : '0.00';

  log('');
  log(`Done: ${totalMoved} keys moved (${pct}% of ${grandTotal} total)`);

  return { totalMoved, newState, plan };
}

export async function executeRemoveNode(state, node, opts = {}) {
  const plan = await planRemoveNode(state, node, { verbose: true });
  const log = opts.log ?? console.log;

  log(`Migrating ${plan.totalKeys} keys away from ${node} across ${plan.totalArcs} arcs…`);

  let totalMoved = 0n;
  for (const arc of plan.detailed) {
    totalMoved += await executeArcMigration(arc, opts);
  }

  const newState = {
    nodes: state.nodes.filter((n) => n !== node).sort(),
    vnodeCount: state.vnodeCount,
  };
  await saveRingState(newState);

  const grandTotal = await countAcrossNodes(newState.nodes);
  const pct = grandTotal > 0n
    ? (Number(totalMoved) / Number(grandTotal) * 100).toFixed(2)
    : '0.00';

  log('');
  log(`Done: ${totalMoved} keys moved (${pct}% of ${grandTotal} total)`);

  return { totalMoved, newState, plan };
}

/**
 * Verify every key in the cluster sits on the node the ring assigns.
 */
export async function verifyCluster(state) {
  const { nodes, vnodeCount } = state;
  const ring = new ConsistentHashRing(nodes, vnodeCount);
  const issues = [];
  let total = 0n;

  for (const node of nodes) {
    const pool = (await import('../store/pool.js')).getPool(node);
    const { rows } = await pool.query('SELECT key, key_hash FROM kv ORDER BY key');
    for (const row of rows) {
      total++;
      const expected = ring.lookupByHash(row.key_hash);
      if (expected !== node) {
        issues.push({ key: row.key, on: node, expected });
      }
    }
  }

  // Check for duplicates across nodes
  const seen = new Map();
  for (const node of nodes) {
    const pool = (await import('../store/pool.js')).getPool(node);
    const { rows } = await pool.query('SELECT key FROM kv');
    for (const row of rows) {
      if (seen.has(row.key)) {
        issues.push({ key: row.key, duplicate: [seen.get(row.key), node] });
      } else {
        seen.set(row.key, node);
      }
    }
  }

  return { ok: issues.length === 0, total, issues };
}
