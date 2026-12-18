import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { mkdirSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { root, load, save, hash } from './storage.mjs';
import { seal, buildSite } from './mirror.mjs';

const siteId = /^[0-9a-f]{12}$/;
const parent = 'Token Atlas Web';
const sitePath = id => join(root,parent,id);
const belongs = (p,site) => p.account.key && site.profile === p.id &&
  site.account === p.account.key && site.scope === p.scope;
const sites = () => load('web-sites',[]);
const resolveSite = p => sites().find(x => belongs(p,x));
const config = id => load('sftp-' + id);
const working = new Map();
const stamps = new Map();
const problems = {
  unavailable:'电脑未找到 OpenSSH 的 SFTP 客户端，请检查安装。',
  identity:'服务器指纹未确认或已变更，请核对 SSH 主机密钥。',
  login:'服务器登录失败，请检查 SSH 账号和密钥授权。',
  path:'网站目录不存在，请检查 SFTP 目标路径。',
  marker:'找不到站点标记文件，请确认上传了对应账号的完整网页。',
  permission:'服务器拒绝读写，请检查站点目录权限。',
  timeout:'上传超时，请检查网络后重试。',
  network:'无法连接服务器，请检查网络和服务器地址。',
  storage:'服务器存储空间不足，请清理后重试。',
  local:'无法更新电脑上的加密文件，请检查磁盘空间和文件权限。',
  site:'本机网站文件不完整，请重新生成网页。',
  transfer:'数据上传失败，请检查服务器的 SFTP 配置后重试。'
};

// Persist only a fixed reason code. OpenSSH diagnostics may contain the user's
// name, hosts, fingerprints or paths, which must not reach browser responses.
function failureReason(error) {
  const why = String(error?.message || '');
  if (error?.code === 'ENOENT') return 'unavailable';
  if (/host key verification failed|host identification has changed|host key is known|offending .* key|no matching host key/i.test(why)) return 'identity';
  if (/authentication failed|permission denied\s*\(|no supported authentication|too many authentication|load key |sign_and_send_pubkey|bad permissions.*private key/i.test(why)) return 'login';
  if (/ENOSPC|no space left|disk quota exceeded/i.test(why)) return 'storage';
  if (/permission denied|access denied|read.only file system|operation not permitted/i.test(why)) return 'permission';
  if (/timed? ?out/i.test(why) || error?.code === 'ETIMEDOUT') return 'timeout';
  if (/no such file|not a directory|not found|couldn't (?:stat|canonicalize|ls)|can't ls/i.test(why)) {
    return /atlas-[\da-f]{12}\.txt|(?:couldn't|can't) ls/i.test(why) ? 'marker' : 'path';
  }
  if (/offline|could not resolve|connection (?:refused|reset|closed|aborted)|connect to host|no route to host|network is unreachable|broken pipe/i.test(why)) return 'network';
  return 'transfer';
}

function atomic(file,content) {
  const temp = file + '.' + process.pid + '.tmp';
  writeFileSync(temp,content,{mode:0o600});
  renameSync(temp,file);
}

export function siteInfo(p) {
  const site = resolveSite(p);
  if (!site) return null;
  const transfer = config(site.id);
  return {id:site.id,folder:join(parent,site.id),auto:!!transfer,updated:transfer?.last,
    address:load('site-url-' + site.id,''), error:!!transfer?.error,
    message:transfer?.error ? problems[transfer.reason] || problems.transfer : null,
    sending:working.has(site.id)};
}

export function exportSite(p,view) {
  if (!p.account.key) throw new Error('sync');
  const site = resolveSite(p) || {
    id:randomBytes(6).toString('hex'), profile:p.id, account:p.account.key,
    scope:p.scope, key:randomBytes(32).toString('base64url')
  };
  const folder = sitePath(site.id);
  mkdirSync(folder,{recursive:true,mode:0o700});
  for (const [name,content] of Object.entries(buildSite())) atomic(join(folder,name),content);
  atomic(join(folder,'atlas-' + site.id + '.txt'),'Token Atlas\n');
  atomic(join(folder,'usage.bin'),seal(view,site.key));
  if (!resolveSite(p)) save('web-sites',[...sites(),site]);
  stamps.delete(site.id);
  return siteInfo(p);
}

function siteAddress(site,address) {
  let base;
  try { base = new URL(address); } catch { throw new Error('webAddress'); }
  if (typeof address !== 'string' || base.protocol !== 'https:' || base.username || base.password ||
      /[?#]/.test(base.href) || base.href.includes(site.key) || base.href.length > 500) throw new Error('webAddress');
  if (base.pathname.endsWith('/index.html')) base.pathname = base.pathname.slice(0,-10);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  return base.href;
}

export function setSiteAddress(id,address) {
  const site = sites().find(s => s.id === id);
  if (!siteId.test(id) || !site) throw new Error('site');
  const url = siteAddress(site,address);
  save('site-url-' + id,url);
  return url;
}

export async function siteAccess(p,address) {
  const site = resolveSite(p);
  if (!site) throw new Error('changed');
  if (!address) return {key:site.key};
  const link = siteAddress(site,address) + '#key=' + site.key;
  const {default:qrcode} = await import('./qrcode.mjs');
  const qr = qrcode(0,'M');
  qr.addData(link);
  qr.make();
  return {link,qr:qr.createDataURL(6,24)};
}

// Only a local CLI command can enable sending to a specific SFTP destination.
// Reject shell, batch and option syntax. The public marker prevents accidentally
// overwriting a different site's usage.bin in an existing remote directory.
export function destination(value) {
  const match = /^((?:[A-Za-z0-9_][\w.-]*@)?[A-Za-z0-9][\w.-]*):((?:\/[a-zA-Z0-9_-][\w.-]*)+)\/?$/.exec(value);
  if (!match || value.length > 512) throw new Error('target');
  return {host:match[1],dir:match[2]};
}

export function configure(id,target) {
  if (!siteId.test(id) || !sites().some(s => s.id === id)) throw new Error('site');
  if (target) destination(target);
  save('sftp-' + id,target ? {target,revision:randomBytes(8).toString('hex')} : null);
  stamps.delete(id);
}
export function stopPublishing(profile) {
  for (const s of sites()) if (s.profile === profile && config(s.id)) configure(s.id,null);
}
export function enabledSites() {
  return sites().filter(s => config(s.id)).map(s => s.profile);
}
export function transferPlan(id,target) {
  if (!siteId.test(id)) throw new Error('site');
  const {host,dir} = destination(target);
  const temp = 'usage-' + id + '.tmp';
  return {host,commands:['cd ' + dir,'ls atlas-' + id + '.txt','put usage.bin ' + temp,'chmod 644 ' + temp,
    'rename ' + temp + ' usage.bin','bye',''].join('\n')};
}
function upload(id,target) {
  const {host,commands} = transferPlan(id,target);
  return new Promise((resolve,reject) => {
    const child = spawn(process.platform === 'win32' ?
      join(process.env.SystemRoot,'System32/OpenSSH/sftp.exe') : 'sftp',
      ['-b','-','-oLogLevel=ERROR','-oBatchMode=yes','-oStrictHostKeyChecking=yes','-oConnectTimeout=10',host], {
        cwd:sitePath(id),stdio:['pipe','ignore','pipe'],windowsHide:true,timeout:25000,
        env:{...process.env,LC_ALL:'C'}
      });
    let diagnostics = '', pipeError;
    child.stderr.setEncoding('utf8');
    child.stderr.on('data',chunk => { diagnostics = (diagnostics + chunk).slice(-4096); });
    child.on('error',reject);
    // Wait for close so an early stdin EPIPE cannot hide the actual SSH error.
    child.stdin.on('error',error => { pipeError = error; });
    child.once('close',code => {
      if (code === 0 && !pipeError) return resolve();
      reject(new Error(child.killed ? 'timeout' : diagnostics || 'sftp'));
    });
    child.stdin.end(commands);
  });
}

// Called only after both the account and session scans settle. A CLI switch,
// re-binding, profile removal or a missing site can never redirect an upload.
export async function publish(p,view,send = upload,force = false) {
  const site = resolveSite(p);
  if (!site || !p.checked || p.account.status !== 'online' || p.local.errors) return;
  const {id} = site;
  const job = config(id);
  if (!job) return;
  const configured = () => {
    const latest = config(id);
    return latest?.target === job.target && latest.revision === job.revision;
  };
  const stamp = hash(JSON.stringify([view.today,view.cloud,view.local,view.devices,view.synced]));
  const running = working.get(id);
  if (running) {
    // Coalesce duplicate polls. Keep only the most recent update arriving
    // during a transfer, and never forward it to a reconfigured destination.
    const ticket = running.waiting = Symbol();
    await running.done.promise;
    if (running.waiting !== ticket || !configured() || !belongs(p,site)) return;
    if (running.stamp !== stamp || running.revision !== job.revision)
      return publish(p,view,send,force);
    return;
  }
  if (!force && stamps.get(id) === stamp && job.last && !job.error) return;
  const done = Promise.withResolvers();
  working.set(id,{stamp,done,revision:job.revision});
  let reason = 'site';
  try {
    if (!existsSync(join(sitePath(id),'atlas-' + id + '.txt'))) throw new Error('site');
    reason = 'local';
    atomic(join(sitePath(id),'usage.bin'),seal(view,site.key));
    reason = null;
    await send(id,job.target);
    job.last = Date.now();
    job.error = false;
    delete job.reason;
    stamps.set(id,stamp);
  } catch (e) {
    job.error = true;
    job.reason = reason || failureReason(e);
  }
  finally {
    working.delete(id);
    done.resolve();
    if (configured()) save('sftp-' + id,job);
  }
}
