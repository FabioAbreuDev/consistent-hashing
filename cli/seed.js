import { loadRingState } from '../store/state.js';
import { ConsistentHashRing } from '../ring/ring.js';
import { generateKeys } from '../testdata/keys.js';
import { put, countAll } from '../store/kv.js';

export async function cmdSeed(args) {
  const count = Number(args.values.count ?? 100_000);
  if (!Number.isFinite(count) || count < 1) {
    throw new Error('--count must be a positive number');
  }

  const state = await loadRingState();
  const ring = new ConsistentHashRing(state.nodes, state.vnodeCount);
  const keys = generateKeys(count);

  const byNode = Object.fromEntries(state.nodes.map((n) => [n, 0]));

  console.log(`Seeding ${count} keys across ${state.nodes.join(', ')}…`);

  for (const key of keys) {
    const node = ring.lookup(key);
    await put(node, key, `value-for-${key}`);
    byNode[node]++;
  }

  console.log('Done.');
  for (const node of state.nodes) {
    const dbCount = await countAll(node);
    console.log(`  ${node}: ${dbCount} keys (seeded ${byNode[node]})`);
  }
}
