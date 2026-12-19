import { createReadStream, lstatSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { constants, zstdDecompressSync } from 'node:zlib';
import { hash } from './storage.mjs';
import { dayOf, topicOf } from './sessions.mjs';
import { previewOf, requestNote, resultNotes, usageSummary } from './report.mjs';

const directory = path => lstatSync(path,{throwIfNoEntry:false})?.isDirectory();
const filename = /^session(?:\.v(\d+))?\.jsonl(?:\.zstd)?$/;

export async function discover() {
  const override = process.env.TOKEN_ATLAS_DSH_DIR;
  if (override) {
    if (!isAbsolute(override) || !directory(override)) return [];
    const path = resolve(override);
    return [directory(join(path,'sessions')) ? join(path,'sessions') : path];
  }
  // The CLI and DSH NEXT may use separate homes on the same computer.
  const homes = [process.env.DSH_HOME,join(homedir(),'.dsh')];
  const paths = homes.filter(p => p && isAbsolute(p)).map(p => resolve(p,'sessions'));
  return [...new Set(paths.filter(directory))];
}

// DSH appends independent Zstandard frames. Node 22 stops at the first
// frame (often just the session header), and accepts incomplete tails.
// Walk block lengths rather than searching for magic bytes in payloads.
const limit = 64 * 1024 * 1024;
function frameEnd(buf,start) {
  if (start+6 > buf.length) return 0;
  if (buf.readUInt32LE(start) !== 0xfd2fb528) throw new Error('frame');
  const flags = buf[start+4], single = !!(flags & 32);
  const sizes = [single ? 1 : 0,2,4,8];
  let i = start + (single ? 5 : 6) + [0,1,2,4][flags & 3] + sizes[flags >> 6];
  for (;;) {
    if (i+3 > buf.length) return 0;
    const header = buf.readUIntLE(i,3);
    const kind = (header >> 1) & 3, size = header >> 3;
    if (kind === 3 || size > 131072) throw new Error('block');
    i += 3 + (kind === 1 ? 1 : size);
    if (header & 1) return i + (flags & 4 ? 4 : 0);
  }
}

async function* chunks(path) {
  const zipped = path.endsWith('.zstd');
  let tail = Buffer.alloc(0);
  for await (const part of createReadStream(path,{highWaterMark:512*1024})) {
    if (!zipped) { yield part; continue; }
    const buf = tail.length ? Buffer.concat([tail,part]) : part;
    let start = 0;
    while (start < buf.length) {
      const end = frameEnd(buf,start);
      if (!end || end > buf.length) break;
      yield zstdDecompressSync(buf.subarray(start,end),{
        maxOutputLength:limit,params:{[constants.ZSTD_d_windowLogMax]:26}
      });
      start = end;
    }
    tail = buf.subarray(start);
    if (tail.length > limit) throw new Error('oversized');
  }
  if (tail.length) throw new Error('partial');
}

// DSH reports uncached input and cache hits/writes separately. Reasoning
// tokens are already counted in output. A stream can have several usage
// snapshots for one request, so consume only the last one.
function tokensOf(data) {
  const sample = Array.isArray(data.stream)
    ? data.stream.findLast(e => e?.chunk?.type === 'usage')?.chunk.usage : null;
  const u = sample ?? data.usage;
  if (!u) return 0;
  if (Number.isSafeInteger(u.totalTokens) && u.totalTokens >= 0) return u.totalTokens;
  const counts = [u.inputTokens,u.outputTokens,u.cacheReadTokens ?? 0,u.cacheWriteTokens ?? 0];
  if (!counts.every(n => Number.isSafeInteger(n) && n >= 0)) return 0;
  const n = counts.reduce((a,b) => a+b);
  return Number.isSafeInteger(n) ? n : 0;
}

function visibleText(message,role) {
  if (message?.role !== role || !Array.isArray(message.content)) return '';
  if (role === 'user' && message.source?.kind && message.source.kind !== 'user') return '';
  return message.content.filter(b => b?.type === 'text' && typeof b.text === 'string')
    .map(b => b.text).join('\n').slice(0,8000);
}

function topicFor(text) {
  return topicOf(text) || [
    ['写作与润色',/改写|翻译|润色|措辞|语法|写作|文案|文章|文字|邮件|改编/],
    ['命令行操作',/命令行|终端|powershell|shell|cmd|cli\b/i],
    ['模型使用',/模型|DeepSeek|上下文|提示词|token/i],
    ['日常问答',/为什么|怎么|什么|如何|是否|哪个|[?？]/]
  ].find(([,pattern]) => pattern.test(text))?.[0] || '';
}

function project(cwd) {
  const name = typeof cwd === 'string' && cwd.split(/[\\/]/).filter(Boolean).at(-1);
  if (!name || name === basename(homedir()) || /^[A-Za-z]:$|@|[<>]|[\x00-\x1f\u202a-\u202e\u2066-\u2069]|[\w+=-]{32,}|api[_ -]?key|secret|password|(?:sk|ghp)[-_][\w-]{8,}/i.test(name)) return '日常对话';
  return name.slice(0,48);
}

async function parse(path) {
  let id, name, inherited = 0, child = false, seq = -1;
  let question, topic, retry = 0, invalid = false;
  const calls = new Map();
  function event(row) {
    if (!id) {
      if (row?.type !== 'session' || typeof row.id !== 'string' || !row.id) throw new Error('header');
      id = hash(row.id);
      name = project(row.cwd);
      inherited = Number.isSafeInteger(row.inheritedEventCount) ? row.inheritedEventCount : 0;
      child = row.origin === 'subagent' || row.delegationDepth > 0;
      return;
    }
    if (inherited > 0) { inherited--; return; }
    const {type,data} = row;
    if (!data) return;
    if (Number.isSafeInteger(row.seq)) {
      if (row.seq <= seq) return;
      seq = row.seq;
    }
    // Only a tagged end-seed denotes a copied parent prefix. Untagged
    // end-seed events also occur on ordinary session resumes.
    if (type === 'session/end-seed' && data.inherited === true) {
      calls.clear();
      retry = 0;
      question = topic = null;
    } else if (type === 'turn/start') {
      question = topic = null;
    } else if (type === 'llm/retry-started') {
      retry++;
    } else if (type === 'user/message' && !child) {
      const text = visibleText(data,'user');
      if (text) { question = requestNote(text); topic = topicFor(text); }
    } else if (type === 'assistant/message' || type === 'assistant/attempt') {
      const tokens = tokensOf(data);
      if (!tokens) return;
      const day = dayOf(row.time);
      if (!day || row.time == null) { invalid = true; return; }
      const key = Number.isSafeInteger(data.turn) && Number.isSafeInteger(data.step)
        ? 'step:'+data.turn+'/'+data.step+'/'+retry : 'event:'+(data.message?.id || row.seq || calls.size);
      const output = child || data.interrupted ? '' : visibleText(data.message,'assistant');
      const notes = resultNotes(output,question?.kind === '提问');
      if (question) notes.push(question);
      const summary = usageSummary(notes,topic && topic !== '日常问答' ? [topic] : []) ||
        (topic === '日常问答' ? '主要用于日常问答。' : '');
      calls.set(key,{day,tokens,summary});
    }
  }

  const decoder = new TextDecoder();
  let tail = '';
  function line(text) {
    if (!text.trim()) return;
    try { event(JSON.parse(text)); }
    catch (error) { if (!id) throw error; invalid = true; }
  }
  try {
    for await (const chunk of chunks(path)) {
      const parts = (tail+decoder.decode(chunk,{stream:true})).split('\n');
      tail = parts.pop();
      if (tail.length > limit) throw new Error('oversized');
      for (const text of parts) line(text);
    }
    line(tail+decoder.decode());
  } catch (err) {
    if (!id) throw err;
    invalid = true;
  }
  if (!id) throw new Error('header');
  // Keep the short derived phrase and daily totals only. No transcript,
  // reasoning block, tool result, full path or real session ID is cached.
  const days = {};
  for (const {day,tokens,summary} of calls.values()) {
    const d = days[day] ||= {tokens:0,summary:'',weight:0};
    d.tokens += tokens;
    if (summary && tokens >= d.weight) { d.summary = summary; d.weight = tokens; }
  }
  return {id,name,days,invalid};
}

export async function scan(roots,previous={}) {
  const cache = {}, sessions = new Map();
  let errors = 0, changed = false;
  async function visit(path,depth) {
    let entries;
    try { entries = readdirSync(path,{withFileTypes:true}); }
    catch { errors++; return; }
    for (const item of entries) {
      const file = join(path,item.name);
      if (item.isDirectory() && depth < 2) { await visit(file,depth+1); continue; }
      const match = item.isFile() && filename.exec(item.name);
      if (!match) continue;
      const key = hash(file);
      let current = previous[key];
      try {
        const {size,mtimeMs} = lstatSync(file);
        if (!current || current.invalid || current.size !== size || current.mtimeMs !== mtimeMs) {
          current = {...await parse(file),size,mtimeMs,version:Number(match[1] || 0)};
          changed = true;
        }
        if (current.invalid) errors++;
      } catch { errors++; }
      if (!current) continue;
      cache[key] = current;
      const existing = sessions.get(current.id);
      if (!existing || current.version > existing.version ||
          (current.version === existing.version && current.mtimeMs > existing.mtimeMs)) {
        sessions.set(current.id,current);
      }
    }
  }
  for (const root of new Set(roots)) {
    if (!isAbsolute(root)) continue;
    try { if (directory(root)) await visit(root,0); } catch { errors++; }
  }
  const dates = new Map();
  for (const session of sessions.values()) {
    for (const [day,row] of Object.entries(session.days)) {
      if (!dates.has(day)) dates.set(day,new Map());
      const projects = dates.get(day);
      const name = session.name;
      const p = projects.get(name) || {name,tokens:0,summary:'',weight:0};
      p.tokens += row.tokens;
      if (row.weight >= p.weight) { p.summary = row.summary; p.weight = row.weight; }
      projects.set(name,p);
    }
  }
  const days = {};
  for (const [day,projects] of dates) {
    days[day] = [...projects.values()].sort((a,b) => b.tokens-a.tokens)
      .map(({name,tokens,summary}) => ({name,tokens,summary,preview:previewOf(summary)}));
  }
  changed ||= Object.keys(cache).length !== Object.keys(previous).length;
  return {days,cache,errors,files:sessions.size,changed};
}
