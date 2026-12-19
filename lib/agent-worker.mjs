import { parentPort, workerData } from 'node:worker_threads';
import { hash, load, save } from './storage.mjs';

import { agentNames } from './agent-catalog.mjs';

// Only send the aggregated calendar back across the worker boundary.
async function read(id) {
  if (typeof id !== 'string' || !Object.hasOwn(agentNames,id)) throw new Error('invalid agent');
  const source = await import('./agent-' + id + '.mjs');
  const roots = await source.discover();
  if (!roots.length) return {problem:'missing'};
  const key = 'agent-index-v1-' + id;
  const signature = hash(JSON.stringify([roots, Intl.DateTimeFormat().resolvedOptions().timeZone]));
  const prior = load(key);
  const reuse = prior?.signature === signature;
  const result = await source.scan(roots,reuse && prior.data || {});
  if (!result.files) return {problem:result.problem || (result.errors ? 'unreadable' : 'empty')};
  if (result.cache && (!reuse || result.changed !== false)) save(key,{signature,data:result.cache});
  const {days,workspaces,errors,files} = result;
  return {days:workspaces ? undefined : days,workspaces,errors,files};
}

if (parentPort && workerData?.agent) {
  try { parentPort.postMessage(await read(workerData.agent)); }
  catch (err) {
    parentPort.postMessage({problem:['EACCES','EPERM'].includes(err.code) ? 'denied' :
      err.code === 'ENOSPC' ? 'disk' : 'unreadable'});
  }
}
