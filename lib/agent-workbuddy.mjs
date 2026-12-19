import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, parse, resolve } from 'node:path';
import { dayOf, topicOf } from './sessions.mjs';
import { hash } from './storage.mjs';
import { previewOf, requestNote, resultNotes, usageSummary } from './report.mjs';

const hexId = /^[a-f\d]{32}$/i;
const recordId = /^(?:[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i;
const stat = p => lstatSync(p,{throwIfNoEntry:false});
const directory = p => !!stat(p)?.isDirectory();
const localPath = p => typeof p === 'string' && isAbsolute(p) && !/^[\\/]{2}/.test(p) &&
  resolve(p) !== parse(p).root && resolve(p) !== homedir();
const defaultRoot = () => process.env.LOCALAPPDATA &&
  join(process.env.LOCALAPPDATA,'WorkBuddyExtension','Data');

export async function discover() {
  const root = process.env.TOKEN_ATLAS_WORKBUDDY_DIR || defaultRoot();
  if (!localPath(root) || !directory(root)) return [];
  return [resolve(root)];
}

// Visit only WorkBuddy's Data/<user>/VSCode/<device>/history tree. A user may
// also point directly at an exported history directory. Never follow links.
function folders(root, format) {
  return readdirSync(root,{withFileTypes:true})
    .filter(entry => entry.isDirectory() && format.test(entry.name)).map(entry => entry.name);
}
function* histories(root) {
  if (basename(root).toLowerCase() === 'history') { yield root; return; }
  for (const user of folders(root,recordId)) {
    const host=join(root,user,'VSCode');
    if (!directory(host)) continue;
    for (const device of folders(host,recordId)) {
      const history=join(host,device,'history');
      if (directory(history)) yield history;
    }
  }
}
function readJson(path,limit,info=stat(path)) {
  if (!info?.isFile() || info.size>limit) return null;
  return JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
}

// The extension uses the MD5 of the local workspace path as a directory
// name. Match folder metadata only; don't open the user's project directory.
function projectNames(roots) {
  const names=new Map();
  const app=process.env.APPDATA, base=defaultRoot();
  if (!localPath(app) || !localPath(base) || !roots.includes(resolve(base))) return names;
  const store=join(app,'WorkBuddy','User','workspaceStorage');
  if (!directory(store)) return names;
  for (const id of folders(store,hexId)) {
    try {
      const meta=readJson(join(store,id,'workspace.json'),65536);
      if (typeof meta?.folder!=='string') continue;
      const uri=new URL(meta.folder);
      if (uri.protocol!=='file:' || uri.host) continue;
      const path=decodeURIComponent(uri.pathname).replace(/^\/([a-z]:\/)/i,'$1').replaceAll('/','\\');
      const name=path.split('\\').filter(Boolean).pop()?.trim();
      if (!name || /[<>:@\x00-\x1f\u202a-\u202e\u2066-\u2069]|[\w=-]{32,}|^(?:Users|Documents|Desktop)$/i.test(name) ||
          /(?:^|\\)(?:Users|home)\\[^\\]+\\?$/i.test(path)) continue;
      // Newly created WorkBuddy folders often have a YYYYMMDDhhmmss name.
      const label=name.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, '工作区 $1/$2/$3 $4:$5:$6');
      if (/\d{10,}/.test(label)) continue;
      const key=createHash('md5').update(path).digest('hex');
      names.set(key,label.slice(0,48));
    } catch { /* Missing or outdated folder metadata must not suppress usage. */ }
  }
  return names;
}

function visibleMessage(folder,meta,role) {
  if (!meta || meta.role!==role || meta.type!=='text' || meta.isComplete===false ||
      typeof meta.id!=='string' || !recordId.test(meta.id)) return '';
  try {
    const row=readJson(join(folder,meta.id+'.json'),4*1024*1024);
    if (!row || row.id!==meta.id || row.role!==role) return '';
    const extra=typeof row.extra==='string' && row.extra ? JSON.parse(row.extra) : row.extra;
    if (extra?.isHelperMessage || extra?.isSummary || extra?.isMaxTokenLimitSummary) return '';
    const msg=typeof row.message==='string' ? JSON.parse(row.message) : row.message;
    if (msg?.role!==role || !Array.isArray(msg.content)) return '';
    const text=msg.content.filter(b=>b?.type==='text' && typeof b.text==='string')
      .map(b=>b.text).join('\n').trim();
    // The user content wraps injected instructions, skills and file excerpts
    // alongside the query. Process the query only.
    if (role==='user' && text.startsWith('<')) {
      return text.match(/<user_query>([\s\S]*?)<\/user_query>/i)?.[1].trim().slice(0,8000) || '';
    }
    return text.slice(0,8000);
  } catch { return ''; }
}

function summaryFor(folder,messages,request) {
  if (!folder || !Array.isArray(request.messages)) return {summary:'',rank:0};
  const query=visibleMessage(folder,messages.get(request.messages[0]),'user');
  const reply=visibleMessage(folder,messages.get(request.messages.at(-1)),'assistant');
  const note=requestNote(query);
  const notes=resultNotes(reply,note?.kind==='提问');
  if (note) notes.push(note);
  const summary=usageSummary(notes);
  if (summary) return {summary,rank:summary.startsWith('讨论了如何') ? 2 : 3};
  const topic=topicOf(query) || topicOf(reply);
  return {summary:topic ? usageSummary(notes,[topic]) : '',rank:topic ? 1 : 0};
}

function readRequests(file,info,folder) {
  const index=readJson(file,32*1024*1024,info);
  if (!Array.isArray(index?.requests)) throw new Error('index');
  const messages=new Map((Array.isArray(index.messages) ? index.messages : [])
    .filter(m=>m?.id).map(m=>[m.id,m]));
  const rows=[];
  for (const request of index.requests) {
    if (typeof request?.id!=='string' || !recordId.test(request.id)) continue;
    const time=request.startedAt;
    if (!Number.isSafeInteger(time) || time<=0 || !dayOf(time)) continue;
    const usage=request.usage;
    if (!usage) continue;
    // Per-request total already includes cached input and all tool steps.
    // lastTokens is the final step only. Logs repeat these same requests.
    const tokens=usage.totalTokens ?? (Number.isSafeInteger(usage.inputTokens) && usage.inputTokens>=0 &&
      Number.isSafeInteger(usage.outputTokens) && usage.outputTokens>=0
      ? usage.inputTokens+usage.outputTokens : null);
    if (!Number.isSafeInteger(tokens) || tokens<=0) continue;
    rows.push({key:hash(request.id),time,tokens,...summaryFor(folder,messages,request)});
  }
  return rows;
}

function aggregate(unique) {
  const byDay=new Map(), days={};
  for (const row of unique.values()) {
    const day=dayOf(row.time);
    if (!byDay.has(day)) byDay.set(day,new Map());
    const projects=byDay.get(day);
    let p=projects.get(row.name);
    if (!p) projects.set(row.name,p={name:row.name,tokens:0,pick:row});
    p.tokens+=row.tokens;
    if (row.rank>p.pick.rank || row.rank===p.pick.rank && row.tokens>p.pick.tokens) p.pick=row;
  }
  for (const [day,projects] of byDay) {
    days[day]=[...projects.values()].sort((a,b)=>b.tokens-a.tokens).map(({name,tokens,pick})=>
      ({name,tokens,summary:pick.summary,preview:previewOf(pick.summary)}));
  }
  return days;
}

export async function scan(roots,previous={}) {
  const cache={}, unique=new Map(), unknown=new Map();
  let errors=0,files=0,changed=false;
  const names=projectNames(roots);
  for (const root of new Set(roots)) {
    if (!localPath(root) || !directory(root)) continue;
    for (const history of histories(root)) for (const space of folders(history,hexId)) {
      const workspace=join(history,space);
      for (const conversation of folders(workspace,hexId)) {
        const dir=join(workspace,conversation), file=join(dir,'index.json');
        const key=hash(file);
        if (cache[key]) continue;
        const prior=previous[key];
        let current=prior;
        try {
          const info=stat(file);
          if (!info?.isFile()) continue;
          const folder=join(dir,'messages'), data=stat(folder);
          const stamp=[info.size,info.mtimeMs,info.ctimeMs,data?.isDirectory()?data.mtimeMs:0].join('/');
          if (stamp!==prior?.stamp) {
            current={stamp,rows:readRequests(file,info,data?.isDirectory()?folder:null)};
            changed=true;
          }
        } catch { errors++; }
        // Reuse valid rows if WorkBuddy is in the middle of rewriting an index.
        if (!current) continue;
        cache[key]=current;
        if (!current.rows.length) continue;
        files++;
        if (!names.has(space) && !unknown.has(space)) unknown.set(space,'工作区 '+(unknown.size+1));
        const name=names.get(space) || unknown.get(space);
        for (const row of current.rows) {
          const old=unique.get(row.key);
          if (!old || row.tokens>old.tokens || row.tokens===old.tokens && row.rank>old.rank)
            unique.set(row.key,{...row,name});
        }
      }
    }
  }
  changed ||= Object.keys(previous).length!==Object.keys(cache).length;
  return {days:aggregate(unique),cache,errors,files,changed};
}
