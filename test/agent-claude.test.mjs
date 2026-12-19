import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discover, scan } from '../lib/agent-claude.mjs';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'atlas-claude-'));
  t.after(() => rm(dir,{recursive:true,force:true,maxRetries:5}));
  const projects=join(dir,'projects'), main=join(projects,'folder');
  await mkdir(main,{recursive:true});
  return {dir, projects, main, file:join(main,'conversation.jsonl')};
}
const timestamp = new Date(2026,4,3,23,59).toISOString();
const nextDay = new Date(2026,4,4,0,1).toISOString();
const line = o => JSON.stringify(o) + '\n';
const response = (id, usage, extra={}, content=[]) => ({
  type:'assistant',timestamp,cwd:'D:\\Work\\StarMap',
  message:{role:'assistant',id,content,usage},...extra
});
const text = value => ({type:'text', text:value});

test('Claude discovers the projects directory and combines the four distinct counters', async t => {
  const {dir,projects,main,file} = await fixture(t);
  const prev=process.env.TOKEN_ATLAS_CLAUDE_DIR;
  t.after(() => {
    if (prev===undefined) delete process.env.TOKEN_ATLAS_CLAUDE_DIR;
    else process.env.TOKEN_ATLAS_CLAUDE_DIR=prev;
  });
  process.env.TOKEN_ATLAS_CLAUDE_DIR=dir;
  assert.deepEqual(await discover(),[projects]);
  const usage={
    input_tokens:100,output_tokens:9,cache_read_input_tokens:500,cache_creation_input_tokens:30,
    cache_creation:{ephemeral_5m_input_tokens:10,ephemeral_1h_input_tokens:20}
  };
  const id='unique-message-private';
  const event=response(id,usage,{requestId:'unique-request-private'},[
    {type:'thinking',thinking:'修复了内部测试的登录凭证。'},
    {type:'tool_use',input:'完成了不应被统计的内部操作。'},
    text('已完成星图界面的移动端适配，验证了日期切换和图标展开。')
  ]);
  await writeFile(file,[
    {type:'user',message:{role:'user',content:'请帮我制作便于手机浏览的地图功能。'}},
    event,
    response(id,{output_tokens:24},{uuid:'different-block'}),
    response('new-msg',{input_tokens:12},{timestamp:nextDay})
  ].map(line).join(''));
  const sub=join(main,'conversation','subagents');
  await mkdir(sub,{recursive:true});
  await writeFile(join(sub,'agent-a.jsonl'),[
    {...event, isSidechain:true, cwd:'/other/copy'},
    response('agent-msg',{output_tokens:11},{isSidechain:true},[text('完成了不应被摘要的内部任务。')]),
    response('parallel',{input_tokens:5},{cwd:'/src/Clock'})
  ].map(line).join(''));
  const result = await scan([projects,main]);
  assert.equal(result.files,2);
  assert.equal(result.errors,0);
  assert.deepEqual(result.days['2026-05-03'].map(p=>[p.name,p.tokens]),[['StarMap',665],['Clock',5]]);
  assert.equal(result.days['2026-05-03'][0].summary,'完成了星图界面的移动端适配。');
  assert.equal(result.days['2026-05-03'][0].preview,'星图界面的移动端适配');
  assert.equal(result.days['2026-05-04'][0].tokens,12);
  assert.doesNotMatch(JSON.stringify(result),/unique-message-private|unique-request-private|内部|日期切换|请帮我|Work|folder|other/);
});

test('Claude cache survives appends, incomplete writes, transcript rewrites and deletion', async t => {
  const {file,projects}=await fixture(t);
  const entry=response('a',{input_tokens:10});
  const extra=line(response('b',{output_tokens:12,cache_creation:{ephemeral_1h_input_tokens:35}}));
  await writeFile(file,line(entry)+extra.slice(0,32));
  const first=await scan([projects]);
  assert.equal(first.errors,0);
  assert.equal(first.days['2026-05-03'][0].tokens,10);
  const reused=await scan([projects],first.cache);
  assert.equal(Object.values(reused.cache)[0],Object.values(first.cache)[0]);
  assert.equal(reused.changed,false);
  await appendFile(file,extra.slice(32));
  const appended=await scan([projects],JSON.parse(JSON.stringify(first.cache)));
  assert.equal(appended.days['2026-05-03'][0].tokens,57);
  await writeFile(file,extra);
  const changed=await scan([projects],appended.cache);
  assert.equal(changed.days['2026-05-03'][0].tokens,47);
  await rm(file);
  assert.deepEqual(await scan([projects],changed.cache),{files:0,errors:0,days:{},cache:{},changed:true});
});

test('Claude recognizes failed attempts without inventing tokens or reading side files',async t => {
  const {file,projects,main}=await fixture(t);
  const ignored=line(response('not-a-session',{input_tokens:500}));
  for (const name of ['settings.json','auth.jsonl','history.jsonl','.hidden.jsonl']) {
    await writeFile(join(main,name),ignored);
  }
  await mkdir(join(main,'tool-results'));
  await writeFile(join(main,'tool-results','data.jsonl'),ignored);
  await writeFile(file,[
    response('failed',{input_tokens:0,output_tokens:0},{isApiErrorMessage:true}),
    {type:'user',message:{role:'user',content:ignored}},
    {type:'assistant',timestamp,message:{role:'assistant',model:'<synthetic>',usage:{input_tokens:150}}}
  ].map(line).join(''));
  const found=await scan([projects]);
  assert.equal(found.files,1);
  assert.equal(found.errors,0);
  assert.deepEqual(found.days,{});
  await writeFile(file,'bad json\n'+line(response('bad',{input_tokens:-1}))+line(response('yes',{output_tokens:5})));
  const partial=await scan([projects],found.cache);
  assert.equal(partial.errors,1);
  assert.equal(partial.days['2026-05-03'][0].tokens,5);
});

test('Claude attributes usage to user questions without including tool results', async t => {
  const {projects,file}=await fixture(t);
  await writeFile(file,[
    { type:'user',message:{role:'user',content:[text('为什么不同模型会使用不同的分词方式？')]} },
    { type:'user',message:{role:'user',content:[{type:'tool_result',content:'已完成项目的重要修改。'}]} },
    response('answer',{input_tokens:10},{},[text('password: invisible-secret-123')])
  ].map(line).join(''));
  const result = await scan([projects]);
  assert.equal(result.days['2026-05-03'][0].summary,'询问了为什么不同模型会使用不同的分词方式。');
  assert.doesNotMatch(JSON.stringify(result),/password|invisible|重要修改/);
});

test('Claude Desktop reads direct transcript records only, never usage nested in tool payloads',async t => {
  const {dir}=await fixture(t);
  const desktop=join(dir,'local-agent-mode-sessions');
  const session=join(desktop,'workspace','profile','session');
  await mkdir(session,{recursive:true});
  await writeFile(join(session,'audit.jsonl'),[
    {type:'tool_result',payload:response('untrusted',{input_tokens:999})},
    response(null,{input_tokens:90},{requestId:'copied',cwd:'/home/example'}),
    response(null,{input_tokens:90,output_tokens:5},{requestId:'copied',cwd:'/home/example'})
  ].map(line).join(''));
  const result=await scan([desktop]);
  assert.equal(result.files,1);
  assert.equal(result.days['2026-05-03'][0].name,'日常对话');
  assert.equal(result.days['2026-05-03'][0].tokens,95);
  assert.doesNotMatch(JSON.stringify(result),/copied|example|untrusted|workspace/);
});
