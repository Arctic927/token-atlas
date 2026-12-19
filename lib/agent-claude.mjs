import { createReadStream } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, parse, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { dayOf, topicOf } from './sessions.mjs';
import { previewOf, requestNote, resultNotes, usageSummary } from './report.mjs';
import { hash } from './storage.mjs';

const isDir = path => lstat(path).then(s => s.isDirectory(), () => false);
const desktopNames = ['claude-code-sessions', 'local-agent-mode-sessions'];
const allowed = path => typeof path === 'string' && isAbsolute(path) &&
  !/^[\\/]{2}/.test(path) && resolve(path) !== parse(path).root && resolve(path) !== homedir();
const skipDir = /^(?:auth|credentials?|secrets?|tokens?|settings|cookies?|plugins?|node_modules|logs?|history|cache|tool-results|file-history)$/i;
const skipFile = /(?:^|[._-])(?:auth|credentials?|secrets?|tokens?|settings|cookies?|history|logs?)(?:[._-]|$)/i;

// Only descend into known session roots, never into an entire Desktop profile.
export async function discover() {
  const env = process.env;
  const custom = env.TOKEN_ATLAS_CLAUDE_DIR;
  if (custom) {
    if (!allowed(custom) || !(await isDir(custom))) return [];
    const projects = join(custom, 'projects');
    if (await isDir(projects)) return [projects];
    const desktop = [];
    for (const name of desktopNames) if (await isDir(join(custom,name))) desktop.push(join(custom,name));
    if (desktop.length) return desktop;
    return /^\.claude$/i.test(basename(custom)) ? [] : [resolve(custom)];
  }
  const config = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  const paths = [];
  if (allowed(config)) paths.push(join(config, 'projects'));
  const desktop = [];
  if (process.platform === 'win32') {
    if (env.APPDATA) desktop.push(join(env.APPDATA, 'Claude'));
    if (env.LOCALAPPDATA) {
      for (const folder of ['Claude-Data', 'Packages']) {
        const base = join(env.LOCALAPPDATA, folder);
        const entries = await readdir(base, { withFileTypes:true }).catch(() => []);
        for (const entry of entries) {
          if (!entry.isDirectory() || !/^(?:Claude|Anthropic)[_.-]/i.test(entry.name)) continue;
          const app = join(base, entry.name);
          desktop.push(folder === 'Packages' ? join(app, 'LocalCache', 'Roaming', 'Claude') : app);
        }
      }
    }
  } else if (process.platform === 'darwin') {
    desktop.push(join(homedir(), 'Library', 'Application Support', 'Claude'));
  } else desktop.push(join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'Claude'));
  for (const base of desktop) for (const name of desktopNames) paths.push(join(base, name));
  const roots = [];
  for (const path of new Set(paths)) if (allowed(path) && await isDir(path)) roots.push(path);
  return roots;
}

function projectName(cwd) {
  const last = cwd.split(/[\\/]/).filter(Boolean).pop()?.trim();
  if (!last || last === basename(homedir()) ||
      /[<>:@\x00-\x1f\u202a-\u202e\u2066-\u2069]|[\w=-]{32,}|^(?:Desktop|Documents|Users)$/i.test(last) ||
      /(?:^|[\\/])(?:Users|home)[\\/][^\\/]+[\\/]*$/i.test(cwd)) return '日常对话';
  return last.slice(0,48);
}

// Anthropic counts uncached input, cache writes and cache reads separately.
// The TTL breakdown is a fallback for writes, never a fifth counter.
function counters(usage) {
  if (!['input_tokens','output_tokens','cache_read_input_tokens','cache_creation_input_tokens','cache_creation']
    .some(k => usage[k] != null)) return null;
  const writes = usage.cache_creation_input_tokens ??
    ((usage.cache_creation?.ephemeral_5m_input_tokens ?? 0) + (usage.cache_creation?.ephemeral_1h_input_tokens ?? 0));
  const parts = [usage.input_tokens ?? 0, usage.output_tokens ?? 0, usage.cache_read_input_tokens ?? 0, writes];
  if (parts.some(n => !Number.isSafeInteger(n) || n < 0)) return null;
  return parts;
}

function textOf(content) {
  if (typeof content === 'string') return content.slice(0,8000);
  if (!Array.isArray(content)) return '';
  return content.filter(b => b?.type === 'text' && typeof b.text === 'string')
    .map(b => b.text.slice(0,8000)).join('\n').slice(0,8000);
}
function summaryFor(request, response) {
  const notes = resultNotes(response, request.note?.kind === '提问');
  if (request.note) notes.push(request.note);
  const summary = usageSummary(notes);
  if (summary) return { summary, rank:summary.startsWith('讨论了如何') ? 2 : 3 };
  const topic = request.topic || topicOf(response);
  return { summary: topic ? usageSummary(notes,[topic]) : '', rank: topic ? 1 : 0 };
}

function collect(record, entry, context, line) {
  const message = entry?.message;
  if (!message || (message.role && message.role !== entry.type)) return;
  if (typeof entry.cwd === 'string') context.project = projectName(entry.cwd);
  const internal = entry.isMeta || entry.isSidechain || entry.agentId || entry.isCompactSummary;
  if (entry.type === 'user') {
    if (internal) return;
    const text = textOf(message.content);
    if (!text || /^\s*(?:<|This session is being continued)/i.test(text)) return;
    context.request = { note:requestNote(text), topic:topicOf(text) };
    return;
  }
  if (entry.type !== 'assistant' || typeof message.usage !== 'object' || !message.usage) return;
  const time = typeof entry.timestamp === 'string' ? Date.parse(entry.timestamp) : NaN;
  if (!Number.isFinite(time)) return;
  const counts = counters(message.usage);
  if (!counts) { record.bad=true; return; }
  record.recognized=true;
  if (entry.isApiErrorMessage || message.model === '<synthetic>' || !counts.some(Boolean)) return;
  const day=dayOf(time), name=context.project || '日常对话';
  const key = day + '/' + name;
  const group = record.groups[key] ||= { day, name, requests:[], rank:0, summary:'' };
  const id = message.id || entry.requestId || entry.uuid || line;
  group.requests.push([hash(String(id)),time,...counts]);
  if (internal) return;
  const text = textOf(message.content);
  if (!text && !context.request) return;
  const note = summaryFor(context.request || {}, text);
  if (note.rank >= group.rank) Object.assign(group,note);
  if (message.stop_reason === 'end_turn') context.request=null;
}

async function readFile(path, stat) {
  const record = { size:stat.size, modified:stat.mtimeMs, groups:{}, recognized:false };
  const input = createReadStream(path, { highWaterMark:256*1024 });
  const lines = createInterface({ input, crlfDelay:Infinity });
  const context = {};
  let partial = false;
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      if (partial) record.bad = true;
      partial = false;
      let entry;
      try { entry=JSON.parse(line); }
      catch { partial=true; continue; } // the last line may still be in flight
      collect(record, entry, context, line);
    }
  } finally { input.destroy(); }
  return record;
}

// Claude can write several blocks with the same cumulative message counters.
// A fork may also copy a request from an older transcript. Keep one high-water
// mark per counter, and attribute it to the first occurrence across all files.
function aggregate(cache) {
  const requests = new Map();
  for (const file of Object.values(cache)) for (const group of Object.values(file.groups)) {
    for (const [key,time,...counts] of group.requests) {
      const previous=requests.get(key);
      if (!previous) { requests.set(key,{group,time,counts}); continue; }
      for (let i=0;i<counts.length;i++) previous.counts[i] = Math.max(previous.counts[i],counts[i]);
      if (time < previous.time || time === previous.time && group.rank > previous.group.rank) {
        previous.group=group;
        previous.time=time;
      }
    }
  }
  const totals = new Map(), days = {};
  for (const {group,counts} of requests.values()) {
    const {day,name,rank,summary} = group;
    const key = day + '/' + name;
    const row=totals.get(key) || {day,name,tokens:0,rank:0,summary:''};
    const sum=counts.reduce((n,x) => n+x,row.tokens);
    if (!Number.isSafeInteger(sum)) continue;
    row.tokens=sum;
    if (rank >= row.rank) Object.assign(row,{summary,rank});
    totals.set(key,row);
  }
  for (const {day,name,tokens,summary} of totals.values()) {
    (days[day] ||= []).push({name,tokens,summary,preview:previewOf(summary)});
  }
  for (const list of Object.values(days)) list.sort((a,b) => b.tokens-a.tokens);
  return days;
}

export async function scan(roots, previous = {}) {
  const cache = {};
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let errors = 0, files = 0, changed = false;
  async function visit(dir, depth) {
    let rows;
    try { rows = await readdir(dir,{withFileTypes:true}); }
    catch { errors++; return; }
    for (const entry of rows) {
      if (entry.name.startsWith('.')) continue;
      const path = join(dir,entry.name);
      if (entry.isDirectory() && !skipDir.test(entry.name) && depth < 6) await visit(path, depth+1);
      if (!entry.isFile() || !/\.jsonl$/i.test(entry.name) || skipFile.test(entry.name)) continue;
      const key = hash('claude-1/' + zone + '/' + path);
      if (cache[key]) continue;
      const old = previous[key];
      try {
        const stat = await lstat(path);
        if (!stat.isFile()) continue;
        cache[key] = old && old.size === stat.size && old.modified === stat.mtimeMs ?
          old : await readFile(path,stat);
        if (cache[key].bad) errors++;
      } catch {
        errors++;
        if (old) cache[key]=old;
      }
      if (cache[key] !== old) changed=true;
      if (cache[key]?.recognized) files++;
    }
  }
  for (const root of new Set(roots)) {
    if (!allowed(root) || !(await isDir(root))) { errors++; continue; }
    await visit(resolve(root),0);
  }
  changed ||= Object.keys(cache).length !== Object.keys(previous).length;
  return {days:aggregate(cache),cache,errors,files,changed};
}
