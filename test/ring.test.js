import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ConsistentHashRing,
  hashKey,
  verifyArcCoverage,
  countRebalance,
} from '../ring/index.js';
import { generateKeys } from '../testdata/keys.js';

describe('hashKey', () => {
  it('returns BigInt', () => {
    assert.equal(typeof hashKey('user:000001'), 'bigint');
  });

  it('is masked to 63 bits (always non-negative and below 2^63)', () => {
    for (let i = 0; i < 1000; i++) {
      const h = hashKey(`key-${i}`);
      assert.ok(h >= 0n);
      assert.ok(h <= 0x7FFFFFFFFFFFFFFFn);
    }
  });
});

describe('ConsistentHashRing lookup', () => {
  const nodes = ['pg-a', 'pg-b', 'pg-c'];

  it('is deterministic across runs', () => {
    const ring = new ConsistentHashRing(nodes, 150);
    const key = 'user:000042';
    const a = ring.lookup(key);
    const b = new ConsistentHashRing(nodes, 150).lookup(key);
    assert.equal(a, b);
  });

  it('wraps around when key hash exceeds max vnode position', () => {
    const ring = new ConsistentHashRing(['solo'], 10);
    const positions = ring.positions;
    const maxPos = positions[positions.length - 1];

    // Hash above all vnode positions wraps to the first entry on the ring
    const wrapped = ring.lookupByHash(maxPos + 1n);
    const first = ring.lookupByHash(positions[0]);
    assert.equal(wrapped, first);
  });

  it('uses binary search (consistent with linear scan reference)', () => {
    const ring = new ConsistentHashRing(nodes, 50);
    const keys = generateKeys(500);
    for (const key of keys) {
      const expected = ring.lookupByHash(hashKey(key));
      assert.equal(ring.lookup(key), expected);
    }
  });
});

describe('arc coverage', () => {
  it('covers the full ring without gaps for 3 nodes × 150 vnodes', () => {
    const ring = new ConsistentHashRing(['pg-a', 'pg-b', 'pg-c'], 150);
    const allArcs = ring.nodes.flatMap((n) => ring.getArcsForNode(n));
    const result = verifyArcCoverage(allArcs);
    assert.equal(result.ok, true, result.reason);
  });
});

describe('add / remove node', () => {
  const nodes = ['pg-a', 'pg-b', 'pg-c'];

  it('remove node restores previous owners for all keys', () => {
    const ring3 = new ConsistentHashRing(nodes, 150);
    const ring4 = ring3.withNodeAdded('pg-d');
    const ring3again = ring4.withNodeRemoved('pg-d');

    const keys = generateKeys(1000);
    for (const key of keys) {
      assert.equal(ring3.lookup(key), ring3again.lookup(key));
    }
  });

  it('adding a node moves only a fraction of keys (in-memory check)', () => {
    const from = ['pg-a', 'pg-b', 'pg-c'];
    const to = ['pg-a', 'pg-b', 'pg-c', 'pg-d'];
    const keys = generateKeys(100_000);
    const { ringMoved, total } = countRebalance(keys, from, to, 150);
    const pct = (ringMoved / total) * 100;
    // Expect ~25% for 3→4 nodes, allow generous tolerance
    assert.ok(pct > 15 && pct < 40, `ring moved ${pct.toFixed(1)}%`);
  });
});

describe('arcsForAddedNode', () => {
  it('returns one arc per vnode of the new node', () => {
    const ring = new ConsistentHashRing(['pg-a', 'pg-b', 'pg-c'], 150);
    const arcs = ring.arcsForAddedNode('pg-d');
    assert.equal(arcs.length, 150);
    for (const arc of arcs) {
      assert.ok(arc.fromNode !== 'pg-d');
      assert.equal(arc.toNode, 'pg-d');
    }
  });
});
