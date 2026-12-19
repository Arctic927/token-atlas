import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discover, scan } from '../lib/agent-qwen.mjs';

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(),'atlas-qwen-'));
  t.after(() => rm(home,{recursive:true,force:true,maxRetries:5}));
  const projects = join(home,'projects'), chats = join(projects,'hidden-path','chats');
  await mkdir(chats,{recursive:true});
  return {home,projects,chats,file:join(chats,'conversation.jsonl')};
}
const line = data => JSON.stringify(data) + '\n';
const timestamp = new Date(2026,4,3,23,59).toISOString();
const turn = (uuid,usageMetadata,extra = {}) => ({
  type:'assistant',timestamp,uuid,usageMetadata,cwd:'D:\\Private\\StarMap',...extra
});

test('Qwen discovers the runtime or override, only counts assistant usage, and de-duplicates archives',async t => {
  const {home,projects,chats,file} = await fixture(t);
  for (const key of ['TOKEN_ATLAS_QWEN_DIR','QWEN_RUNTIME_DIR','QWEN_HOME']) {
    const saved = process.env[key];
    t.after(() => { if (saved === undefined) delete process.env[key]; else process.env[key] = saved; });
    delete process.env[key];
  }
  process.env.QWEN_HOME = join(home,'absent');
  assert.deepEqual(await discover(),[]);
  process.env.QWEN_RUNTIME_DIR = home;
  assert.deepEqual(await discover(),[projects]);
  process.env.TOKEN_ATLAS_QWEN_DIR = chats;
  assert.deepEqual(await discover(),[chats]);

  const usage = {totalTokenCount:310,promptTokenCount:260,candidatesTokenCount:50,cachedContentTokenCount:210};
  const message = {parts:[
    {thought:true,text:'完成了内部验证。'},
    {functionResponse:{response:'制作了内部说明。'}},
    {text:'已完成星图界面的移动端适配，验证了日期切换和图标展开。'}
  ]};
  const first = turn('private-message',usage,{message});
  const second = turn('another',{promptTokenCount:15,candidatesTokenCount:5,cachedContentTokenCount:9,thoughtsTokenCount:3},{
    timestamp:new Date(2026,4,4,0,1).toISOString(),cwd:'/src/Clock'
  });
  await writeFile(file,[
    {type:'user',message:{parts:[{text:'请帮我制作便于手机浏览的地图功能。'}]}},
    first,{...first,type:'system',uuid:'system'},second
  ].map(line).join(''));
  await mkdir(join(chats,'archive'));
  await writeFile(join(chats,'archive','old.jsonl'),line(first)+line(turn('archived',{totalTokenCount:10})));
  for (const side of [join(home,'usage_record.jsonl'),join(projects,'history.jsonl'),join(chats,'auth.jsonl')]) {
    await writeFile(side,line(turn('ignore',{totalTokenCount:10000})));
  }
  const result = await scan([projects,chats]);
  assert.equal(result.files,2);
  assert.equal(result.errors,0);
  assert.deepEqual(result.days['2026-05-03'],[
    {name:'StarMap',tokens:320,summary:'完成了星图界面的移动端适配。',preview:'星图界面的移动端适配'}
  ]);
  assert.equal(result.days['2026-05-04'][0].name,'Clock');
  assert.equal(result.days['2026-05-04'][0].tokens,20);
  assert.doesNotMatch(JSON.stringify(result),/private-message|Private|hidden-path|请帮我|内部|日期切换/);
});

test('Qwen distinguishes missing usage, ignores partial tails, and refreshes only changed files',async t => {
  const {projects,file} = await fixture(t);
  await writeFile(file,line({type:'system'}));
  assert.equal((await scan([projects])).problem,'unsupported');
  await writeFile(file,line(turn('bad',{totalTokenCount:-1}))+line(turn('missing',{cachedContentTokenCount:400})));
  assert.equal((await scan([projects])).problem,'noUsage');
  const next = line(turn('two',{totalTokenCount:11}));
  await appendFile(file,line(turn('one',{totalTokenCount:12}))+next.slice(0,8));
  const result = await scan([projects]);
  assert.equal(result.errors,0);
  assert.equal(result.days['2026-05-03'][0].tokens,12);
  const same = await scan([projects],result.cache);
  assert.equal(same.changed,false);
  assert.equal(Object.values(result.cache)[0],Object.values(same.cache)[0]);
  await appendFile(file,next.slice(8));
  const updated = await scan([projects],JSON.parse(JSON.stringify(same.cache)));
  assert.equal(updated.days['2026-05-03'][0].tokens,23);
  assert.equal(updated.changed,true);
  await rm(file);
  assert.deepEqual(await scan([projects],updated.cache),{files:0,cache:{},days:{},errors:0,changed:true});
});
