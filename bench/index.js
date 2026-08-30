import { runRebalanceBench } from './rebalance.js';
import { runDistributionBench } from './distribution.js';

const [command] = process.argv.slice(2);

switch (command) {
  case 'rebalance':
    runRebalanceBench();
    break;
  case 'distribution':
    runDistributionBench();
    break;
  default:
    console.log(`Usage: node bench/index.js <rebalance|distribution>`);
    process.exitCode = command ? 1 : 0;
}
