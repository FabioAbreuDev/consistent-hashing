import { loadRingState } from '../store/state.js';
import { ConsistentHashRing } from '../ring/ring.js';
import { hashKey } from '../ring/hash.js';
import { put, get as kvGet } from '../store/kv.js';

export async function cmdGet(key) {
  const state = await loadRingState();
  const ring = new ConsistentHashRing(state.nodes, state.vnodeCount);
  const keyHash = hashKey(key);
  const vnode = ring.lookupVnode(key);
  const node = ring.lookup(key);

  console.log(`key:      ${key}`);
  console.log(`key_hash: ${keyHash}`);
  console.log(`vnode:    ${vnode.node} @ ${vnode.position}`);
  console.log(`node:     ${node}`);

  const row = await kvGet(node, key);
  if (row) {
    console.log(`value:    ${row.value}`);
  } else {
    console.log('value:    (not found on assigned node)');
  }
}

export async function cmdPut(key, value) {
  const state = await loadRingState();
  const ring = new ConsistentHashRing(state.nodes, state.vnodeCount);
  const keyHash = hashKey(key);
  const vnode = ring.lookupVnode(key);
  const node = ring.lookup(key);

  await put(node, key, value);

  console.log(`key:      ${key}`);
  console.log(`key_hash: ${keyHash}`);
  console.log(`vnode:    ${vnode.node} @ ${vnode.position}`);
  console.log(`node:     ${node} (written)`);
}
