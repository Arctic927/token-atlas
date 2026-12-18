import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { destination, transferPlan } from '../lib/site.mjs';

test('SFTP batch checks the directory marker and only transfers encrypted usage', () => {
  const id = 'f123456789ab';
  const plan = transferPlan(id,'viewer@atlas:/srv/www/calendar/');
  assert.equal(plan.host,'viewer@atlas');
  assert.deepEqual(plan.commands.trim().split('\n'),[
    'cd /srv/www/calendar','ls atlas-f123456789ab.txt','put usage.bin usage-f123456789ab.tmp',
    'chmod 644 usage-f123456789ab.tmp','rename usage-f123456789ab.tmp usage.bin','bye'
  ]);
  for (const value of ['-h:/site','user:pass@host:/site','host:/dir/../etc','host:/site\nput other',
    'host:/','host:relative','host:/dir with spaces','host:/site;bye']) {
    assert.throws(() => destination(value));
  }
  assert.throws(() => transferPlan('not-an-id','atlas:/site'));
});

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'atlas-site-'));
  t.after(() => rm(dir,{recursive:true,force:true,maxRetries:5}));
  for (const name of ['lib','web']) cpSync(new URL('../' + name,import.meta.url),join(dir,name),{recursive:true});
  const app = await import(pathToFileURL(join(dir,'lib/site.mjs')));
  const p = {id:'default',account:{key:'private-account',status:'online'},scope:'scope',local:{},checked:1};
  const view = {today:'2026-12-17',cloud:{'2026-12-17':21},local:{},status:'online'};
  const site = app.exportSite(p,view);
  const folder = join(dir,site.folder);
  return {app,p,view,site,folder};
}

test('site export keeps keys private, isolates accounts and retries only approved uploads', async t => {
  const {app,p,view,site,folder} = await fixture(t);
  const {key} = await app.siteAccess(p);
  assert.equal(app.siteInfo(p).address,'');
  assert.equal(app.setSiteAddress(site.id,'https://192.0.2.5:8443/app/index.html'),'https://192.0.2.5:8443/app/');
  assert.equal(app.siteInfo(p).address,'https://192.0.2.5:8443/app/');
  assert.ok(!JSON.stringify(app.siteInfo(p)).includes(key));
  assert.equal((await app.siteAccess(p,'https://example.org/atlas')).link,
    'https://example.org/atlas/#key=' + key);
  for (const url of ['http://example.org/','https://u:p@example.org/','https://example.org/?key=1',
    'https://example.org/#key=' + key,'https://example.org/' + key]) {
    await assert.rejects(app.siteAccess(p,url));
    assert.throws(() => app.setSiteAddress(site.id,url));
  }
  assert.equal(app.siteInfo(p).address,'https://192.0.2.5:8443/app/');
  assert.equal(readdirSync(folder).length,5);
  for (const f of readdirSync(folder)) {
    const bytes = readFileSync(join(folder,f));
    assert.ok(!bytes.includes(key) && !bytes.includes('private-account'));
  }
  const sent = [];
  const send = async (id,host) => sent.push([id,host]);
  await app.publish(p,view,send);
  assert.equal(sent.length,0);
  app.configure(site.id,'atlas:/site');
  for (const other of [{...p,scope:'other'},{...p,account:{...p.account,key:'other'}},{...p,id:'extra'}]) {
    assert.equal(app.siteInfo(other),null);
    await assert.rejects(app.siteAccess(other));
    await app.publish(other,view,send);
  }
  assert.equal(sent.length,0);
  await app.publish(p,view,async () => { throw new Error('offline'); });
  assert.equal(app.siteInfo(p).error,true);
  assert.match(app.siteInfo(p).message,/网络/);
  await app.publish(p,view,send);
  await app.publish(p,view,send);
  assert.deepEqual(sent,[[site.id,'atlas:/site']]);
  assert.equal(app.siteInfo(p).error,false);
  assert.equal(app.siteInfo(p).message,null);
  assert.ok(app.siteInfo(p).updated);
  await app.publish(p,view,send,true);
  assert.equal(sent.length,2);
  app.stopPublishing(p.id);
  await app.publish(p,{...view,cloud:{}},send);
  assert.equal(sent.length,2);
  assert.deepEqual(app.enabledSites(),[]);
});

test('upload failures reveal a short reason without echoing connection diagnostics', async t => {
  const {app,p,view,site} = await fixture(t);
  app.configure(site.id,'viewer@atlas:/site');
  for (const [detail,expected] of [
    ['Connection timed out', /超时/],
    ['Could not resolve hostname',/网络/],
    ['Connection refused',/网络/],
    ['Host key verification failed.',/指纹/],
    ['Permission denied (publickey,password).',/登录/],
    ['Permission denied',/目录权限/],
    ['No such file or directory',/路径/],
    ['Can\'t ls: "/site/atlas-' + site.id + '.txt" not found',/标记/],
    ['disk quota exceeded',/存储空间/],
    ['unexpected SFTP error',/配置/]
  ]) {
    await app.publish(p,view,async () => { throw new Error('private_user@host:/private_directory ' + detail); });
    const result = app.siteInfo(p);
    assert.equal(result.error,true);
    assert.equal(result.sending,false);
    assert.match(result.message,expected);
    assert.doesNotMatch(result.message,/private_|@host/);
    assert.equal(result.updated,undefined);
  }
});

test('an in-flight upload coalesces duplicate polls, retains newest data and respects disabling', async t => {
  const {app,p,view,site} = await fixture(t);
  app.configure(site.id,'atlas:/site');
  const gate = Promise.withResolvers();
  const first = app.publish(p,view,() => gate.promise);
  assert.equal(app.siteInfo(p).sending,true);
  const sent = [];
  const changed = n => ({...view,cloud:{[view.today]:n}});
  const duplicate = app.publish(p,view,async () => sent.push(21),true);
  const intermediate = app.publish(p,changed(43),async () => sent.push(43));
  const latest = app.publish(p,changed(55),async () => sent.push(55));
  assert.deepEqual(sent,[]);
  gate.resolve();
  await Promise.all([first,duplicate,intermediate,latest]);
  assert.deepEqual(sent,[55]);
  assert.equal(app.siteInfo(p).sending,false);
  const later = Promise.withResolvers();
  const started = app.publish(p,view,() => later.promise,true);
  const waiting = app.publish(p,changed(95),async () => sent.push(95));
  app.stopPublishing(p.id);
  later.resolve();
  await Promise.all([started,waiting]);
  assert.deepEqual(sent,[55]);
  assert.equal(app.siteInfo(p).auto,false);
  assert.equal(app.siteInfo(p).updated,undefined);
});
