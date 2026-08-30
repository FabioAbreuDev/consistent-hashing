import { countByNode } from '../ring/ring.js';
import { generateKeys } from '../testdata/keys.js';

const NODES = ['pg-a', 'pg-b', 'pg-c', 'pg-d'];
const KEY_COUNT = 100_000;

function maxDeviation(counts) {
  const values = Object.values(counts);
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  let maxDev = 0;
  for (const v of values) {
    const dev = Math.abs(v - avg) / avg * 100;
    if (dev > maxDev) maxDev = dev;
  }
  return maxDev;
}

export function runDistributionBench() {
  const keys = generateKeys(KEY_COUNT);

  console.log(`bench distribution — ${KEY_COUNT.toLocaleString('pt-BR')} chaves, 4 nós\n`);

  for (const vnodes of [1, 10, 150]) {
    const counts = countByNode(keys, NODES, vnodes);
    const dev = maxDeviation(counts);

    console.log(`${vnodes} vnode(s) por nó:`);
    for (const node of NODES) {
      const n = counts[node];
      const pct = (n / KEY_COUNT * 100).toFixed(2);
      console.log(`  ${node}: ${String(n).padStart(6)} (${pct}%)`);
    }
    console.log(`  desvio máximo vs média: ${dev.toFixed(2)}%`);
    console.log('');
  }
}
