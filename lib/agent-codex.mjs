import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { home, load } from './storage.mjs';
import { selectedProfile } from './profiles.mjs';
import { lastAccount } from './account.mjs';
import { inventory, indexKey, localScopes, parseFile, summarize } from './sessions.mjs';

// Respect a previous local binding without calling Codex or reading its auth file.
export function binding() {
  const key = lastAccount(selectedProfile()).key;
  return key && load('binding-' + key) || null;
}
export async function discover() {
  return ['sessions','archived_sessions'].some(n => existsSync(join(home,n))) ? [home] : [];
}
export async function scan([dir], previous = {}) {
  const scope = binding();
  const same = previous.scope === scope;
  const old = same ? previous.entries : scope ? load(indexKey(scope),{}) : {};
  const entries = {}, groups = new Map();
  let errors = 0, changed = !same, files = 0;
  for (const file of inventory(dir)) {
    const prior = old?.[file.id];
    let item;
    try {
      item = await parseFile(file,prior,scope || localScopes);
      if (item.bad && !item.skip) errors++;
    } catch {
      errors++;
      item = prior;
    }
    if (!item) continue;
    entries[file.id] = item;
    if (item !== prior) changed = true;
    if (item.skip || !item.project) continue;
    files++;
    const group = item.scope || 'legacy';
    if (!groups.has(group)) groups.set(group,[]);
    groups.get(group).push(item.scope ? item : {...item,scope:group});
  }
  if (same && Object.keys(old).length !== Object.keys(entries).length) changed = true;
  const workspaces = [...groups].map(([key,rows]) => {
    const days = summarize(rows,key);
    return {key,days,latest:Object.keys(days).sort().at(-1) || '',files:rows.length};
  }).sort((a,b) => b.latest.localeCompare(a.latest));
  return {days:workspaces[0]?.days || {},workspaces,files,errors,cache:{entries,scope},changed};
}
