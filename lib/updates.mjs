// Standalone Windows only. The renderer can ask for a check or accept the
// displayed version. It cannot supply download URLs, executable paths or keys.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';
import { prepareSwap, backupOriginal, finishSwap, removeStaged } from './update-install.mjs';

export const publisher = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEiugBp8g0g2oIacXu2vePscE9lrUig+HtoKqFbHEm18xSzIoHGa/ZBgU1JFYbV5z/ChOSSSeLLSFvKzJxcdkZWg==';
const trustedKey = createPublicKey({key:Buffer.from(publisher,'base64'),type:'spki',format:'der'});
const repo = 'Arctic927/token-atlas';
const latest = 'https://api.github.com/repos/' + repo + '/releases/latest';
const binary = 'Token-Atlas-windows-x64.exe';
const hosts = new Set(['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
const interval = 12 * 3600_000;

function requireValid(ok) {
  if (!ok) throw new Error('invalid');
}
function versionParts(value) {
  requireValid(typeof value === 'string' && /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(value));
  return value.split('.').map(Number);
}
export function newer(a,b) {
  const [x,y,z] = versionParts(a), [i,j,k] = versionParts(b);
  return (x-i || y-j || z-k) > 0;
}

async function get(url,signal,request) {
  for (let i=0;i<4;++i) {
    const response = await request(url,{signal,redirect:'manual',credentials:'omit',
      headers:{'User-Agent':'Token-Atlas-Windows','Accept':url === latest ? 'application/vnd.github+json' : 'application/octet-stream'}});
    if (response.status === 200 && response.body) return response.body;
    await response.body?.cancel();
    if (response.status === 403 || response.status === 429) throw new Error('limit');
    if (![301,302,303,307,308].includes(response.status)) throw new Error('network');
    const location = response.headers.get('location');
    requireValid(location && url !== latest);
    const target = new URL(location,url);
    requireValid(target.protocol === 'https:' && !target.port && !target.username &&
      !target.password && hosts.has(target.hostname));
    url = target.href;
  }
  throw new Error('invalid');
}

async function small(url,limit,signal,request) {
  const chunks = [];
  let bytes = 0;
  for await (const part of await get(url,signal,request)) {
    bytes += part.byteLength;
    requireValid(bytes <= limit);
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

// Bind version, architecture, size and hash to the same detached signature.
// Unsigned releases and previews never qualify for in-place installation.
export async function findUpdate(current,request=fetch,key=trustedKey,signal=AbortSignal.timeout(16000)) {
  const json = await small(latest,256*1024,signal,request);
  let data;
  try { data = JSON.parse(json.toString('utf8')); } catch { throw new Error('invalid'); }
  requireValid(data?.draft === false && data.prerelease === false && typeof data.tag_name === 'string' &&
    data.tag_name.startsWith('v'));
  const version = data.tag_name.slice(1);
  if (!newer(version,current)) return null;
  requireValid(Array.isArray(data.assets));
  const url = 'https://github.com/' + repo + '/releases/download/v' + version + '/' + binary;
  const asset = suffix => {
    const found = data.assets.filter(a => a?.name === binary+suffix);
    requireValid(found.length === 1 && found[0].state === 'uploaded' && found[0].browser_download_url === url+suffix);
    return found[0];
  };
  const {size,digest} = asset('');
  requireValid(Number.isSafeInteger(size) && size > 0 && size <= 128*1024*1024 &&
    typeof digest === 'string' && /^sha256:[a-f0-9]{64}$/.test(digest) && asset('.sig').size === 64);
  const sha = digest.slice(7);
  const signature = await small(url+'.sig',64,signal,request);
  const signed = Buffer.from(['Token Atlas Windows x64',version,size,sha].join('\n'));
  requireValid(signature.length === 64 && verify('sha256',signed,{key,dsaEncoding:'ieee-p1363'},signature));
  return {version,size,sha,url};
}

async function download(release,path,signal,request,state) {
  const file = await open(path,'wx',0o600);
  try {
    const hash = createHash('sha256');
    for await (const block of await get(release.url,signal,request)) {
      requireValid(state.received + block.byteLength <= release.size);
      await file.writeFile(block);
      hash.update(block);
      state.received += block.byteLength;
    }
    state.phase = 'verifying';
    requireValid(state.received === release.size && hash.digest('hex') === release.sha);
    await file.sync();
  } catch (e) {
    await file.close();
    await unlink(path).catch(()=>{});
    throw e;
  }
  await file.close();
}

function reason(e) {
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return 'timeout';
  if (['invalid','limit','busy','permission','install'].includes(e.message)) return e.message;
  if (['EPERM','EACCES','EROFS'].includes(e.code)) return 'permission';
  if (e.code === 'ENOSPC') return 'space';
  if (['EBUSY','EEXIST'].includes(e.code)) return 'busy';
  return e.syscall && e.path ? 'install' : 'network';
}

export function createUpdater({current,exe,notify,result,request=fetch,key=trustedKey}) {
  let release, staged, pending, closed = false, last = result ? Date.now() : 0;
  const state = {current,latest:null,phase:result === 'installed' ? 'installed' : result === 'rollback' ? 'error' : 'idle',
    error:result === 'rollback' ? 'rollback' : '',received:0,size:0};
  const view = () => ({...state});
  const controller = new AbortController();
  const timeout = ms => AbortSignal.any([controller.signal,AbortSignal.timeout(ms)]);
  async function check() {
    release = null;
    last = Date.now();
    Object.assign(state,{phase:'checking',error:'',latest:null,received:0,size:0});
    release = await findUpdate(current,request,key,timeout(16000));
    if (release) Object.assign(state,{phase:'available',latest:release.version,size:release.size});
    else state.phase = 'current';
  }
  async function install() {
    Object.assign(state,{phase:'downloading',received:0,error:''});
    const files = await prepareSwap(exe,release.sha);
    await download(release,files.next,timeout(240000),request,state);
    staged = files;
    await backupOriginal(files);
    if (closed) return;
    state.phase = 'restarting';
    notify();
  }
  function action(name,version) {
    if (closed || pending || staged) return view();
    if (name === 'install' && (!release || state.phase !== 'available' || version !== release.version)) return view();
    if (!['check','install'].includes(name)) throw new Error('invalid');
    pending = (name === 'check' ? check() : install()).catch(async e => {
      if (staged) await removeStaged(staged);
      staged = null;
      Object.assign(state,{phase:'error',error:reason(e)});
    }).finally(()=>{ pending = null; });
    return view();
  }
  function automatic() {
    if (Date.now()-last >= interval) action('check');
    return view();
  }
  async function close(accepted) {
    closed = true;
    controller.abort();
    await pending;
    if (!staged) return;
    if (!accepted) return removeStaged(staged);
    await finishSwap(staged);
  }
  return {view,automatic,action,close};
}
