import { Worker } from 'node:worker_threads';
import { homedir } from 'node:os';
import { load, save, hash } from './storage.mjs';
import { dayOf } from './sessions.mjs';
import { binding } from './agent-codex.mjs';
import { agentNames as names } from './agent-catalog.mjs';

const overviewId = 'overview';
const maxScans = 2;
const settingsKey = 'agents-v1';
const summaryKey = id => 'agent-days-v1-' + id;
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const valid = id => typeof id === 'string' && Object.hasOwn(names,id);
const groupHandle = key => hash('workspace/' + key);
function identity(id) {
  const env = process.env;
  const directories = {
    claude:[env.TOKEN_ATLAS_CLAUDE_DIR,env.CLAUDE_CONFIG_DIR,env.XDG_CONFIG_HOME,env.APPDATA,env.LOCALAPPDATA],
    antigravity:[env.TOKEN_ATLAS_ANTIGRAVITY_DIR],
    gemini:[env.TOKEN_ATLAS_GEMINI_DIR,env.GEMINI_CLI_HOME],
    opencode:[env.TOKEN_ATLAS_OPENCODE_DIR,env.XDG_DATA_HOME,env.OPENCODE_DB],
    dsh:[env.TOKEN_ATLAS_DSH_DIR,env.DSH_HOME],
    workbuddy:[env.TOKEN_ATLAS_WORKBUDDY_DIR,env.APPDATA,env.LOCALAPPDATA],
    qwen:[env.TOKEN_ATLAS_QWEN_DIR,env.QWEN_RUNTIME_DIR,env.QWEN_HOME],
    kimi:[env.TOKEN_ATLAS_KIMI_DIR,env.KIMI_SHARE_DIR]
  };
  return hash(JSON.stringify([id,homedir(),id === 'codex' ? binding() : directories[id]]));
}
const errors = {
  missing:'未找到本机会话。请确认已安装该应用，在这台电脑上完成一次对话后再试。',
  noUsage:'找到了本机会话，但记录中没有 Token 用量。请完成一次有用量记录的对话后再试。',
  unsupported:'找到了本地记录，但暂不支持读取这种格式的用量。',
  empty:'没有找到支持的会话记录，使用该应用后再试。',
  denied:'没有读取权限，请检查本机会话目录的权限。',
  disk:'磁盘空间不足，无法更新缓存。',
  unreadable:'无法读取用量记录，请检查文件权限和应用版本。',
  timeout:'读取记录超时，请重试。'
};

function startWorker(id) {
  const worker = new Worker(new URL('./agent-worker.mjs',import.meta.url),{workerData:{agent:id},execArgv:[]});
  const result = new Promise(resolve => {
    const timeout = setTimeout(() => {
      resolve({problem:'timeout'});
      void worker.terminate();
    },180000);
    worker.once('message',resolve);
    worker.once('error',() => resolve({problem:'unreadable'}));
    worker.once('exit',() => { clearTimeout(timeout); resolve({problem:'unreadable'}); });
  });
  return {worker,result};
}

export function createAgents() {
  const settings = load(settingsKey) || {active:'codex',enabled:binding() ? ['codex'] : []};
  const enabled = new Set(Array.isArray(settings.enabled) ? settings.enabled.filter(valid) : []);
  const batch = new Set();
  const canRestore = valid(settings.active) || (settings.active === overviewId && enabled.size);
  let active = canRestore ? settings.active : 'codex';
  let chosen = settings.chosen;
  let revision = Date.now();
  const store = () => save(settingsKey,{active,enabled:[...enabled],chosen});
  const table = new Map(Object.keys(names).map(id => {
    const saved = enabled.has(id) && load(summaryKey(id));
    const previous = saved?.zone === localZone && saved?.identity === identity(id) ? saved.data : null;
    return [id,{id,name:names[id],checked:0,problem:null,data:previous,identity:identity(id)}];
  }));
  function workspace(source) {
    const list = source.data?.workspaces;
    return list?.find(s => s.key === chosen) || list?.[0];
  }
  function describe(s) {
    return {id:s.id,name:s.name,connected:enabled.has(s.id) && !!s.data && !s.problem,
      enabled:enabled.has(s.id),scanning:!!s.job || batch.has(s.id),files:workspace(s)?.files ?? s.data?.files ?? 0,
      problem:errors[s.problem] || '',synced:s.data?.synced || null};
  }
  // Derive totals from the same selected workspace and last good read as the
  // individual calendars. Never include project names, summaries or file paths.
  function combine(members) {
    const local = {}, scope = [];
    let errors = 0;
    for (const {id,name} of members) {
      const source = table.get(id);
      const current = workspace(source);
      scope.push([id,source.identity,current?.key]);
      errors += source.data?.errors || 0;
      for (const [day,projects] of Object.entries(current?.days || source.data?.days || {})) {
        const tokens = projects.reduce((sum,p) => sum + p.tokens,0);
        if (tokens > 0) (local[day] ||= []).push({id,name,tokens});
      }
    }
    for (const rows of Object.values(local)) rows.sort((a,b) => b.tokens-a.tokens);
    return {local,errors,exportId:hash('overview/' + JSON.stringify(scope))};
  }
  function view(id = active) {
    const agents = [...table.values()].map(describe);
    const members = agents.filter(a => a.enabled);
    const overview = {
      id:overviewId,name:'Overview',connected:!!members.length,enabled:!!members.length,
      scanning:members.some(a => a.scanning),files:members.reduce((n,a) => n+a.files,0),
      problem:members.find(a => a.problem)?.problem || '',
      synced:Math.max(0,...members.map(a => a.synced || 0)) || null
    };
    const agent = id === overviewId ? overview : agents.find(a => a.id === id);
    const state = {
      today:dayOf(Date.now()),timezone:localZone,revision,profileId:id,agent,agents,overview,
      synced:agent.synced,scanning:agent.scanning,syncError:agent.problem,cloud:{}
    };
    if (id === overviewId) return {...state,...combine(members)};
    const source = table.get(id);
    const current = workspace(source);
    const data = source.data;
    return {
      ...state,
      exportId:hash(source.identity + '/' + (current?.key || '')),
      workspaces:data?.workspaces?.map((s,i) => ({index:i,handle:groupHandle(s.key),latest:s.latest,files:s.files,selected:s===current})),
      errors:data?.errors || 0,local:current?.days || data?.days || {}
    };
  }
  // Bound memory and disk contention when several independent readers run.
  function drain() {
    if (!batch.size) return;
    let slots = maxScans - [...table.values()].filter(s => s.job).length;
    for (const id of batch) {
      if (slots <= 0) break;
      if (table.get(id).job) continue;
      scan(id);
      slots--;
    }
  }
  function refresh(id = active,force = false) {
    // Polling a long-running batch mustn't restart the fastest readers.
    if (id === overviewId && batch.size && !force) return;
    for (const key of id === overviewId ? enabled : [id]) {
      const source = table.get(key);
      if (source.job || source.disabling || (!force && (!enabled.has(key) || Date.now() - source.checked < 25000))) continue;
      if (id === overviewId) batch.add(key);
      else scan(key);
    }
    drain();
  }
  function scan(id) {
    const source = table.get(id);
    const expected = identity(id);
    if (source.identity !== expected) source.data = null;
    source.identity = expected;
    const job = startWorker(id);
    source.job = job;
    source.problem = null;
    revision++;
    job.result.then(result => {
      if (source.job !== job) return;
      source.job = null;
      source.checked = Date.now();
      revision++;
      if (expected !== identity(id)) {
        source.data = null;
        source.problem = 'unreadable';
        return;
      }
      source.problem = result.problem;
      if (result.problem) return;
      const data = {...result,synced:source.checked};
      source.data = data;
      const added = !enabled.has(id);
      enabled.add(id);
      const current = workspace(source);
      try {
        save(summaryKey(id),{zone:localZone,identity:expected,data});
        if (current && chosen !== current.key) { chosen = current.key; store(); }
        else if (added) store();
      } catch { source.problem = 'disk'; }
    }).finally(() => {
      batch.delete(id);
      drain();
    });
  }
  async function action({id,action,handle}) {
    if (!valid(id) && !(id === overviewId && action === 'select')) throw new Error('invalid');
    const source = table.get(id);
    if (source?.disabling) throw new Error('busy');
    if (action === 'connect') {
      // Keep the current calendar in place until the first read succeeds.
      refresh(id,true);
    } else if (action === 'select') {
      if (id === overviewId ? !enabled.size : !describe(source).connected) throw new Error('unavailable');
      if (id !== overviewId) batch.clear();
      active = id;
      store();
      refresh(id);
    } else if (action === 'disconnect') {
      const pending = source.job;
      source.job = null;
      batch.delete(id);
      enabled.delete(id);
      source.data = source.problem = null;
      if (active === id || !enabled.size) active = [...enabled][0] || 'codex';
      if (id === 'codex') chosen = undefined;
      store();
      source.disabling = true;
      try {
        if (pending) await pending.worker.terminate();
        save(summaryKey(id),null);
        save('agent-index-v1-'+id,null);
      } finally { source.disabling = false; }
      refresh(active);
    } else if (action === 'workspace') {
      const group = source.data?.workspaces?.find(s => groupHandle(s.key) === handle);
      if (id !== active || !group) throw new Error('invalid');
      chosen = group.key;
      store();
    } else throw new Error('invalid');
    revision++;
    return view();
  }
  return {
    view,action,refresh:force => refresh(active,force && (active === overviewId || enabled.has(active))),
    close:() => {
      batch.clear();
      for (const s of table.values()) if (s.job) void s.job.worker.terminate();
    }
  };
}
