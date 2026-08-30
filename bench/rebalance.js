import { countRebalance } from '../ring/ring.js';
import { generateKeys } from '../testdata/keys.js';

export function runRebalanceBench() {
  const from = ['pg-a', 'pg-b', 'pg-c'];
  const to = ['pg-a', 'pg-b', 'pg-c', 'pg-d'];
  const keys = generateKeys(100_000);
  const { moduloMoved, ringMoved, total } = countRebalance(keys, from, to, 150);

  const rows = [
    {
      strategy: 'modulo (hash % N)',
      moved: moduloMoved,
      pct: (moduloMoved / total * 100).toFixed(1),
    },
    {
      strategy: 'anel (150 vnodes)',
      moved: ringMoved,
      pct: (ringMoved / total * 100).toFixed(1),
    },
  ];

  console.log('bench rebalance — 100.000 chaves, 3 → 4 nós (in-memory)\n');
  console.log('estratégia              chaves movidas    %');
  console.log('──────────────────────  ────────────────  ─────');
  for (const r of rows) {
    console.log(
      `${r.strategy.padEnd(22)}  ${String(r.moved).padStart(14)}  ${r.pct.padStart(5)}%`,
    );
  }
}
