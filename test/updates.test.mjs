import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createUpdater, findUpdate, newer } from '../lib/updates.mjs';

const current = '1.9.0', version = '1.10.0';
const latest = 'https://api.github.com/repos/Arctic927/token-atlas/releases/latest';
const name = 'Token-Atlas-windows-x64.exe';
const url = 'https://github.com/Arctic927/token-atlas/releases/download/v' + version + '/' + name;
const old = Buffer.from('MZ previous version');
const next = Buffer.from('MZ newly downloaded version');
const size = next.length;
const sha = createHash('sha256').update(next).digest('hex');
const { publicKey:key, privateKey } = generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const signature = sign('sha256',Buffer.from(['Token Atlas Windows x64',version,size,sha].join('\n')),
  {key:privateKey,dsaEncoding:'ieee-p1363'});

function offer() {
  return {draft:false,prerelease:false,tag_name:'v'+version,assets:[
    {name,state:'uploaded',size,digest:'sha256:'+sha,browser_download_url:url},
    {name:name+'.sig',state:'uploaded',size:64,browser_download_url:url+'.sig'}
  ]};
}

function github(data=offer(),sig=signature,download=()=>new Response(next)) {
  const calls = [];
  async function request(target,options) {
    calls.push(target);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'manual');
    if (target === latest) return Response.json(data);
    if (target === url+'.sig') return sig instanceof Response ? sig : new Response(sig);
    assert.equal(target,url);
    return download(options.signal);
  }
  return {calls,request};
}

test('compare stable versions numerically and skip current or older releases without fetching assets',async()=>{
  assert.equal(newer('2.0.0','1.99.99'),true);
  assert.equal(newer(version,current),true);
  assert.equal(newer('1.9.1',current),true);
  for (const value of ['1.0','1.9.01','v1.9.0','1.10.1-beta','2.0.0/extra','2.0.0+build']) {
    assert.throws(()=>newer(value,current),/invalid/);
  }
  for (const installed of [version,'2.0.0']) {
    const {request,calls} = github({...offer(),assets:[]});
    assert.equal(await findUpdate(installed,request,key),null);
    assert.deepEqual(calls,[latest]);
  }
});

test('require published, unique and correctly signed Windows assets from the expected repository',async()=>{
  const valid = github();
  assert.deepEqual(await findUpdate(current,valid.request,key),{version,size,sha,url});
  assert.deepEqual(valid.calls,[latest,url+'.sig']);
  for (const change of [
    d=>d.draft=true, d=>d.prerelease=true, d=>d.tag_name='v2.0.0-rc',
    d=>d.assets.pop(), d=>d.assets.push(d.assets[0]), d=>d.assets[0].state='new',
    d=>d.assets[0].browser_download_url='https://example.com/file.exe',
    d=>d.assets[0].size=0, d=>d.assets[0].size=Number.MAX_SAFE_INTEGER,
    d=>d.assets[0].size++, d=>d.assets[0].digest='sha256:'+'1'.repeat(64),
    d=>d.assets[0].digest='invalid', d=>d.assets[1].size=65
  ]) {
    const data = offer();
    change(data);
    await assert.rejects(findUpdate(current,github(data).request,key),/invalid/);
  }
  for (const sig of [Buffer.alloc(64),signature.subarray(0,63),Buffer.alloc(65)]) {
    await assert.rejects(findUpdate(current,github(offer(),sig).request,key),/invalid/);
  }
  await assert.rejects(findUpdate(current,github().request),/invalid/); // A test key cannot sign official builds.
});

test('only follow asset redirects to GitHub over HTTPS',async()=>{
  for (const location of ['http://github.com/file','https://github.com.example.org/file',
    'https://example.org@github.com/file','https://github.com:444/file']) {
    const {request,calls} = github(offer(),Response.redirect(location));
    await assert.rejects(findUpdate(current,request,key),/invalid/);
    assert.deepEqual(calls,[latest,url+'.sig']);
  }
  const cdn = 'https://release-assets.githubusercontent.com/file';
  const {request} = github(offer(),Response.redirect(cdn));
  const follow = (target,opts)=>target===cdn ? new Response(signature) : request(target,opts);
  assert.equal((await findUpdate(current,follow,key)).version,version);
  await assert.rejects(findUpdate(current,async()=>Response.redirect(cdn),key),/invalid/);
});

async function waitFor(updater,phase,received) {
  for (let i=0;i<500;i++) {
    const state = updater.view();
    if (state.phase===phase && (received===undefined || received===state.received)) return state;
    if (state.phase==='error') break;
    await delay(10);
  }
  assert.fail('Expected '+phase+', saw '+JSON.stringify(updater.view()));
}

async function fixture(t,download) {
  const dir = await mkdtemp(join(tmpdir(),'atlas-update-'));
  const base = 'My Atlas.exe', exe = join(dir,base);
  const {request,calls} = github(offer(),signature,download);
  let notices = 0;
  const updater = createUpdater({current,exe,key,request,notify:()=>notices++});
  t.after(async()=>{
    try {
      await updater.close(false);
      assert.deepEqual(await readFile(exe),old);
      assert.deepEqual(await readdir(dir),[base]);
    } finally { await rm(dir,{recursive:true,force:true,maxRetries:5}); }
  });
  await writeFile(exe,old);
  assert.equal(updater.automatic().phase,'checking');
  await waitFor(updater,'available');
  assert.equal(updater.automatic().phase,'available');
  assert.deepEqual(calls,[latest,url+'.sig']);
  return {updater,exe,calls,notices:()=>notices};
}

test('wait for the matching click, report progress, signal restart once and clean up unapproved swaps',async t=>{
  let stream;
  const {updater,exe,calls,notices} = await fixture(t,()=>new Response(new ReadableStream({
    start(controller) { stream=controller; controller.enqueue(next.subarray(0,4)); }
  })));
  assert.equal(updater.action('install','1.11.0').phase,'available');
  assert.equal(updater.action('install',version).phase,'downloading');
  assert.equal((await waitFor(updater,'downloading',4)).size,size);
  updater.action('install',version);
  updater.action('check');
  assert.equal(notices(),0);
  stream.enqueue(next.subarray(4));
  stream.close();
  await waitFor(updater,'restarting',size);
  assert.equal(notices(),1);
  assert.deepEqual(calls,[latest,url+'.sig',url]);
  assert.deepEqual(await readFile(exe),old);
});

test('reject truncated, oversized or changed downloads without touching the running file',async t=>{
  for (const body of [next.subarray(0,size-1),Buffer.concat([next,next]),Buffer.alloc(size)]) {
    const {updater,notices} = await fixture(t,()=>new Response(body));
    updater.action('install',version);
    assert.equal((await waitFor(updater,'error')).error,'invalid');
    assert.equal(notices(),0);
  }
});

test('closing during the transfer cancels the request and removes the partial download',async t=>{
  const {updater,notices} = await fixture(t,signal=>new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(next.subarray(0,4));
      signal.addEventListener('abort',()=>controller.error(signal.reason),{once:true});
    }
  })));
  updater.action('install',version);
  await waitFor(updater,'downloading',4);
  await updater.close(false);
  assert.equal(notices(),0);
});

test('surface check failures and allow explicit retries without automatic polling loops',async()=>{
  const replies = [new Response(null,{status:429}),new Response(null,{status:503}),Response.json({...offer(),tag_name:'v'+current})];
  const updater = createUpdater({current,key,request:async()=>replies.shift()});
  for (const reason of ['limit','network']) {
    updater.action('check');
    assert.equal((await waitFor(updater,'error')).error,reason);
    assert.equal(updater.automatic().phase,'error');
  }
  updater.action('check');
  assert.equal((await waitFor(updater,'current')).error,'');
  await updater.close(false);
});
