import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { addUsage, calendar, localDir, projectName, total } from './agent-usage.mjs';
import { hash } from './storage.mjs';

export async function discover() {
  const custom = process.env.TOKEN_ATLAS_KIMI_DIR;
  const dir = custom || process.env.KIMI_SHARE_DIR || join(homedir(),'.kimi');
  if (!await localDir(dir)) return [];
  const sessions = join(dir,'sessions');
  if (await localDir(sessions)) return [resolve(sessions)];
  return custom && basename(dir) !== '.kimi' ? [resolve(dir)] : [];
}

// Kimi names each project directory after the MD5 of its exact work path.
async function projectNames(root) {
  const names = new Map();
  if (basename(root) !== 'sessions') return names;
  const file = join(dirname(root),'kimi.json');
  try {
    if (!(await lstat(file)).isFile()) return names;
    for (const dir of JSON.parse(await readFile(file,'utf8')).work_dirs) {
      if (typeof dir?.path !== 'string') continue;
      names.set(createHash('md5').update(dir.path).digest('hex'), projectName(dir.path));
    }
  } catch { /* The index is optional. Usage remains readable without it. */ }
  return names;
}

function userText(input) {
  if (typeof input === 'string') return input.slice(0,8000);
  if (!Array.isArray(input)) return '';
  return input.filter(p => p?.type === 'text' && typeof p.text === 'string')
    .map(p => p.text.slice(0,8000)).join('\n').slice(0,8000);
}

async function readWire(path, name, stamp) {
  const record = {stamp,groups:{}};
  const stream = createReadStream(path,{highWaterMark:256*1024});
  const lines = createInterface({input:stream,crlfDelay:Infinity});
  let prompt = '', response = '', partial = false;
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      if (partial) record.bad = true;
      partial = false;
      let entry;
      try { entry = JSON.parse(line); }
      catch { partial = true; continue; } // The active session can end mid-line.
      const message = entry?.message;
      const payload = message?.payload;
      if (!payload) continue;
      if (message.type === 'TurnBegin') {
        prompt = userText(payload.user_input);
        response = '';
      } else if (message.type === 'StepBegin') response = '';
      else if (message.type === 'TextPart' && typeof payload.text === 'string') {
        response = (response + payload.text).slice(0,8000);
      }
      const nested = message.type === 'SubagentEvent';
      const event = nested ? payload.event : message;
      if (event?.type !== 'StatusUpdate') continue;
      // context_tokens is a snapshot of the prompt window, not step usage.
      const usage = event.payload?.token_usage;
      if (!usage) continue;
      const tokens = total([usage.input_other, usage.output, usage.input_cache_read, usage.input_cache_creation]);
      const time = typeof entry.timestamp === 'number' ? entry.timestamp * 1000 : Date.parse(entry.timestamp);
      // Forks copy earlier wire events. Older providers omit message_id.
      const id = event.payload.message_id;
      addUsage(record, typeof id === 'string' && id ? id : line, time, name, tokens,
        nested ? '' : prompt, nested ? '' : response);
      if (!nested) response = '';
    }
  } finally { stream.destroy(); }
  return record;
}

export async function scan(roots, previous = {}) {
  const cache = {};
  let errors = 0, hasSessions = false;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  async function visit(dir, depth, names, name = '日常对话') {
    let entries;
    try { entries = await readdir(dir,{withFileTypes:true}); }
    catch { errors++; return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const path = join(dir,entry.name);
      if (entry.isDirectory() && depth < 2 && !/^(?:auth|credentials?|secrets?|tokens?|settings|plugins|cache|logs)$/i.test(entry.name)) {
        const project = depth === 0 && names.get(entry.name.slice(-32));
        await visit(path,depth+1,names,project || name);
      }
      if (!entry.isFile()) continue;
      if (entry.name === 'context.jsonl') hasSessions = true;
      if (entry.name !== 'wire.jsonl') continue;
      hasSessions = true;
      const key = hash('kimi-1/' + zone + '/' + path + '/' + name);
      const old = previous[key];
      try {
        const stat = await lstat(path);
        if (!stat.isFile()) continue;
        const stamp = [stat.size,stat.mtimeMs].join('/');
        cache[key] = old?.stamp === stamp ? old : await readWire(path,name,stamp);
      } catch {
        errors++;
        if (old) cache[key] = old;
      }
    }
  }
  for (const root of new Set(roots)) {
    if (!await localDir(root)) { errors++; continue; }
    await visit(resolve(root),0,await projectNames(root));
  }
  return calendar(cache,previous,errors,hasSessions ? 'noUsage' : undefined);
}
