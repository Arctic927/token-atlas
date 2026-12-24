import http from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { root, dataRoot, load, save } from './lib/storage.mjs';
import { agentNames } from './lib/agent-catalog.mjs';
import { lastAccount, syncAccount } from './lib/account.mjs';
import { bindCurrentThread, threadScope, dayOf, indexKey, scan, summarize } from './lib/sessions.mjs';

import { makeDigest } from './lib/merge.mjs';
import { selectedProfile, listProfiles, selectProfile, removeProfile } from './lib/profiles.mjs';
import { createDevices } from './lib/devices.mjs';
import { respond, json, deny, readJSON, mobileAsset, desktopEntry } from './lib/http.mjs';
import { siteInfo,siteAccess,exportSite,configure,enabledSites,publish,stopPublishing,setSiteAddress } from './lib/site.mjs';

const flags = new Set(process.argv.slice(2));
const desktop = flags.has('--desktop');
// The desktop calendar is fully local. Legacy site and account commands retain
// their own routing and never see the agent table, including in exported data.
const localAgents = !['--classic','--web','--web-sync','--web-address','--bind'].some(f=>flags.has(f));
const agents = localAgents ? (await import('./lib/agents.mjs')).createAgents() : null;
const port = Number(process.env.TOKEN_ATLAS_PORT || 43721);
const url = 'http://127.0.0.1:' + port;
const asset = file => readFileSync(join(root, 'web', file), 'utf8');
const standalone = desktop && agents && process.platform === 'win32' && process.env.TOKEN_ATLAS_EXECUTABLE;
const updates = standalone && (await import('./lib/updates.mjs')).createUpdater({
  current:JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version,
  exe:standalone, result:process.env.TOKEN_ATLAS_UPDATE_RESULT,
  notify:() => console.log('atlas:install')
});
delete process.env.TOKEN_ATLAS_EXECUTABLE;
delete process.env.TOKEN_ATLAS_UPDATE_RESULT;
function agentIcons() {
  const rules = [];
  for (const id of Object.keys(agentNames)) {
    try {
      // Old agent-icons caches must not mask the new built-in artwork on upgrade.
      const png = readFileSync(join(dataRoot,'.local','custom-agent-icons',id + '.png'));
      if (png.length < 100000 && png.readUInt32BE() === 0x89504e47) {
        rules.push('.agent-icon.' + id + '{color:transparent;background:white url(data:image/png;base64,' +
          png.toString('base64') + ') center / contain no-repeat}.agent-icon.' + id + ' svg{display:none}');
      }
    } catch { /* The built-in pictogram is available without any local cache. */ }
  }
  return rules.join('\n');
}
const calendarScript = ['project-locale.js','locale.js',...(localAgents ? ['agent-icons.js'] : []),'app.js'].map(asset).join('\n;\n');
const template = offline => asset('index.html')
  .replace('<!-- MOBILE -->',offline ? '' : '<link rel="apple-touch-icon" href="/icon.png"><link rel="manifest" href="/app.webmanifest">')
  .replace('/* SHEET */', () => asset('style.css') + (offline ? '' : '\n' + asset('connections.css')))
  .replace('/* SCRIPT */', () => calendarScript + (offline ? '' : '\n;\n' + asset('connections.js')));
const liveTemplate = localAgents ? asset('index.html')
  .replace('<!-- MOBILE -->','')
  .replace('/* SHEET */',() => asset('style.css') + '\n' + asset('agents.css') + '\n' + agentIcons())
  .replace('/* SCRIPT */',() => calendarScript + '\n;\n' + asset('agents.js') +
    (updates ? '\n;\n' + asset('updates.js') : '')) : template(false);
let offlineTemplate;

const profiles = new Map();
const workers = new Map();
let active = selectedProfile();
function lookup(id) {
  if (!profiles.has(id)) {
    const p = {id,account:lastAccount(id),revision:Date.now(),checked:0,updated:0,local:{}};
    profiles.set(id,p);
    readBinding(p);
  }
  return profiles.get(id);
}
const current = () => lookup(active);
const links = !localAgents && createDevices({lookup,refresh,view,html,localOnly:true});
let background;
function reportBackground(sites) {
  if (!desktop) return;
  const enabled = links.stayOpen() || (sites || enabledSites()).includes(active);
  if (enabled === background) return;
  background = enabled;
  console.log('atlas:background=' + Number(enabled));
}

function readBinding(p) {
  const scope = (p.account.key && load('binding-' + p.account.key)) || null;
  if (scope === p.scope) return;
  p.scope = scope;
  p.local = {};
  if (scope) {
    const rows = Object.values(load(indexKey(scope), {}));
    const days = summarize(rows,scope);
    p.local = {days,digest:makeDigest(rows,scope,days)};
  }
  p.updated = 0;
  p.revision++;
}

const reasons = {
  timeout:'读取 Codex 用量超时，请检查网络后重试。',
  network:'无法连接 Codex，请检查网络后重试。',
  expired:'Codex 登录已失效，请在电脑上重新登录。',
  rpc:'Codex 未能返回用量，请检查登录状态和 CLI 版本。',
  profile:'账号和工作区信息不匹配，请检查 Codex 登录。'
};
function view(p, remote = false, snapshot = false) {
  const {account,scope,local} = p;
  const site = !snapshot && !remote && siteInfo(p);
  return {
    today:dayOf(Date.now()), timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
    revision:p.revision, snapshot, remote, synced:account.synced, status:account.status,
    profileId:snapshot || remote ? null : p.id,
    label:snapshot ? null : account.label, plan:snapshot ? null : account.plan,
    syncing:!snapshot && !!p.syncing, scanning:!snapshot && workers.has(scope), bound:!!scope,
    publishing:!!site?.sending, published:site?.updated || null,
    publishError:site?.auto && (site.message || p.uploadFailure) || null,
    syncError:!snapshot && reasons[account.reason] || null,
    cloud:account.days || {}, ...links.projects(p,remote), errors:local.errors || 0
  };
}
function html(state, brief = false, language = 'en') {
  if (brief && state.agent?.id !== 'overview') {
    state.redacted = true;
    state.local = Object.fromEntries(Object.entries(state.local).map(([date, projects]) =>
      [date, projects.map(({name, tokens}) => ({name, tokens}))]));
  }
  const data = JSON.stringify(state).replaceAll('<', '\\u003c');
  let page = state.snapshot ? (offlineTemplate ||= template(true)) : liveTemplate;
  if (state.snapshot) {
    const lang = language === 'zh-CN' ? 'zh-CN' : 'en';
    page = page.replace('<html lang="en">','<html lang="' + lang + '" data-export-language="' + lang + '">');
  }
  return page.replace('/* STATE */', () => data);
}

function publishWhenReady(p) {
  if (p.syncing || workers.has(p.scope)) return;
  const force = !!p.forceUpload;
  p.forceUpload = false;
  if (!siteInfo(p)?.auto) return;
  p.uploadFailure = null;
  void publish(p,view(p,true,true),undefined,force).catch(() => {
    p.uploadFailure = '无法保存网站更新，请检查本机文件权限。';
  });
}

function updateLocal(p) {
  const {scope} = p;
  if (!scope || workers.has(scope)) return;
  const worker = new Worker(new URL('./lib/sessions.mjs',import.meta.url), {workerData:{scope}});
  workers.set(scope,worker);
  const each = cb => {
    for (const item of profiles.values()) if (item.scope === scope) cb(item);
  };
  worker.on('message',result => each(item => {
    item.local = result;
    if (result.changed || result.scanning || result.errors) item.revision++;
  }));
  worker.on('error',() => each(item => { item.local.errors = 1; item.revision++; }));
  worker.on('exit',() => {
    workers.delete(scope);
    each(item => { item.updated = Date.now(); publishWhenReady(item); });
  });
}

async function updateCloud(p) {
  if (p.syncing) return;
  p.syncing = true;
  try {
    p.account = await syncAccount(p.id);
  } catch (e) {
    p.account = {...lastAccount(p.id), status:e.message === 'cli' ? 'cli' : 'offline',reason:e.message};
  } finally {
    readBinding(p);
    if (Date.now() - p.updated > 15000) updateLocal(p);
    p.checked = Date.now();
    p.syncing = false;
    p.revision++;
    publishWhenReady(p);
  }
}

function refresh(p,force = false) {
  const retry = p.account.status === 'online' ? 600000 : 30000;
  if (force) p.forceUpload = true;
  if (force || Date.now() - p.updated > 25000) updateLocal(p);
  if (force || Date.now() - p.checked >= retry) void updateCloud(p);
}

async function manage(req,res) {
  const {action,id,role,link,ip,profileId} = await readJSON(req);
  const p = current();
  // A stale tab must not create a pairing for a newly selected profile.
  if (profileId !== active) return json(res,{error:'changed'},409);
  switch(action) {
    case 'list': return json(res,{profiles:listProfiles(),id:active,sharing:{
      ...links.info(p), manual:p.scope && load('manual-' + p.account.key) === p.scope
    }});
    case 'site': return json(res,{site:siteInfo(p)});
    case 'exportSite':
      if (p.syncing || workers.has(p.scope) || p.account.status !== 'online') throw new Error('sync');
      return json(res,exportSite(p,view(p,true,true)));
    case 'access': return json(res,await siteAccess(p,link));
    case 'stopSite': {
      const site = siteInfo(p);
      if (site) configure(site.id,null);
      break;
    }
    case 'bind': {
      if (p.syncing || p.account.status !== 'online') throw new Error('sync');
      if (!p.account.key || p.scope || typeof id !== 'string') throw new Error('binding');
      const scope = threadScope(id);
      if (!scope) throw new Error('thread');
      if (listProfiles().some(other => other.id !== active &&
        load('binding-' + lastAccount(other.id).key) === scope)) throw new Error('conflict');
      // A legacy CLI has no workspace metadata. The user explicitly chooses
      // an existing local thread. This never replaces an automatic binding.
      links.forget(active);
      stopPublishing(active);
      save('manual-' + p.account.key,scope);
      save('binding-' + p.account.key,scope);
      readBinding(p);
      refresh(p);
      break;
    }
    case 'unbind':
      if (!p.scope || load('manual-' + p.account.key) !== p.scope) throw new Error('binding');
      links.forget(active);
      stopPublishing(active);
      save('binding-' + p.account.key,null);
      save('manual-' + p.account.key,null);
      readBinding(p);
      break;
    case 'select':
      active = selectProfile(id);
      refresh(current(),true);
      break;
    case 'remove':
      if (profiles.get(id)?.syncing) throw new Error('busy');
      await removeProfile(id);
      profiles.delete(id);
      links.forget(id);
      stopPublishing(id);
      break;
    case 'enable': await links.enable(ip); break;
    case 'disable': links.disable(); break;
    case 'invite': return json(res,await links.invitation(p,role));
    case 'cancelInvite': links.cancel(); break;
    case 'revoke': links.revoke(p,id); break;
    default: return deny(res);
  }
  return json(res,{ok:true});
}

function localSnapshot() {
  const {agents:list,overview,workspaces,profileId,exportId,...state} = agents.view();
  return {...state,snapshot:true,scanning:false,agent:{name:state.agent.name,id:state.agent.id}};
}

async function serve(req,res) {
  if (req.headers.host !== '127.0.0.1:' + port) return deny(res);
  if (desktopEntry(req,res)) return;
  if ((req.headers.origin && req.headers.origin !== url) ||
      req.headers['sec-fetch-site'] === 'cross-site') return deny(res);
  if (mobileAsset(req,res)) return;
  if (req.method === 'GET' && req.url === '/health') return respond(res,200,'text/plain','token-atlas');
  if (agents) {
    if (req.method === 'GET' && req.url === '/') {
      agents.refresh();
      return respond(res,200,'text/html',html(agents.view()));
    }
    if (req.method === 'GET' && /^\/snapshot(?:\?|$)/.test(req.url)) {
      const query = new URL(req.url,url).searchParams;
      if (query.has('source') && query.get('source') !== agents.view().exportId)
        return respond(res,409,'text/plain',query.get('lang') === 'zh-CN' ?
          '应用或工作区已切换，请重新导出。' : 'The app or workspace changed. Export the snapshot again.');
      const state = localSnapshot();
      res.setHeader('Content-Disposition','attachment; filename="Token-Atlas-' + state.agent.id + '-' + state.today + '.html"');
      return respond(res,200,'text/html',html(state,query.get('brief') === '1',query.get('lang')));
    }
    if (req.headers['x-atlas'] !== '1') return deny(res);
    if (updates && req.url === '/updates') {
      if (req.method === 'GET') return json(res,updates.automatic());
      if (req.method !== 'POST' || req.headers.origin !== url ||
          req.headers['sec-fetch-site'] !== 'same-origin') return deny(res);
      const {action,version} = await readJSON(req,256);
      return json(res,updates.action(action,version));
    }
    if (req.url === '/api' && ['GET','POST'].includes(req.method)) {
      agents.refresh(req.method === 'POST');
      return json(res,agents.view());
    }
    if (req.method === 'POST' && req.url === '/agents') {
      return json(res,await agents.action(await readJSON(req,2048)));
    }
    return respond(res,404,'text/plain','Not found');
  }
  if (req.method === 'GET' && req.url === '/') {
    refresh(current());
    return respond(res,200,'text/html',html(view(current())));
  }
  if (req.method === 'GET' && /^\/snapshot(?:\?|$)/.test(req.url)) {
    const query = new URL(req.url,url).searchParams;
    res.setHeader('Content-Disposition','attachment; filename="Token-Atlas-' + dayOf(Date.now()) + '.html"');
    return respond(res,200,'text/html',html(view(current(),false,true),query.get('brief') === '1',query.get('lang')));
  }
  if (req.headers['x-atlas'] !== '1') return deny(res);
  if (req.url === '/api' && ['GET','POST'].includes(req.method)) {
    refresh(current(),req.method === 'POST');
    return json(res,view(current()));
  }
  if (req.method === 'POST' && req.url === '/manage') {
    await manage(req,res);
    if (res.statusCode === 200) reportBackground();
    return;
  }
  respond(res,404,'text/plain','Not found');
}

function launch() {
  const [app, args] = process.platform === 'win32'
    ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url + '/']]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url + '/']];
  const browser = spawn(app, args, { detached: true, stdio: 'ignore', windowsHide: true });
  browser.on('error', () => console.error('Open this address in your browser ' + url));
  browser.unref();
}

if (flags.has('--web-address')) {
  const [, , ,id,address] = process.argv;
  setSiteAddress(id,address);
  console.log('Personal site address saved.');
} else if (flags.has('--web-sync')) {
  const [id,target] = process.argv.slice(3);
  try {
    if (!id || !target || process.argv.length !== 5) throw new Error('usage');
    configure(id,target === 'off' ? null : target);
    console.log(target === 'off' ? 'Site sync disabled.' : 'Encrypted sync configured. Check upload status in Token Atlas.');
  } catch {
    console.error('Check the site ID and destination. Run node server.mjs --web-sync SITE_ID user@host:/var/www/atlas');
    process.exitCode = 1;
  }
} else if (flags.has('--web')) {
  const p = current();
  const fresh = await syncAccount(p.id);
  if (!fresh.key || fresh.key !== p.account.key || fresh.status !== 'online') throw new Error('Open classic mode and sync your account first.');
  p.account = fresh;
  readBinding(p);
  if (p.scope) p.local = await scan(p.scope);
  const site = exportSite(p,view(p,true,true));
  console.log('Encrypted site saved to ' + site.folder);
} else if (flags.has('--bind')) {
  const a = await syncAccount();
  if (!a.key || !bindCurrentThread(a.key)) throw new Error('Could not link this Codex session to the current account.');
  console.log('Local session linked.');
} else if (flags.has('--snapshot')) {
  const p = agents ? null : current();
  if (p?.scope) p.local = await scan(p.scope);
  writeFileSync(join(dataRoot,'Token Atlas.private.html'),html(agents ? localSnapshot() : view(p,false,true)),{mode:0o600});
  console.log('Offline snapshot saved.');
} else {
  const openBrowser = !desktop && flags.has('--open');
  const server = http.createServer((req,res) => {
    serve(req,res).catch(e => {
      const known = ['changed','busy','cli','revoked','account','address','binding','self','identity','invite','certificate','sync','conflict','thread','profile','offline','webAddress'];
      if (!res.headersSent) json(res,{error:known.includes(e.message) ? e.message : 'invalid'},400);
      else res.destroy();
    });
  });
  server.on('error', async error => {
    if (error.code === 'EADDRINUSE' && openBrowser) {
      try {
        const health = await fetch(url + '/health', { redirect: 'error', signal: AbortSignal.timeout(1500) });
        if (await health.text() === 'token-atlas') { launch(); return; }
      } catch {}
    }
    console.error('Could not start Token Atlas. The port may already be in use.', error.code);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    if (desktop) {
      // The tray process owns the only writer. EOF also covers a crashed host.
      // Start reading after bind so an occupied port can fail immediately.
      let ack = '', closing = false;
      if (updates) process.stdin.on('data',chunk => { ack = (ack+chunk).slice(0,16); });
      const stop = () => {
        if (closing) return;
        closing = true;
        if (!updates) process.exit(0);
        server.close();
        server.closeAllConnections();
        agents.close();
        updates.close(ack === 'apply\n').then(()=>process.exit(0),()=>process.exit(1));
      };
      process.stdin.once('end',stop).once('error',stop).resume();
    }
    console.log(desktop ? 'atlas:ready' : 'Token Atlas  ' + url);
    if (openBrowser) launch();
    if (agents) {
      if (desktop) console.log('atlas:background=0');
      agents.refresh();
      if (updates) setTimeout(updates.automatic,1500).unref();
      return;
    }
    refresh(current());
    void links.resume().then(() => reportBackground());
    // Only the opted-in local account gets background reads and uploads.
    const pollSites = () => {
      const sites = enabledSites();
      reportBackground(sites);
      for (const id of new Set(sites)) {
        if (id !== active) continue;
        const p = lookup(id);
        refresh(p);
        publishWhenReady(p);
      }
    };
    pollSites();
    setInterval(pollSites,30000).unref();
  });
}
