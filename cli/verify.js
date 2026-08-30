import { loadRingState } from '../store/state.js';
import { verifyCluster } from '../migrate/execute.js';

export async function cmdVerify() {
  const state = await loadRingState();
  const result = await verifyCluster(state);

  console.log(`Checked ${result.total} keys across ${state.nodes.join(', ')}`);

  if (result.ok) {
    console.log('OK — every key is on the node the ring assigns; no duplicates.');
  } else {
    console.log(`FAILED — ${result.issues.length} issue(s):`);
    for (const issue of result.issues.slice(0, 20)) {
      console.log(' ', JSON.stringify(issue));
    }
    if (result.issues.length > 20) {
      console.log(`  … and ${result.issues.length - 20} more`);
    }
    process.exitCode = 1;
  }
}
