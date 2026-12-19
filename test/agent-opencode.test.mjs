import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { discover, scan } from '../lib/agent-opencode.mjs';

async function fixture(t, live = false) {
  const dir = await mkdtemp(join(tmpdir(),'atlas-opencode-'));
  const path = join(dir,'opencode.db');
  const db = live && new DatabaseSync(path);
  if (db) t.after(() => db.close());
  t.after(() => rm(dir,{recursive:true,force:true,maxRetries:5}));
  const previous = process.env.TOKEN_ATLAS_OPENCODE_DIR;
  process.env.TOKEN_ATLAS_OPENCODE_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.TOKEN_ATLAS_OPENCODE_DIR;
    else process.env.TOKEN_ATLAS_OPENCODE_DIR = previous;
  });
  return {dir,path,db};
}

const start = new Date(2026,4,3,23,59).getTime();
const next = new Date(2026,4,4,0,1).getTime();
const tokens = {input:100,output:30,reasoning:8,cache:{read:500,write:11}};
const text = {type:'text',text:'已完成星图界面的移动端适配，验证了日期切换和图标展开。'};
const message = {role:'assistant',time:{created:start},tokens,path:{cwd:'/work/StarMap'}};

async function legacy(dir) {
  const messages = join(dir,'storage','message','ses_a');
  const parts = join(dir,'storage','part','msg_a');
  await mkdir(messages,{recursive:true});
  await mkdir(parts,{recursive:true});
  await writeFile(join(messages,'msg_a.json'),JSON.stringify(message));
  await writeFile(join(parts,'prt_a.json'),JSON.stringify(text));
  await writeFile(join(parts,'prt_b.json'),JSON.stringify({type:'step-finish',tokens}));
  await writeFile(join(parts,'prt_c.json'),JSON.stringify({type:'reasoning',text:'完成了内部测试的模拟内容。'}));
}

test('OpenCode reads legacy message JSON and ignores repeated step-finish counters', async t => {
  const {dir} = await fixture(t);
  await legacy(dir);
  assert.deepEqual(await discover(),[dir]);
  const data = await scan([dir]);
  assert.equal(data.errors,0);
  assert.equal(data.files,1);
  assert.deepEqual(data.days['2026-05-03'],[{name:'StarMap',tokens:649,summary:'完成了星图界面的移动端适配。',preview:'星图界面的移动端适配'}]);
  assert.equal((await scan([dir],data.cache)).changed,false);
  assert.doesNotMatch(JSON.stringify(data),/msg_a|内部测试|日期切换|\/work/);
  process.env.TOKEN_ATLAS_OPENCODE_DIR = join(dir,'missing');
  assert.deepEqual(await discover(),[]);
});

test('OpenCode queries SQLite read-only, preferring migrated messages and explicit totals', async t => {
  const {dir,path} = await fixture(t);
  await legacy(dir);
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE session(id TEXT PRIMARY KEY,directory TEXT);' +
    'CREATE TABLE message(id TEXT PRIMARY KEY,session_id TEXT,time_created INTEGER,data TEXT);' +
    'CREATE TABLE part(id TEXT PRIMARY KEY,message_id TEXT,data TEXT);');
  db.prepare('INSERT INTO session VALUES (?,?)').run('ses_a','D:\\Work\\Chart');
  const insert = db.prepare('INSERT INTO message VALUES (?,?,?,?)');
  insert.run('msg_user','ses_a',start-1,JSON.stringify({role:'user',tokens}));
  insert.run('msg_private','ses_a',start,JSON.stringify({...message,tokens:{...tokens,total:641}}));
  const part = db.prepare('INSERT INTO part VALUES (?,?,?)');
  part.run('1','msg_private',JSON.stringify({type:'step-finish',tokens}));
  part.run('2','msg_private',JSON.stringify({type:'reasoning',text:'完成了内部测试的模拟内容。'}));
  part.run('3','msg_private',JSON.stringify({type:'text',synthetic:true,text:'完成了内部测试的模拟任务。'}));
  part.run('4','msg_private',JSON.stringify(text));
  db.close();
  const before = await readFile(path);
  const files = await readdir(dir);
  const data = await scan([dir]);
  assert.equal(data.errors,0);
  assert.equal(data.files,1);
  assert.deepEqual(data.days['2026-05-03'],[{name:'Chart',tokens:641,summary:'完成了星图界面的移动端适配。',preview:'星图界面的移动端适配'}]);
  assert.doesNotMatch(JSON.stringify(data),/msg_private|内部测试|日期切换|Work|StarMap/);
  assert.deepEqual(await readFile(path),before);
  assert.deepEqual(await readdir(dir),files);
  assert.equal((await scan([dir],data.cache)).changed,false);
});

test('OpenCode reads v2 parts and compaction usage, detects live updates in the WAL', async t => {
  const {dir,db} = await fixture(t,true);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE session_v2(id TEXT PRIMARY KEY,directory TEXT);' +
    'CREATE TABLE session_message(id TEXT PRIMARY KEY,session_id TEXT,seq INTEGER,time_created INTEGER,type TEXT,data TEXT);' +
    'CREATE TABLE session_part(message_id TEXT,ordinal INTEGER,type TEXT,data TEXT);');
  db.prepare('INSERT INTO session_v2 VALUES (?,?)').run('ses_a','/src/StarMap');
  const insert = db.prepare('INSERT INTO session_message VALUES (?,?,?,?,?,?)');
  insert.run('msg_user','ses_a',0,start-1,'user',JSON.stringify({text:'请帮我制作便于手机浏览的地图功能。'}));
  assert.deepEqual(await scan([dir]),{files:0,errors:0,problem:'noUsage'});
  insert.run('msg_reply','ses_a',1,start,'assistant',JSON.stringify({tokens}));
  db.prepare('INSERT INTO session_part VALUES (?,?,?,?)').run('msg_reply',0,'text',JSON.stringify(text));
  const first = await scan([dir]);
  assert.equal(first.errors,0);
  assert.deepEqual(first.days['2026-05-03'],[{name:'StarMap',tokens:649,summary:'完成了星图界面的移动端适配。',preview:'星图界面的移动端适配'}]);
  assert.equal((await scan([dir],first.cache)).changed,false);
  insert.run('msg_compact','ses_a',2,next,'compaction',JSON.stringify({tokens:{input:7,output:2},summary:'raw content'}));
  const refreshed = await scan([dir],first.cache);
  assert.equal(refreshed.changed,true);
  assert.equal(refreshed.days['2026-05-04'][0].tokens,9);
  assert.doesNotMatch(JSON.stringify(refreshed),/raw content|请帮我/);
});

test('OpenCode reports unknown storage without treating a database as a successful connection', async t => {
  const {dir,path} = await fixture(t);
  const db = new DatabaseSync(path);
  db.exec('CREATE TABLE other(id TEXT)');
  db.close();
  assert.deepEqual(await scan([dir]),{files:0,errors:0,problem:'unsupported'});
});

test('OpenCode migration retains a single copy of a message and its inline v2 summary', async t => {
  const {dir,db} = await fixture(t,true);
  db.exec('CREATE TABLE message(id TEXT PRIMARY KEY,session_id TEXT,time_created INTEGER,data TEXT);' +
    'CREATE TABLE session_message(id TEXT PRIMARY KEY,session_id TEXT,seq INTEGER,time_created INTEGER,type TEXT,data TEXT);');
  db.prepare('INSERT INTO message VALUES (?,?,?,?)').run('msg_a','ses_a',start,JSON.stringify(message));
  const data = {...message,content:[{type:'reasoning',text:'完成了内部测试的模拟内容。'},text]};
  db.prepare('INSERT INTO session_message VALUES (?,?,?,?,?,?)').run('msg_a','ses_a',1,start,'assistant',JSON.stringify(data));
  const result = await scan([dir]);
  assert.equal(result.errors,0);
  assert.deepEqual(result.days['2026-05-03'],[{name:'StarMap',tokens:649,summary:'完成了星图界面的移动端适配。',preview:'星图界面的移动端适配'}]);
});
