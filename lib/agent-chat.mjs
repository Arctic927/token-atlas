// Shared reader for the local project/chats layouts of Gemini CLI and Qwen Code.
import { createReadStream } from 'node:fs';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { addUsage, calendar, localDir, projectName, total } from './agent-usage.mjs';
import { hash } from './storage.mjs';

const skip = /^(?:auth|credentials?|secrets?|tokens?|settings|cookies?|history|logs?|cache|tool-results|node_modules)(?:\.|$)/i;

export async function discoverChats(custom, base, folder) {
  const root = custom || base;
  if (!await localDir(root)) return [];
  const projects = resolve(root,folder);
  if (await localDir(projects)) return [projects];
  return custom ? [resolve(root)] : [];
}

// Both schemas report a per-response total. Cached tokens are already in input.
export function tokenCount(count,input,output,thoughts = 0,tool = 0) {
  if (count != null && count !== 0) return total([count]) || 0;
  if (input == null || output == null) return 0;
  return total([input,output,thoughts,tool]) || 0;
}

function visibleText(parts) {
  if (typeof parts === 'string') return parts.slice(0,8000);
  if (!Array.isArray(parts)) return '';
  let text = '';
  for (const part of parts) {
    if (part?.thought || part?.functionCall || part?.functionResponse) continue;
    const value = typeof part === 'string' ? part : part?.text;
    if (typeof value === 'string') text += value.slice(0,8000) + '\n';
    if (text.length >= 8000) break;
  }
  return text.slice(0,8000);
}

function collect(file, context, msg) {
  file.recognized = true;
  if (typeof msg.cwd === 'string') context.project = projectName(msg.cwd);
  if (msg.user) {
    if (!msg.internal) context.prompt = visibleText(msg.content);
    return;
  }
  if (!msg.tokens) return;
  const time = typeof msg.timestamp === 'string' ? Date.parse(msg.timestamp) : NaN;
  const id = msg.id || JSON.stringify([msg.timestamp,msg.content,msg.tokens]);
  addUsage(file,String(id),time,context.project,msg.tokens,
    msg.internal ? '' : context.prompt,msg.internal ? '' : visibleText(msg.content));
}

async function readChat(path,stat,source,project,internal) {
  const file = {size:stat.size,modified:stat.mtimeMs,groups:{},recognized:false};
  const context = {project:projectName(project),internal};
  const add = msg => collect(file,context,msg);
  if (path.endsWith('.json')) {
    // Legacy Gemini snapshots have to fit in memory. Current logs are streamed.
    if (stat.size > 128 * 1024 * 1024) throw new Error('Oversized chat snapshot');
    source.visit(JSON.parse(await readFile(path,'utf8')),context,add);
  } else {
    const input = createReadStream(path,{highWaterMark:256*1024});
    const lines = createInterface({input,crlfDelay:Infinity});
    let partial = false;
    try {
      for await (const line of lines) {
        if (!line.trim()) continue;
        if (partial) file.bad = true;
        let record;
        try { record = JSON.parse(line); }
        catch { partial = true; continue; } // A final row can still be in flight.
        partial = false;
        source.visit(record,context,add);
      }
    } finally { input.destroy(); }
  }
  // A checkpoint or tool update can re-append the same ID within a file.
  // The latest recorded counters replace earlier revisions.
  for (const group of Object.values(file.groups)) group.events = [...new Map(group.events)];
  return file;
}

export async function scanChats(roots,previous = {},source) {
  const cache = {};
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let errors = 0;
  async function entries(dir) {
    try { return await readdir(dir,{withFileTypes:true}); }
    catch { errors++; return []; }
  }
  async function chats(dir,project,child = false) {
    for (const entry of await entries(dir)) {
      if (entry.name.startsWith('.') || skip.test(entry.name)) continue;
      const path = join(dir,entry.name);
      if (entry.isDirectory() && !child && source.subdir.test(entry.name)) {
        await chats(path,project,true);
      }
      if (!entry.isFile() || !source.accept(entry.name,child)) continue;
      const key = hash([source.id,zone,project,path].join('\n'));
      if (cache[key]) continue;
      const old = previous[key];
      try {
        const stat = await lstat(path);
        if (!stat.isFile()) continue;
        cache[key] = old && old.size === stat.size && old.modified === stat.mtimeMs ?
          old : await readChat(path,stat,source,project,child && source.subagents);
      } catch {
        errors++;
        if (old) cache[key] = old;
      }
    }
  }
  for (const root of new Set(roots)) {
    if (!await localDir(root)) { errors++; continue; }
    const dir = resolve(root);
    if (basename(dir) === 'chats') await chats(dir,await source.project(dirname(dir)));
    else if (basename(dir) !== source.folder && await localDir(join(dir,'chats'))) {
      await chats(join(dir,'chats'),await source.project(dir));
    } else for (const entry of await entries(dir)) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const project = join(dir,entry.name), path = join(project,'chats');
      if (await localDir(path)) await chats(path,await source.project(project));
    }
  }
  // Prefer the newest transcript when a snapshot and its migration coexist.
  const files = Object.entries(cache).sort(([,a],[,b]) => b.modified-a.modified);
  const problem = files.some(([,record]) => record.recognized) ? 'noUsage' : files.length ? 'unsupported' : null;
  return calendar(Object.fromEntries(files),previous,errors,problem);
}
