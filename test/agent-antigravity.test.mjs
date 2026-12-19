import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discover, scan } from '../lib/agent-antigravity.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),'atlas-antigravity-'));
  t.after(() => rm(root,{recursive:true,force:true,maxRetries:5}));
  return root;
}
async function logs(root,id='private-session') {
  const dir = join(root,'brain',id,'.system_generated','logs');
  await mkdir(dir,{recursive:true});
  return dir;
}
const lines = (...rows) => rows.map(row => JSON.stringify(row)).join('\n') + '\n';
const created_at = new Date(2026,4,3,23,59).toISOString();
const next = new Date(2026,4,4,0,1).toISOString();
const reply = {
  source:'MODEL',type:'PLANNER_RESPONSE',status:'DONE',step_index:1,created_at,
  input_tokens:11,cache_read_tokens:80,output_tokens:9,thinking_tokens:6
};

test('Antigravity reads native step counters, not mirrored logs, tool content or cumulative results',async t => {
  const root = await fixture(t);
  const dir = await logs(root);
  await writeFile(join(root,'history.jsonl'),lines({
    display:'private-prompt',workspace:'D:\\Private\\StarMap',conversationId:'private-session'
  }));
  await writeFile(join(dir,'transcript.jsonl'),lines(
    {type:'USER_INPUT',source:'USER_EXPLICIT',content:'请帮我制作便于手机浏览的地图功能。'},
    {...reply,status:'ACTIVE',output_tokens:2},
    {...reply,thinking:'完成了内部测试的登录凭证。',tool_calls:[{args:{text:'内部工具'}}],
      content:'已完成星图界面的移动端适配，验证了日期切换和图标展开。'},
    reply,
    {...reply,type:'GENERIC',step_index:2,input_tokens:9000,content:'修复了内部工具的问题。'},
    {event:'result',result:{usage:{total_tokens:9000}}},
    {type:'CHECKPOINT',source:'SYSTEM',status:'DONE',step_index:3,created_at:next,
      input_tokens:60,output_tokens:3,content:'完成了内部项目的重构。'}
  ));
  await writeFile(join(dir,'transcript_full.jsonl'),lines(reply));
  const result = await scan([root]);
  assert.equal(result.errors,0);
  assert.equal(result.files,1);
  assert.deepEqual(result.days['2026-05-03'],[
    {name:'StarMap',tokens:100,summary:'完成了星图界面的移动端适配。',preview:'星图界面的移动端适配'}
  ]);
  assert.deepEqual(result.days['2026-05-04'],[{name:'StarMap',tokens:63,summary:'',preview:''}]);
  assert.doesNotMatch(JSON.stringify(result),/private|请帮我|内部|日期切换|thinking/i);
});

test('Antigravity deduplicates IDE and CLI sessions, supports full transcripts and independent projects',async t => {
  const base = await fixture(t);
  const ide = join(base,'antigravity-ide'), cli = join(base,'antigravity-cli');
  await writeFile(join(await logs(ide),'transcript.jsonl'),lines(reply));
  const mirror = await logs(cli);
  await writeFile(join(mirror,'transcript.jsonl'),lines({type:'USER_INPUT',content:'test'}));
  await writeFile(join(mirror,'transcript_full.jsonl'),lines(reply,{...reply,step_index:2}));
  await writeFile(join(await logs(cli,'other'),'transcript_full.jsonl'),lines(reply));
  await writeFile(join(await logs(cli,'third'),'transcript.jsonl'),lines(reply));
  await writeFile(join(cli,'history.jsonl'),lines(
    {workspace:'/home/example/Orbit',conversationId:'private-session'},
    {workspace:'/home/example',conversationId:'other'},
    {workspace:'/home/example/Orbit',conversationId:'third'}
  ));
  const result = await scan([cli,ide]);
  assert.equal(result.files,3);
  assert.deepEqual(result.days['2026-05-03'].map(p=>[p.name,p.tokens]),[['Orbit',300],['日常对话',100]]);
  assert.doesNotMatch(JSON.stringify(result),/example/);
});

test('Antigravity extracts only the explicit question from wrapped prompts',async t => {
  const root = await fixture(t);
  const dir = await logs(root);
  await writeFile(join(dir,'transcript.jsonl'),lines(
    {type:'USER_INPUT',source:'USER_EXPLICIT',content:
      '<USER_REQUEST>\n为什么不同模型会使用不同的分词方式？\n</USER_REQUEST>\n<ADDITIONAL_METADATA>private metadata</ADDITIONAL_METADATA>'},
    {...reply,thinking:'完成了内部项目的升级。'}
  ));
  const result = await scan([root]);
  assert.equal(result.days['2026-05-03'][0].summary,'询问了为什么不同模型会使用不同的分词方式。');
  assert.doesNotMatch(JSON.stringify(result),/USER_REQUEST|private|内部/);
});

test('Antigravity caches day aggregates and handles partial appends, rewrites and deletion',async t => {
  const root = await fixture(t);
  const path = join(await logs(root),'transcript.jsonl');
  const extra = lines({...reply,step_index:2,created_at:next});
  await writeFile(path,lines(reply) + extra.slice(0,32));
  const first = await scan([root]);
  assert.equal(first.errors,0);
  assert.equal(first.days['2026-05-03'][0].tokens,100);
  const reused = await scan([root],first.cache);
  assert.equal(Object.values(reused.cache)[0],Object.values(first.cache)[0]);
  assert.equal(reused.changed,false);
  await appendFile(path,extra.slice(32));
  const appended = await scan([root],JSON.parse(JSON.stringify(first.cache)));
  assert.equal(appended.changed,true);
  assert.equal(appended.days['2026-05-04'][0].tokens,100);
  await writeFile(path,'bad row\n'+lines({...reply,input_tokens:-3}, {...reply,created_at:'invalid'}, reply));
  const rewritten = await scan([root],appended.cache);
  assert.equal(rewritten.errors,1);
  assert.deepEqual(rewritten.days,first.days);
  await rm(path);
  const deleted = await scan([root],rewritten.cache);
  assert.deepEqual(deleted.cache,{});
  assert.deepEqual(deleted.days,{});
  assert.equal(deleted.changed,true);
});

test('Antigravity distinguishes missing, unsupported and tokenless sessions and skips links',async t => {
  const base = await fixture(t), root = join(base,'antigravity'), brain = join(root,'brain');
  const prev = process.env.TOKEN_ATLAS_ANTIGRAVITY_DIR;
  t.after(() => {
    if (prev === undefined) delete process.env.TOKEN_ATLAS_ANTIGRAVITY_DIR;
    else process.env.TOKEN_ATLAS_ANTIGRAVITY_DIR = prev;
  });
  process.env.TOKEN_ATLAS_ANTIGRAVITY_DIR = root;
  assert.deepEqual(await discover(),[]);
  await mkdir(join(root,'conversations'),{recursive:true});
  assert.equal((await scan([root])).problem,'empty');
  await writeFile(join(root,'conversations','session.db'),lines(reply));
  assert.deepEqual(await discover(),[root]);
  const unsupported = await scan([root]);
  assert.equal(unsupported.files,0);
  assert.equal(unsupported.errors,0);
  assert.equal(unsupported.problem,'unsupported');
  const dir = await logs(root);
  await writeFile(join(dir,'transcript.jsonl'),lines({type:'USER_INPUT'}, {...reply,output_tokens:0,input_tokens:0,cache_read_tokens:0}));
  await writeFile(join(dir,'auth.jsonl'),lines(reply));
  const external = join(base,'external');
  await mkdir(external);
  await writeFile(join(external,'transcript.jsonl'),lines(reply));
  const link = join(brain,'linked','.system_generated');
  await mkdir(link,{recursive:true});
  await symlink(external,join(link,'logs'),'junction');
  process.env.TOKEN_ATLAS_ANTIGRAVITY_DIR = brain;
  assert.deepEqual(await discover(),[brain]);
  const empty = await scan([brain]);
  assert.equal(empty.files,0);
  assert.equal(empty.problem,'noUsage');
  assert.equal(empty.errors,0);
});
