import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discover, scan } from '../lib/agent-kimi.mjs';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'atlas-kimi-'));
  t.after(() => rm(dir,{recursive:true,force:true,maxRetries:5}));
  const previous = process.env.TOKEN_ATLAS_KIMI_DIR;
  process.env.TOKEN_ATLAS_KIMI_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.TOKEN_ATLAS_KIMI_DIR;
    else process.env.TOKEN_ATLAS_KIMI_DIR = previous;
  });
  const path = 'D:\\Work\\StarMap';
  const root = join(dir,'sessions');
  const project = join(root,createHash('md5').update(path).digest('hex'));
  const session = join(project,'session-a');
  await mkdir(session,{recursive:true});
  await writeFile(join(dir,'kimi.json'),JSON.stringify({work_dirs:[{path}]}));
  return {dir,root,project,session,file:join(session,'wire.jsonl')};
}

const before = new Date(2026,4,3,23,59).getTime()/1000;
const after = new Date(2026,4,4,0,1).getTime()/1000;
const event = (type,payload,timestamp = before) => JSON.stringify({timestamp,message:{type,payload}}) + '\n';

test('Kimi maps work directories, counts step and subagent usage once, and keeps only visible summaries', async t => {
  const {root,project,file} = await fixture(t);
  assert.deepEqual(await discover(),[root]);
  const usage = {input_other:120,output:15,input_cache_read:40,input_cache_creation:5};
  const wire = [
    '{"type":"metadata","protocol_version":"1.3"}\n',
    event('TurnBegin',{user_input:[{type:'text',text:'请帮我制作便于手机浏览的地图功能。'}]}),
    event('StepBegin',{}),
    event('ThinkPart',{text:'完成了内部测试的模拟内容。'}),
    event('ToolResult',{text:'完成了内部测试的工具调用。'}),
    event('TextPart',{type:'text',text:'已完成星图界面的'}),
    event('TextPart',{type:'text',text:'移动端适配，验证了日期切换和图标展开。'}),
    event('StatusUpdate',{message_id:'private-step-id',token_usage:usage,context_tokens:99999}),
    event('StatusUpdate',{message_id:'private-step-id',token_usage:usage}),
    event('SubagentEvent',{event:{type:'StatusUpdate',payload:{token_usage:{output:12}}}})
  ].join('');
  await writeFile(file,wire);
  const fork = join(project,'fork');
  await mkdir(fork);
  await writeFile(join(fork,'wire.jsonl'),wire + event('StatusUpdate',{token_usage:{input_other:12,output:9}},after));
  const data = await scan([root]);
  assert.equal(data.files,2);
  assert.equal(data.errors,0);
  assert.deepEqual(data.days['2026-05-03'],[{name:'StarMap',tokens:192,summary:'完成了星图界面的移动端适配。',preview:'星图界面的移动端适配'}]);
  assert.equal(data.days['2026-05-04'][0].tokens,21);
  assert.doesNotMatch(JSON.stringify(data),/private-step-id|内部测试|日期切换|请帮我|Work|session-a/);
});

test('Kimi ignores context snapshots and supports incremental refresh and partial writes', async t => {
  const {dir,root,session,file} = await fixture(t);
  await writeFile(join(session,'context.jsonl'),'{"role":"user","content":"prompt"}\n');
  await writeFile(file,event('StatusUpdate',{context_tokens:9900,max_context_tokens:64000}));
  assert.deepEqual(await scan([root]),{problem:'noUsage',errors:0,files:0});
  const next = event('StatusUpdate',{token_usage:{output:2}},after);
  await appendFile(file,event('StatusUpdate',{token_usage:{output:3}}) + next.slice(0,14));
  const first = await scan([root]);
  assert.equal(first.errors,0);
  assert.equal(first.days['2026-05-03'][0].tokens,3);
  assert.equal((await scan([root],first.cache)).changed,false);
  await appendFile(file,next.slice(14));
  const second = await scan([root],first.cache);
  assert.equal(second.changed,true);
  assert.equal(second.days['2026-05-04'][0].tokens,2);
  process.env.TOKEN_ATLAS_KIMI_DIR = join(dir,'missing');
  assert.deepEqual(await discover(),[]);
});
