import pg from 'pg';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const STATE_PATH = join(__dirname, '..', 'ring-state.json');

const DEFAULT_STATE = {
  nodes: ['pg-a', 'pg-b', 'pg-c'],
  vnodeCount: 150,
};

export async function loadRingState() {
  try {
    const raw = await readFile(STATE_PATH, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') {
      await saveRingState(DEFAULT_STATE);
      return { ...DEFAULT_STATE };
    }
    throw err;
  }
}

export async function saveRingState(state) {
  await writeFile(STATE_PATH, JSON.stringify(state, null, 2) + '\n');
}

export { pg };
