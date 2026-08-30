import { loadRingState } from '../store/state.js';
import { planAddNode, formatPlanSummary } from '../migrate/plan.js';
import { ALL_NODES } from '../store/config.js';

export async function cmdPlanAdd(node, args) {
  if (!ALL_NODES.includes(node)) {
    throw new Error(`unknown node: ${node}`);
  }

  const state = await loadRingState();
  const verbose = args.values.verbose ?? false;
  const plan = await planAddNode(state, node, { verbose });

  console.log(formatPlanSummary(plan));

  if (verbose && plan.detailed) {
    console.log('');
    console.log('Arc detail:');
    for (const arc of plan.detailed) {
      const wrap = arc.start > arc.end ? ' (wrap)' : '';
      console.log(
        `  ${arc.fromNode} → ${arc.toNode}  (${String(arc.start)}, ${String(arc.end)}]${wrap}  ${arc.keyCount} keys`,
      );
    }
  }
}
