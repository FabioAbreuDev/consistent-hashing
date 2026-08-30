/** Connection settings per Postgres instance (all nodes, active or not). */

export const NODE_CONFIG = {
  'pg-a': { host: 'localhost', port: 5433, user: 'ch', password: 'ch', database: 'ch' },
  'pg-b': { host: 'localhost', port: 5434, user: 'ch', password: 'ch', database: 'ch' },
  'pg-c': { host: 'localhost', port: 5435, user: 'ch', password: 'ch', database: 'ch' },
  'pg-d': { host: 'localhost', port: 5436, user: 'ch', password: 'ch', database: 'ch' },
};

export const ALL_NODES = Object.keys(NODE_CONFIG);

export function getNodeConfig(node) {
  const cfg = NODE_CONFIG[node];
  if (!cfg) throw new Error(`unknown node: ${node}`);
  return cfg;
}
