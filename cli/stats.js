import { loadRingState } from '../store/state.js';
import { countAll, countAcrossNodes } from '../store/kv.js';

export async function cmdStats() {
  const state = await loadRingState();
  const total = await countAcrossNodes(state.nodes);
  const ideal = total / BigInt(state.nodes.length);

  console.log(`Ring nodes: ${state.nodes.join(', ')} (${state.vnodeCount} vnodes each)`);
  console.log(`Total keys: ${total}`);
  console.log(`Ideal per node: ${Number(ideal).toFixed(0)}`);
  console.log('');

  const rows = [];
  for (const node of state.nodes) {
    const n = await countAll(node);
    const pct = total > 0n ? (Number(n) / Number(total) * 100).toFixed(2) : '0.00';
    const deviation = ideal > 0n
      ? ((Number(n) - Number(ideal)) / Number(ideal) * 100).toFixed(2)
      : '0.00';
    rows.push({ node, count: n, pct, deviation });
  }

  const maxDev = Math.max(...rows.map((r) => Math.abs(Number(r.deviation))));

  console.log('node     keys        %       dev from ideal');
  console.log('───────  ──────────  ──────  ──────────────');
  for (const r of rows) {
    const sign = Number(r.deviation) >= 0 ? '+' : '';
    console.log(
      `${r.node.padEnd(7)}  ${String(r.count).padStart(10)}  ${r.pct.padStart(5)}%  ${sign}${r.deviation}%`,
    );
  }
  console.log('');
  console.log(`Max deviation from ideal: ${maxDev.toFixed(2)}%`);
}
