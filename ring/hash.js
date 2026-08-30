import { createHash } from 'node:crypto';

// Mask to 63 bits: Postgres BIGINT is signed; a full 64-bit value can go
// negative and break range comparisons in migration queries.
const MASK_63 = 0x7FFFFFFFFFFFFFFFn;

/**
 * SHA-1 of key → first 8 bytes as big-endian BigInt, masked to 63 bits.
 * Must use BigInt throughout the ring: Number only has 53 bits of integer
 * precision, so 63-bit hashes collide and sort incorrectly.
 */
export function hashKey(key) {
  const buf = createHash('sha1').update(key).digest();
  return buf.readBigUInt64BE(0) & MASK_63;
}

/** Virtual node position: hash("nodeName#replicaIndex"). */
export function hashVnode(node, replicaIndex) {
  return hashKey(`${node}#${replicaIndex}`);
}

export { MASK_63 };
