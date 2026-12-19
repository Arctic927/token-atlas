import { createReadStream, lstatSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, parse, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { dayOf, topicOf } from './sessions.mjs';
import { previewOf, requestNote, resultNotes, usageSummary } from './report.mjs';
import { hash } from './storage.mjs';

const stat = path => lstatSync(path,{throwIfNoEntry:false});
const directory = path => stat(path)?.isDirectory();
const local = path => typeof path === 'string' && isAbsolute(path) && !/^[\\/]{2}/.test(path) &&
  resolve(path) !== parse(path).root && resolve(path) !== homedir();

export async function discover() {
  const custom = process.env.TOKEN_ATLAS_ANTIGRAVITY_DIR;
  const paths = custom ? [custom] : ['antigravity','antigravity-ide','antigravity-cli']
    .map(name => join(homedir(),'.gemini',name));
  return paths.filter(path => local(path) && directory(path)).map(path => resolve(path));
}

async function readLines(path, collect) {
  const input = createReadStream(path,{highWaterMark:256*1024});
  const lines = createInterface({input,crlfDelay:Infinity});
  let partial = false, bad = false;
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      if (partial) bad = true;
      let row;
      try { row = JSON.parse(line); }
      catch { partial = true; continue; } // The writer may be appending the last step.
      partial = false;
      if (row && typeof row === 'object') collect(row);
    }
  } finally { input.destroy(); }
  return bad;
}

// agy keeps the workspace in its optional history index. Never use the
// display (prompt) field, open a project or keep full paths in the cache.
async function projects(root) {
  const names = new Map(), path = join(root,'history.jsonl');
  if (basename(root) === 'brain' || !stat(path)?.isFile()) return names;
  await readLines(path,({workspace,conversationId}) => {
    if (typeof workspace !== 'string' || typeof conversationId !== 'string') return;
    const name = workspace.split(/[\\/]/).filter(Boolean).pop()?.trim();
    if (!name || name === basename(homedir()) ||
        /[<>:@\x00-\x1f\u202a-\u202e\u2066-\u2069]|[\w=-]{32,}|^(?:Users|Desktop|Documents|Downloads)$/i.test(name) ||
        /(?:^|[\\/])(?:Users|home)[\\/][^\\/]+[\\/]*$/i.test(workspace)) return;
    names.set(conversationId,name.slice(0,48));
  });
  return names;
}

async function transcript(path) {
  const days = {}, steps = new Set();
  let request, topic, bad = false;
  const malformed = await readLines(path,row => {
    if (row.status && row.status !== 'DONE') return;
    if (row.type === 'USER_INPUT') {
      // Some versions wrap the request and append file and settings metadata.
      const raw = (!row.source || row.source === 'USER_EXPLICIT') && typeof row.content === 'string'
        ? row.content.slice(0,8000) : '';
      const text = raw.replace(/^\s*<USER_REQUEST>\s*/,'')
        .split(/<\/USER_REQUEST>|<ADDITIONAL_METADATA>|<USER_SETTINGS_CHANGE>/,1)[0].trim();
      request = requestNote(text);
      topic = topicOf(text);
      return;
    }
    const planner = row.type === 'PLANNER_RESPONSE';
    if (!planner && row.type !== 'CHECKPOINT') return;
    if (planner && row.source && row.source !== 'MODEL') return;
    // Native JSONL logs count uncached input and cache reads separately.
    // Output includes thinking. The CLI's cumulative result is not a step.
    const counts = [row.input_tokens ?? 0,row.cache_read_tokens ?? 0,row.output_tokens ?? 0];
    if (!counts.every(n => Number.isSafeInteger(n) && n >= 0)) { bad = true; return; }
    const tokens = counts[0] + counts[1] + counts[2];
    if (!tokens) return;
    const day = typeof row.created_at === 'string' && dayOf(row.created_at);
    if (!day || !Number.isSafeInteger(tokens)) { bad = true; return; }
    const key = Number.isSafeInteger(row.step_index) ? row.step_index + '/' + row.created_at : hash(JSON.stringify(row));
    if (steps.has(key)) return;
    steps.add(key);
    const group = days[day] ||= {tokens:0,summary:'',rank:0};
    group.tokens += tokens;
    if (!planner) return;
    const response = typeof row.content === 'string' ? row.content.slice(0,8000) : '';
    const notes = resultNotes(response,request?.kind === '提问');
    if (request) notes.push(request);
    const summary = usageSummary(notes);
    const subject = topic || topicOf(response);
    const rank = summary ? (summary.startsWith('讨论了如何') ? 2 : 3) : subject ? 1 : 0;
    if (rank && rank >= group.rank) {
      group.rank = rank;
      group.summary = summary || usageSummary(notes,[subject]);
    }
  });
  return {days,steps:steps.size,bad:bad || malformed};
}

function aggregate(sessions) {
  const totals = new Map(), days = {};
  for (const {name,record} of sessions.values()) {
    for (const [day,row] of Object.entries(record.days)) {
      const key = day + '/' + name;
      const group = totals.get(key) || {day,name,tokens:0,summary:'',rank:0};
      group.tokens += row.tokens;
      if (row.rank >= group.rank) Object.assign(group,{summary:row.summary,rank:row.rank});
      totals.set(key,group);
    }
  }
  for (const {day,name,tokens,summary} of totals.values()) {
    (days[day] ||= []).push({name,tokens,summary,preview:previewOf(summary)});
  }
  for (const list of Object.values(days)) list.sort((a,b) => b.tokens-a.tokens);
  return days;
}

export async function scan(roots,previous={}) {
  const cache = {}, sessions = new Map(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let changed = false, errors = 0, legacy = false;
  for (const root of new Set(roots)) {
    if (!local(root) || !directory(root)) continue;
    const conversations = join(root,'conversations');
    if (directory(conversations) && readdirSync(conversations,{withFileTypes:true})
      .some(entry => entry.isFile() && /\.(?:db|pb)$/i.test(entry.name))) legacy = true;
    const brain = basename(root) === 'brain' ? root : join(root,'brain');
    if (!directory(brain)) continue;
    const names = await projects(root).catch(() => new Map());
    for (const entry of readdirSync(brain,{withFileTypes:true})) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const system = join(brain,entry.name,'.system_generated'), logs = join(system,'logs');
      try {
        if (!directory(system) || !directory(logs)) continue;
        // The full transcript repeats the compact one. Only fall back if
        // the compact version is absent or carries no usable counts.
        for (const file of ['transcript.jsonl','transcript_full.jsonl']) {
          const path = join(logs,file), info = stat(path);
          if (!info?.isFile()) continue;
          const key = hash('antigravity-1/' + zone + '/' + path);
          const stamp = [info.size,info.mtimeMs,info.ctimeMs].join('/');
          const old = previous[key];
          const record = cache[key] = old?.stamp === stamp ? old : {stamp,...await transcript(path)};
          if (record !== old) changed = true;
          if (record.bad) errors++;
          if (!record.steps) continue;
          // The IDE and CLI can each have a copy of the same conversation.
          const prior = sessions.get(entry.name);
          const best = prior && prior.record.steps > record.steps ? prior.record : record;
          sessions.set(entry.name,{name:names.get(entry.name) || prior?.name || '日常对话',record:best});
          break;
        }
      } catch { errors++; }
    }
  }
  const files = sessions.size;
  const indexed = Object.keys(cache).length;
  changed ||= indexed !== Object.keys(previous).length;
  const result = {files,days:aggregate(sessions),errors,cache,changed};
  if (!files && !errors) result.problem = indexed ? 'noUsage' : legacy ? 'unsupported' : 'empty';
  return result;
}
