import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const home = resolve(process.env.CODEX_HOME || join(homedir(), '.codex'));
export const hash = value => createHash('sha256').update(value).digest('hex').slice(0, 24);
const dir = join(root, '.local', hash(home));

export function load(key, fallback = null) {
  try {
    return JSON.parse(readFileSync(join(dir, key + '.json'), 'utf8'));
  } catch { return fallback; }
}

export function save(key, value) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, key + '.json');
  const tmp = file + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
  renameSync(tmp, file);
}
