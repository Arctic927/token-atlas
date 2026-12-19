import { createReadStream, readdirSync, statSync, openSync, closeSync, readSync } from 'node:fs';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { createZstdDecompress } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { parentPort, workerData } from 'node:worker_threads';
import { hash, home, load, save } from './storage.mjs';
import { reportEvent } from './report.mjs';
import { makeDigest, summarize } from './merge.mjs';
export { journalKey, summarize } from './merge.mjs';

const topics = [
  ['视频制作', /视频|分镜|剪辑|video|ffmpeg|字幕|运镜/i],
  ['三维建模与渲染', /(?:^|[^a-f\d])3d(?![a-f\d])|建模|blender|材质|三维|渲染|unreal|ue5|mesh/i],
  ['图片与插画', /图片|图像|画面|画一|插画|海报|图标|绘图|生图|贴图|imagegen|\b(?:image|illustration|poster|icon)s?\b/i],
  ['界面设计', /界面|可视化|交互|前端|布局|样式|配色|网页|css|\b(?:ui|ux|layout|interface|front[- ]?end|web page|dashboard)\b/i],
  ['游戏开发', /游戏|godot|\b(?:unity|games?|gameplay)\b|玩法|关卡/i],
  ['调试与修复', /报错|错误|崩溃|修复|修正|异常|失败|bug|fix|debug|打不开|不工作|\b(?:errors?|crash(?:es|ed)?)\b/i],
  ['测试与验证', /验证|检查|测试|复现|\b(?:tests?|testing|tested|verify|validation)\b/i],
  ['环境配置', /安装|配置|部署|接入|插件|环境|服务端|连接|搭建|mcp|\b(?:install|deploy|setup|set up|configure|configuration|environment)\b/i],
  ['文档与写作', /文档|撰写|文案|润色|翻译|论文|ppt|pdf|总结|报告|课件|\b(?:readme|docs?|documentation|rewrite|translate|proofread|essay|writing)\b/i],
  ['数据分析', /数据|分析|统计|表格|excel|csv|\b(?:data|datasets?|spreadsheets?|statistics|analytics|charts?)\b/i],
  ['资料调研', /调研|查找|搜索|搜集|研究|资料|推荐|了解|\b(?:research|investigate|search|compare)\b/i],
  ['代码优化', /重构|性能|优化|review|审查|提速|\b(?:optimi[sz]e|performance|refactor|profiling)\b/i],
  ['功能开发', /软件|实现|开发|功能|编写|添加|制作|设计|搭建|脚本|代码|程序|修改|\b(?:features?|implement|build|develop|scripts?|code|software|add|create)\b/i]
];

export function topicOf(text) {
  if (!text || /^\s*(<|# AGENTS\.md|You are |You have been)/.test(text)) return '';
  const input = text.slice(0, 1200).replace(/https?:\/\/\S+|[a-f0-9-]{20,}/gi, '');
  return topics.find(([, regexp]) => regexp.test(input))?.[0] || '';
}

export function dayOf(timestamp) {
  const date = new Date(timestamp);
  if (isNaN(+date)) return '';
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') +
    '-' + String(date.getDate()).padStart(2, '0');
}

function projectOf(cwd) {
  const name = String(cwd || '').split(/[\\/]/).filter(Boolean).pop() || '';
  if (/^https?-chatgpt-com-/i.test(name)) return '共享会话';
  if (!name || /^(?:[a-z]:|[0-9a-f-]{32,}|Desktop|Documents|Downloads|Users)$/i.test(name) ||
      name === basename(homedir())) return '日常对话';
  return name.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 48);
}

export function scopeOf(meta) {
  const { creator_account_id: account, creator_user_id: user } = meta || {};
  return typeof account === 'string' && account && typeof user === 'string' && user
    ? hash(account + '/' + user) : null;
}

export function addEvent(record, event) {
  const p = event.payload;
  if (!p) return;
  if (event.type === 'session_meta') {
    if (record.thread && p.id !== record.thread) return;
    record.thread = p.id;
    record.project = projectOf(p.cwd);
    record.scope = scopeOf(p);
    record.fork = Boolean(p.forked_from_id || p.history_base);
    record.review = p.thread_source === 'guardian_review';
    record.child = Boolean(p.parent_thread_id || p.thread_source === 'subagent' || p.source?.subagent);
    if (record.review) record.topic = '操作审核';
    return;
  }
  if (!record.project) return;
  if (p.type !== 'token_count') reportEvent(record, event, dayOf(event.timestamp));
  if (event.type === 'response_item' && p.role === 'user' && !record.review) {
    const content = p.content?.find?.(c => c.type === 'input_text');
    record.topic = topicOf(content?.text) || record.topic;
    return;
  }
  if (event.type !== 'event_msg') return;
  if (p.type === 'user_message' && !record.review) {
    record.topic = topicOf(p.message) || record.topic;
    return;
  }
  if (p.type !== 'token_count' || !p.info) return;
  const { total_token_usage: cumulative, last_token_usage: last } = p.info;
  const total = cumulative?.total_tokens;
  const day = dayOf(event.timestamp);
  if (!day || !Number.isSafeInteger(total) || total < 0 || total === record.previous) return;
  // Repeated limit updates carry the same cumulative value. A fork may inherit a
  // large initial total. Charge it only for the new turn, never its parent's history.
  const delta = total - (record.previous || 0);
  let count = delta;
  if ((record.previous == null && record.fork) || delta < 0) count = last?.total_tokens;
  record.previous = total;
  if (!Number.isSafeInteger(count) || count <= 0) return;
  reportEvent(record, event, day, count);
  const row = record.days[day] ||= {};
  const topic = record.topic || '项目协作';
  row[topic] = (row[topic] || 0) + count;
}

// Logs can contain multi-megabyte images. Inspect a bounded prefix before
// decoding a line. Only the final public reply is used for report highlights.
const relevant = /"type"\s*:\s*"(session_meta|token_count|user_message|task_started|task_complete|agent_message)"|"role"\s*:\s*"(user|assistant)"/;
async function consume(chunks, record, wantedScope) {
  const cap = 2 * 1024 * 1024;
  let parts = [], size = 0, offset = record.offset, possible = true;
  for await (const buf of chunks) {
    let from = 0;
    while (from < buf.length) {
      const nl = buf.indexOf(10, from);
      const end = nl < 0 ? buf.length : nl;
      const fragment = buf.subarray(from, end);
      const head = parts[0] || fragment;
      if (possible && head.length >= 320) possible = relevant.test(head.toString('utf8', 0, 320));
      size += fragment.length;
      if (possible && size <= cap) parts.push(fragment);
      if (nl < 0) break;
      if (possible && size <= cap && parts.length) {
        const line = parts.length === 1 ? parts[0] : Buffer.concat(parts);
        if (relevant.test(line.toString('utf8', 0, 320))) {
          let event;
          try { event = JSON.parse(line.toString()); } catch { record.bad = true; }
          if (event) {
            addEvent(record, event);
            if (event.type === 'session_meta' && record.project && wantedScope !== localScopes && record.scope !== wantedScope) {
              record.skip = true;
              return;
            }
          }
        }
      }
      record.offset = offset + nl + 1;
      parts = [];
      possible = true;
      size = 0;
      from = nl + 1;
    }
    offset += buf.length;
  }
}

// Only the local desktop adapter groups unbound records by creator after parsing.
export const localScopes = Symbol('local-scopes');
export function inventory(dir) {
  const result = new Map();
  for (const name of ['archived_sessions', 'sessions']) {
    const root = join(dir, name);
    let entries;
    try { entries = readdirSync(root, { recursive: true, withFileTypes: true }); }
    catch (err) { if (err.code === 'ENOENT') continue; throw err; }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const match = entry.name.match(/([a-f0-9-]{36})\.jsonl(\.zst)?$/i);
      if (!match) continue;
      const [, id, compressed] = match;
      if (compressed && result.has(id)) continue;
      const path = join(entry.parentPath, entry.name);
      try {
        const { size, mtimeMs } = statSync(path);
        if (size) result.set(id, { id, path, size, mtimeMs, zipped: !!compressed });
      } catch { /* An archive may move while listing. Try again on refresh. */ }
    }
  }
  return [...result.values()].sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function readSlice(path, start, length) {
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(length);
    return buf.subarray(0, readSync(fd, buf, 0, length, start));
  } finally { closeSync(fd); }
}

function checkpoint(path, offset) {
  const length = Math.min(256, offset);
  return hash(readSlice(path, offset - length, length));
}

// Bind a signed-in profile to the creator of the invoking Codex thread.
// On a machine with multiple accounts, never guess based on the newest log.
export function threadScope(id) {
  if (!id || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return null;
  const source = inventory(home).find(f => f.id === id && !f.zipped);
  if (!source) return null;
  const first = readSlice(source.path, 0, 2097152).toString('utf8').split('\n', 1)[0];
  const event = JSON.parse(first);
  return event.type === 'session_meta' && event.payload?.id === id && scopeOf(event.payload);
}

export function bindCurrentThread(key) {
  if (!key) return null;
  const scope = threadScope(process.env.CODEX_THREAD_ID);
  // A manual binding must never override a verified workspace or another user's binding.
  const existing = load('binding-' + key);
  if (existing) return existing === scope ? scope : null;
  if (scope) save('binding-' + key, scope);
  return scope;
}

export async function parseFile(file, previous, scope) {
  const { size, mtimeMs, zipped, path, id } = file;
  if (previous && previous.size === size && previous.mtimeMs === mtimeMs &&
      previous.zipped === zipped) return previous;
  const append = previous && !previous.skip && !previous.zipped && !zipped &&
    size > previous.size && previous.offset > 0 && previous.check === checkpoint(path, previous.offset);
  const record = append ? structuredClone(previous) : { id, days: {}, offset: 0 };
  const stream = createReadStream(path, { start: record.offset, end: size - 1, highWaterMark: 512 * 1024 });
  if (zipped) {
    try {
      await pipeline(stream, createZstdDecompress({ chunkSize: 256 * 1024 }),
        chunks => consume(chunks, record, scope));
    } catch (err) {
      if (!record.skip || !['ERR_STREAM_PREMATURE_CLOSE', 'ABORT_ERR'].includes(err.code)) throw err;
    }
  } else await consume(stream, record, scope);
  if (record.skip) return { skip:true, size, mtimeMs, zipped };
  if (!zipped) record.check = checkpoint(path, record.offset);
  return Object.assign(record, { size, mtimeMs, zipped });
}

function report(records, scope) {
  const values = Object.values(records);
  const days = summarize(values, scope);
  return { days, digest: makeDigest(values, scope, days) };
}

export function indexKey(scope) {
  return 'index-v7-' + hash(Intl.DateTimeFormat().resolvedOptions().timeZone + '/' + scope);
}

export async function scan(scope, notify = () => {}) {
  const key = indexKey(scope);
  const files = inventory(home);
  const old = load(key, {});
  const records = {};
  let errors = 0, changed = 0, last = Date.now();
  for (const file of files) {
    const value = old[file.id];
    try {
      records[file.id] = await parseFile(file, value, scope);
      if (records[file.id].skip && records[file.id].project) {
        const { size, mtimeMs, zipped } = records[file.id];
        records[file.id] = { skip:true, size, mtimeMs, zipped };
      }
      if (records[file.id] !== value) changed++;
      if (records[file.id].bad && !records[file.id].skip) errors++;
    } catch {
      errors++;
      if (value) records[file.id] = value;
    }
    if (Date.now() - last > 1000) {
      notify({ ...report({ ...old, ...records }, scope), scanning: true });
      last = Date.now();
    }
  }
  if (!changed && files.length !== Object.keys(old).length) changed = 1;
  if (changed) save(key, records);
  return { ...report(records, scope), errors, changed, scanning: false };
}

if (parentPort && workerData?.scope) {
  const result = await scan(workerData.scope, data => parentPort.postMessage(data));
  parentPort.postMessage(result);
}
