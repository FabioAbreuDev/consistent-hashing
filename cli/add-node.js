import { loadRingState } from '../store/state.js';
import { executeAddNode } from '../migrate/execute.js';
import { ALL_NODES } from '../store/config.js';

export async function cmdAddNode(node) {
  if (!ALL_NODES.includes(node)) {
    throw new Error(`unknown node: ${node}`);
  }

  const state = await loadRingState();
  await executeAddNode(state, node);
}
