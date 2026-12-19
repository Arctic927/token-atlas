import { Worker } from 'node:worker_threads';
import { homedir } from 'node:os';
import { load, save, hash } from './storage.mjs';
import { dayOf } from './sessions.mjs';
import { binding } from './agent-codex.mjs';

import { agentNames as names } from './agent-catalog.mjs';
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
  let active = valid(settings.active) ? settings.active : 'codex';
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
      enabled:enabled.has(s.id),scanning:!!s.job,files:workspace(s)?.files ?? s.data?.files ?? 0,
      problem:errors[s.problem] || '',synced:s.data?.synced || null};
  }
  function view(id = active) {
    const source = table.get(id);
    const current = workspace(source);
    const data = source.data;
    const agent = describe(source);
    return {
      today:dayOf(Date.now()),timezone:localZone,revision,profileId:id,agent,
      agents:[...table.values()].map(describe),
      exportId:hash(source.identity + '/' + (current?.key || '')),
      workspaces:data?.workspaces?.map((s,i) => ({index:i,handle:groupHandle(s.key),latest:s.latest,files:s.files,selected:s===current})),
      synced:agent.synced,scanning:agent.scanning,errors:data?.errors || 0,
      syncError:agent.problem,cloud:{},local:current?.days || data?.days || {}
    };
  }
  function refresh(id = active,force = false) {
    const source = table.get(id);
    if (source.job || source.disabling || (!force && (!enabled.has(id) || Date.now() - source.checked < 25000))) return;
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
    });
  }
  async function action({id,action,handle}) {
    if (!valid(id)) throw new Error('invalid');
    const source = table.get(id);
    if (source.disabling) throw new Error('busy');
    if (action === 'connect') {
      // Keep the current calendar in place until the first read succeeds.
      refresh(id,true);
    } else if (action === 'select') {
      if (!describe(source).connected) throw new Error('unavailable');
      active = id;
      store();
      refresh(id);
    } else if (action === 'disconnect') {
      const pending = source.job;
      source.job = null;
      enabled.delete(id);
      source.data = source.problem = null;
      if (active === id) active = [...enabled][0] || 'codex';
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
    view,action,refresh:force => refresh(active,force && enabled.has(active)),
    close:() => { for (const s of table.values()) if (s.job) void s.job.worker.terminate(); }
  };
}
