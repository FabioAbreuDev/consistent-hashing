#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { closeAllPools } from '../store/pool.js';
import { cmdSeed } from './seed.js';
import { cmdGet, cmdPut } from './kv-ops.js';
import { cmdStats } from './stats.js';
import { cmdPlanAdd } from './plan-add.js';
import { cmdAddNode } from './add-node.js';
import { cmdPlanRemove, cmdRemoveNode } from './remove-node.js';
import { cmdVerify } from './verify.js';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    count: { type: 'string' },
    verbose: { type: 'boolean', default: false },
  },
});

const [command, ...rest] = positionals;

async function main() {
  switch (command) {
    case 'seed':
      await cmdSeed({ values });
      break;
    case 'get':
      if (!rest[0]) throw new Error('usage: get <key>');
      await cmdGet(rest[0]);
      break;
    case 'put':
      if (!rest[0] || rest[1] === undefined) throw new Error('usage: put <key> <value>');
      await cmdPut(rest[0], rest.slice(1).join(' '));
      break;
    case 'stats':
      await cmdStats();
      break;
    case 'plan-add':
      if (!rest[0]) throw new Error('usage: plan-add <node> [--verbose]');
      await cmdPlanAdd(rest[0], { values });
      break;
    case 'add-node':
      if (!rest[0]) throw new Error('usage: add-node <node>');
      await cmdAddNode(rest[0]);
      break;
    case 'plan-remove':
      if (!rest[0]) throw new Error('usage: plan-remove <node> [--verbose]');
      await cmdPlanRemove(rest[0], { values });
      break;
    case 'remove-node':
      if (!rest[0]) throw new Error('usage: remove-node <node>');
      await cmdRemoveNode(rest[0]);
      break;
    case 'verify':
      await cmdVerify();
      break;
    default:
      console.log(`Usage: node cli/index.js <command>

Commands:
  seed [--count N]       Populate keys (default 100000)
  get <key>              Look up key placement
  put <key> <value>      Write key to assigned node
  stats                  Key counts per node
  plan-add <node>        Show migration plan (add node)
  add-node <node>        Execute add-node migration
  plan-remove <node>     Show migration plan (remove node)
  remove-node <node>     Execute remove-node migration
  verify                 Check all keys match ring assignment
`);
      process.exitCode = command ? 1 : 0;
  }
}

main()
  .catch((err) => {
    console.error(err.message ?? err);
    process.exitCode = 1;
  })
  .finally(() => closeAllPools());
