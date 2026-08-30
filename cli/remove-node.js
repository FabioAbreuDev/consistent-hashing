import { loadRingState } from '../store/state.js';
import { planRemoveNode, formatPlanSummary, formatPlanVerbose } from '../migrate/plan.js';
import { executeRemoveNode } from '../migrate/execute.js';

export async function cmdPlanRemove(node, args) {
  const state = await loadRingState();
  const verbose = args.values.verbose ?? false;
  const plan = await planRemoveNode(state, node, { verbose });
  console.log(formatPlanSummary(plan));
  if (verbose && plan.detailed) {
    console.log('');
    for (const arc of plan.detailed) {
      const wrap = arc.start > arc.end ? ' (wrap)' : '';
      console.log(
        `  ${arc.fromNode} → ${arc.toNode}  (${String(arc.start)}, ${String(arc.end)}]${wrap}  ${arc.keyCount} keys`,
      );
    }
  }
}

export async function cmdRemoveNode(node) {
  const state = await loadRingState();
  await executeRemoveNode(state, node);
}
