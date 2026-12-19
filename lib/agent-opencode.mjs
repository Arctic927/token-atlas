import { lstat, readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { addUsage, calendar, localDir, projectName, total } from './agent-usage.mjs';
import { hash } from './storage.mjs';

function dataDir() {
  return process.env.TOKEN_ATLAS_OPENCODE_DIR ||
    join(process.env.XDG_DATA_HOME || join(homedir(),'.local','share'),'opencode');
}

function customDatabase() {
  if (process.env.TOKEN_ATLAS_OPENCODE_DIR) return;
  const path = process.env.OPENCODE_DB;
  if (path && path !== ':memory:') return resolve(dataDir(),path);
}

export async function discover() {
  const db = customDatabase();
  if (db && !await regularFile(db)) return [];
  if (!process.env.TOKEN_ATLAS_OPENCODE_DIR && process.env.OPENCODE_DB === ':memory:') return [];
  const root = db ? dirname(db) : dataDir();
  return await localDir(root) ? [resolve(root)] : [];
}

async function regularFile(path, sidecar = false) {
  if (!isAbsolute(path) || /^[\\/]{2}/.test(path)) return;
  const stat = await lstat(path).catch(err => {
    if (err.code !== 'ENOENT') throw err;
  });
  if (stat?.isFile()) return stat;
  if (stat && sidecar) throw new Error('Invalid SQLite sidecar');
}

const stampOf = stat => stat ? [stat.size,stat.mtimeMs,stat.ctimeMs].join('/') : '';

function tokenCount(tokens) {
  if (!tokens) return 0;
  // Legacy providers can include reasoning in output. Use their explicit
  // total when present. The newer TokenUsage schema has five disjoint fields.
  if (tokens.total != null && tokens.total !== 0) return total([tokens.total]);
  return total([tokens.input,tokens.output,tokens.reasoning,tokens.cache?.read,tokens.cache?.write]);
}

function visible(part) {
  return part?.type === 'text' && !part.synthetic && !part.ignored && typeof part.text === 'string'
    ? part.text.slice(0,8000) : '';
}

function readMessages(db, tables, record, modern) {
  const messages = modern ? 'session_message' : 'message';
  const sessions = modern ? 'session_v2' : 'session';
  const parts = modern ? 'session_part' : 'part';
  const joined = tables.has(sessions);
  const text = tables.has(parts) && db.prepare(
    'SELECT data FROM ' + parts + ' WHERE message_id=? AND ' +
    (modern ? "type='text' ORDER BY ordinal" :
      "json_valid(data) AND json_extract(data,'$.type')='text' ORDER BY id"));
  function textOf(id,content) {
    // Older v2 snapshots store assistant content inline, before session_part.
    if (Array.isArray(content) && content.length) return content.map(visible).join('\n').slice(0,8000);
    if (!text) return '';
    let output = '';
    for (const part of text.iterate(id)) {
      let parsed;
      try { parsed = JSON.parse(part.data); }
      catch { record.bad = true; continue; }
      output += visible(parsed) + '\n';
      if (output.length >= 8000) break;
    }
    return output.slice(0,8000);
  }
  const rows = db.prepare(
    'SELECT m.id,m.session_id,m.time_created,m.data,' + (modern ? 'm.type' : 'NULL') + ' AS kind,' +
    (joined ? 's.directory' : 'NULL') + ' AS directory FROM ' + messages + ' m ' +
    (joined ? 'LEFT JOIN ' + sessions + ' s ON s.id=m.session_id ' : '') +
    (modern ? "WHERE m.type IN ('user','assistant','compaction') " : '') +
    'ORDER BY m.session_id,' + (modern ? 'm.seq' : 'm.time_created,m.id'));
  let session, prompt = '';
  for (const row of rows.iterate()) {
    if (row.session_id !== session) { session = row.session_id; prompt = ''; }
    let data;
    try { data = JSON.parse(row.data); }
    catch { record.bad = true; continue; }
    const kind = row.kind || data?.role;
    if (kind === 'user') {
      prompt = modern ? (typeof data?.text === 'string' ? data.text.slice(0,8000) : '') : textOf(row.id);
      continue;
    }
    if (kind !== 'assistant' && kind !== 'compaction') continue;
    const tokens = tokenCount(data?.tokens);
    if (tokens === 0) continue;
    const time = data?.time?.created ?? row.time_created;
    const name = projectName(row.directory || data?.path?.cwd || data?.path?.root);
    // Step-finish parts and the session table repeat usage from the message.
    const visibleAnswer = kind === 'assistant' && !data.summary;
    addUsage(record,row.id,time,name,tokens,visibleAnswer ? prompt : '',visibleAnswer ? textOf(row.id,data.content) : '');
  }
}

async function readDatabase(path,stamp,live) {
  const { DatabaseSync } = await import('node:sqlite');
  // SQLite can create sidecars on a closed WAL database even in read-only mode.
  // Avoid that on a stable snapshot. Use ordinary locking for live databases.
  const source = live ? path : pathToFileURL(path).href + '?immutable=1';
  const db = new DatabaseSync(source,{readOnly:true,allowExtension:false});
  const record = {stamp,groups:{}};
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=500; BEGIN');
    const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name));
    // A v1 migration can leave both tables populated with the same message IDs.
    if (tables.has('session_message')) readMessages(db,tables,record,true);
    if (tables.has('message')) readMessages(db,tables,record,false);
    if (!tables.has('session_message') && !tables.has('message')) record.unsupported = true;
    return record;
  } finally { db.close(); }
}

async function databaseState(path,file) {
  const wal = await regularFile(path+'-wal',true);
  const shm = await regularFile(path+'-shm',true);
  const journal = await regularFile(path+'-journal',true);
  const stamp = [stampOf(file),stampOf(wal),stampOf(journal)].join('/');
  return {stamp,live:!!(wal || shm || journal)};
}

async function legacyParts(storage,id) {
  if (!/^msg_[\w-]+$/.test(id)) return '';
  const dir = join(storage,'part',id);
  if (!await localDir(dir)) return '';
  let text = '';
  for (const file of (await readdir(dir)).sort()) {
    if (!/^prt_[\w-]+\.json$/.test(file)) continue;
    const path = join(dir,file);
    if (!await regularFile(path)) continue;
    const part = JSON.parse(await readFile(path,'utf8'));
    text += visible(part) + '\n';
    if (text.length >= 8000) break;
  }
  return text.slice(0,8000);
}

async function readLegacy(path,storage,stamp) {
  const record = {stamp,groups:{}};
  const data = JSON.parse(await readFile(path,'utf8'));
  if (data?.role !== 'assistant' || !data.tokens) return record;
  const name = projectName(data.path?.cwd || data.path?.root);
  const id = basename(path,'.json');
  let prompt = '', response = '';
  if (!data.summary && await localDir(join(storage,'part'))) {
    try {
      prompt = await legacyParts(storage,data.parentID);
      response = await legacyParts(storage,id);
    } catch { record.bad = true; }
  }
  addUsage(record,id,data.time?.created,name,tokenCount(data.tokens),prompt,response);
  return record;
}

export async function scan(roots, previous = {}) {
  const cache = {};
  let errors = 0, problem;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  async function index(path,storage) {
    const key = hash('opencode-1/' + zone + '/' + path);
    const old = previous[key];
    try {
      const file = await regularFile(path);
      if (!file) return;
      const {stamp,live} = storage ? {stamp:stampOf(file)} : await databaseState(path,file);
      if (old?.stamp === stamp) cache[key] = old;
      else if (storage) cache[key] = await readLegacy(path,storage,stamp);
      else {
        const record = await readDatabase(path,stamp,live);
        if (!live) {
          const checked = await databaseState(path,await regularFile(path));
          if (checked.stamp !== stamp || checked.live) throw new Error('SQLite snapshot changed while reading');
        }
        cache[key] = record;
      }
      problem = cache[key].unsupported ? 'unsupported' : 'noUsage';
    } catch {
      errors++;
      if (old) cache[key] = old;
    }
  }
  for (const root of new Set(roots)) {
    if (!await localDir(root)) { errors++; continue; }
    try {
      const custom = customDatabase();
      const db = custom && dirname(custom) === root ? custom : join(root,'opencode.db');
      // The migration leaves legacy JSON on disk. SQLite is authoritative.
      if (await regularFile(db)) { await index(db); continue; }
      const storage = basename(root) === 'storage' ? root : join(root,'storage');
      const messages = join(storage,'message');
      if (!await localDir(storage) || !await localDir(messages)) continue;
      for (const session of await readdir(messages,{withFileTypes:true})) {
        if (!session.isDirectory() || !/^ses_[\w-]+$/.test(session.name)) continue;
        const dir = join(messages,session.name);
        for (const file of await readdir(dir)) {
          if (/^msg_[\w-]+\.json$/.test(file)) await index(join(dir,file),storage);
        }
      }
    } catch { errors++; }
  }
  return calendar(cache,previous,errors,problem);
}
