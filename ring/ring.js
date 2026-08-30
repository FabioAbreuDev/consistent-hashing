import { hashKey, hashVnode } from './hash.js';

/**
 * Consistent hash ring with virtual nodes.
 * Positions are kept sorted; lookup uses binary search (not linear scan).
 */
export class ConsistentHashRing {
  #nodes;
  #vnodeCount;
  /** @type {{ position: bigint, node: string }[]} */
  #entries;

  constructor(nodes, vnodeCount = 150) {
    this.#nodes = [...nodes];
    this.#vnodeCount = vnodeCount;
    this.#entries = this.#buildEntries(nodes);
  }

  get nodes() {
    return [...this.#nodes];
  }

  get vnodeCount() {
    return this.#vnodeCount;
  }

  /** Sorted positions only (for tests / debugging). */
  get positions() {
    return this.#entries.map((e) => e.position);
  }

  #buildEntries(nodes) {
    const entries = [];
    for (const node of nodes) {
      for (let i = 0; i < this.#vnodeCount; i++) {
        entries.push({ position: hashVnode(node, i), node });
      }
    }
    entries.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
    return entries;
  }

  /** Hash a key to its ring position. */
  hash(key) {
    return hashKey(key);
  }

  /**
   * First vnode with position >= keyHash, wrapping to the first entry.
   * Binary search on the sorted position array.
   */
  lookup(key) {
    const keyHash = typeof key === 'bigint' ? key : hashKey(key);
    return this.lookupByHash(keyHash);
  }

  lookupByHash(keyHash) {
    if (this.#entries.length === 0) {
      throw new Error('ring is empty');
    }
    const idx = this.#binarySearchFirstGte(keyHash);
    return this.#entries[idx].node;
  }

  /** Index of first entry with position >= target (wraps to 0 if none). */
  #binarySearchFirstGte(target) {
    const positions = this.#entries;
    let lo = 0;
    let hi = positions.length - 1;
    let result = -1;

    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (positions[mid].position >= target) {
        result = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }

    return result === -1 ? 0 : result;
  }

  /** Which vnode (position + node) owns this key. */
  lookupVnode(key) {
    const keyHash = typeof key === 'bigint' ? key : hashKey(key);
    const idx = this.#binarySearchFirstGte(keyHash);
    return this.#entries[idx];
  }

  /**
   * Arcs assigned to `node`: for each of its vnodes at position `end`,
   * the arc is (start, end] where start is the predecessor position on the ring.
   */
  getArcsForNode(node) {
    const arcs = [];
    for (let i = 0; i < this.#entries.length; i++) {
      const entry = this.#entries[i];
      if (entry.node !== node) continue;

      const prevIdx = i === 0 ? this.#entries.length - 1 : i - 1;
      const start = this.#entries[prevIdx].position;
      const end = entry.position;

      arcs.push({ start, end, node });
    }
    return arcs;
  }

  /**
   * When adding `newNode`, return the arcs it will assume and the node that
   * currently owns each arc in `this` (old) ring.
   */
  arcsForAddedNode(newNode) {
    const newRing = new ConsistentHashRing([...this.#nodes, newNode], this.#vnodeCount);
    const arcs = newRing.getArcsForNode(newNode);

    return arcs.map((arc) => ({
      start: arc.start,
      end: arc.end,
      toNode: newNode,
      fromNode: this.lookupByHash(arc.end),
    }));
  }

  /**
   * When removing `node`, return arcs that leave the ring and the node that
   * will receive each arc in the ring without `node`.
   */
  arcsForRemovedNode(node) {
    const oldArcs = this.getArcsForNode(node);
    const remaining = this.#nodes.filter((n) => n !== node);
    const newRing = new ConsistentHashRing(remaining, this.#vnodeCount);

    return oldArcs.map((arc) => ({
      start: arc.start,
      end: arc.end,
      fromNode: node,
      toNode: newRing.lookupByHash(arc.end),
    }));
  }

  /** Immutable copy with an additional node. */
  withNodeAdded(node) {
    if (this.#nodes.includes(node)) {
      throw new Error(`node already in ring: ${node}`);
    }
    return new ConsistentHashRing([...this.#nodes, node], this.#vnodeCount);
  }

  /** Immutable copy with a node removed. */
  withNodeRemoved(node) {
    if (!this.#nodes.includes(node)) {
      throw new Error(`node not in ring: ${node}`);
    }
    const remaining = this.#nodes.filter((n) => n !== node);
    if (remaining.length === 0) {
      throw new Error('cannot remove last node');
    }
    return new ConsistentHashRing(remaining, this.#vnodeCount);
  }
}

/**
 * Modulo strategy: hash(key) % nodeCount → node index.
 * Used by bench to contrast with the ring.
 */
export function moduloLookup(key, nodes) {
  const h = hashKey(key);
  const idx = Number(h % BigInt(nodes.length));
  return nodes[idx];
}

/**
 * Count how many keys would move when going from `fromNodes` to `toNodes`
 * under each strategy (in-memory, no Postgres).
 */
export function countRebalance(keys, fromNodes, toNodes, vnodeCount = 150) {
  const oldRing = new ConsistentHashRing(fromNodes, vnodeCount);
  const newRing = new ConsistentHashRing(toNodes, vnodeCount);

  let moduloMoved = 0;
  let ringMoved = 0;

  for (const key of keys) {
    const oldMod = moduloLookup(key, fromNodes);
    const newMod = moduloLookup(key, toNodes);
    if (oldMod !== newMod) moduloMoved++;

    const oldRingNode = oldRing.lookup(key);
    const newRingNode = newRing.lookup(key);
    if (oldRingNode !== newRingNode) ringMoved++;
  }

  return { moduloMoved, ringMoved, total: keys.length };
}

/**
 * Per-node key counts for a set of keys (for distribution bench).
 */
export function countByNode(keys, nodes, vnodeCount) {
  const ring = new ConsistentHashRing(nodes, vnodeCount);
  const counts = Object.fromEntries(nodes.map((n) => [n, 0]));
  for (const key of keys) {
    counts[ring.lookup(key)]++;
  }
  return counts;
}

/**
 * Verify arcs cover the entire ring without gaps or overlaps.
 * Each arc (start, end] partitions the 63-bit space.
 */
export function verifyArcCoverage(arcs) {
  if (arcs.length === 0) return { ok: true };

  // Sort arcs by end position
  const sorted = [...arcs].sort((a, b) =>
    a.end < b.end ? -1 : a.end > b.end ? 1 : 0,
  );

  for (let i = 0; i < sorted.length; i++) {
    const arc = sorted[i];
    const expectedStart = i === 0
      ? sorted[sorted.length - 1].end
      : sorted[i - 1].end;
    if (arc.start !== expectedStart) {
      return { ok: false, reason: `gap/overlap at arc ending ${arc.end}` };
    }
  }
  return { ok: true };
}
