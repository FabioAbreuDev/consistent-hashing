import { ConsistentHashRing } from '../ring/ring.js';
import { countInRange } from '../store/kv.js';

/**
 * Plan migration when adding a node.
 * Returns arcs with key counts; aggregated by source node for display.
 */
export async function planAddNode(state, newNode, { verbose = false } = {}) {
  const { nodes, vnodeCount } = state;
  if (nodes.includes(newNode)) {
    throw new Error(`node already active: ${newNode}`);
  }

  const oldRing = new ConsistentHashRing(nodes, vnodeCount);
  const arcs = oldRing.arcsForAddedNode(newNode);

  const detailed = [];
  for (const arc of arcs) {
    const keyCount = await countInRange(arc.fromNode, arc.start, arc.end);
    detailed.push({ ...arc, keyCount: BigInt(keyCount) });
  }

  const totalKeys = detailed.reduce((s, a) => s + a.keyCount, 0n);

  // Aggregate by source node
  /** @type {Map<string, { keyCount: bigint, arcCount: number, arcs: typeof detailed }>} */
  const bySource = new Map();
  for (const arc of detailed) {
    if (!bySource.has(arc.fromNode)) {
      bySource.set(arc.fromNode, { keyCount: 0n, arcCount: 0, arcs: [] });
    }
    const agg = bySource.get(arc.fromNode);
    agg.keyCount += arc.keyCount;
    agg.arcCount += 1;
    agg.arcs.push(arc);
  }

  return {
    type: 'add',
    newNode,
    vnodeCount,
    totalArcs: detailed.length,
    totalKeys,
    bySource,
    detailed: verbose ? detailed : undefined,
  };
}

/**
 * Plan migration when removing a node.
 */
export async function planRemoveNode(state, node, { verbose = false } = {}) {
  const { nodes, vnodeCount } = state;
  if (!nodes.includes(node)) {
    throw new Error(`node not active: ${node}`);
  }
  if (nodes.length <= 1) {
    throw new Error('cannot remove last node');
  }

  const oldRing = new ConsistentHashRing(nodes, vnodeCount);
  const arcs = oldRing.arcsForRemovedNode(node);

  const detailed = [];
  for (const arc of arcs) {
    const keyCount = await countInRange(arc.fromNode, arc.start, arc.end);
    detailed.push({ ...arc, keyCount: BigInt(keyCount) });
  }

  const totalKeys = detailed.reduce((s, a) => s + a.keyCount, 0n);

  const byDest = new Map();
  for (const arc of detailed) {
    if (!byDest.has(arc.toNode)) {
      byDest.set(arc.toNode, { keyCount: 0n, arcCount: 0, arcs: [] });
    }
    const agg = byDest.get(arc.toNode);
    agg.keyCount += arc.keyCount;
    agg.arcCount += 1;
    agg.arcs.push(arc);
  }

  return {
    type: 'remove',
    removedNode: node,
    vnodeCount,
    totalArcs: detailed.length,
    totalKeys,
    byDest,
    detailed: verbose ? detailed : undefined,
  };
}

export function formatPlanSummary(plan) {
  const lines = [];
  if (plan.type === 'add') {
    lines.push(`Plan: add ${plan.newNode} (${plan.totalArcs} arcs, ${plan.totalKeys} keys to move)`);
    lines.push('');
    for (const [source, agg] of [...plan.bySource.entries()].sort()) {
      lines.push(`  ${source} → ${agg.keyCount} keys in ${agg.arcCount} arcs`);
    }
  } else {
    lines.push(`Plan: remove ${plan.removedNode} (${plan.totalArcs} arcs, ${plan.totalKeys} keys to move)`);
    lines.push('');
    for (const [dest, agg] of [...plan.byDest.entries()].sort()) {
      lines.push(`  → ${dest}: ${agg.keyCount} keys in ${agg.arcCount} arcs`);
    }
  }
  return lines.join('\n');
}

export function formatPlanVerbose(plan) {
  const arcs = plan.detailed ?? [];
  const lines = [formatPlanSummary(plan), '', 'Arc detail:'];
  for (const arc of arcs) {
    const wrap = arc.start > arc.end ? ' (wrap)' : '';
    const label = plan.type === 'add'
      ? `${arc.fromNode} → ${arc.toNode}`
      : `${arc.fromNode} → ${arc.toNode}`;
    lines.push(
      `  ${label}  (${String(arc.start)}, ${String(arc.end)}]${wrap}  ${arc.keyCount} keys`,
    );
  }
  return lines.join('\n');
}
