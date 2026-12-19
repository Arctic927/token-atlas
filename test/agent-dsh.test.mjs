import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { discover, scan } from '../lib/agent-dsh.mjs';

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(),'token-atlas-dsh-'));
  const root = join(home,'sessions');
  mkdirSync(root);
  t.after(() => rmSync(home,{recursive:true,force:true,maxRetries:5}));
  function log(id,frames,suffix='v4.jsonl.zstd') {
    const dir = join(root,'workspace',id);
    mkdirSync(dir,{recursive:true});
    const path = join(dir,'session.'+suffix);
    writeFileSync(path,Buffer.concat(frames.map(events =>
      suffix.endsWith('.zstd') ? compressed(events) : Buffer.from(lines(events)))));
    return path;
  }
  return {home,root,log};
}
const lines = rows => rows.map(r => JSON.stringify(r)+'\n').join('');
const compressed = rows => zstdCompressSync(lines(rows));
const meta = (id,project='Atlas') => ({type:'session',version:4,id,cwd:'D:\\private\\'+project});
const time = (day=1) => +new Date(2026,4,day,12);
const input = (seq,text,kind='user') => ({
  type:'user/message',time:time(),seq,data:{role:'user',source:{kind},content:[{type:'text',text}]}
});
const response = (seq,tokens,step=seq,day=1) => ({
  type:'assistant/message',seq,time:time(day),
  data:{turn:1,step,usage:{totalTokens:tokens},message:{id:'msg-'+seq,role:'assistant',content:[]}}
});
const sample = usage => ({type:'chunk',chunk:{type:'usage',usage}});

test('DSH reads all Zstandard frames, uses one usage snapshot, and summarizes visible text only',async t => {
  const {root,log} = fixture(t);
  const answer = response(5,77);
  answer.data.message.content = [
    {type:'reasoning',text:'制作了机密项目的设计稿。'},
    {type:'tool-call',text:'生成了私人文档的备份。'},
    {type:'text',text:'修复了日历界面的月份切换。'}
  ];
  answer.data.stream = [
    sample({totalTokens:9}), sample({inputTokens:25,outputTokens:12,
      cacheReadTokens:35,cacheWriteTokens:5,reasoningTokens:3,totalTokens:77})
  ];
  log('real',[
    [meta('secret-session-id')],
    [input(1,'修改日历界面的翻页效果'),input(2,'请制作一段动画视频。','runtime-context')],
    [{type:'tool/result',seq:3,data:{usage:{totalTokens:999}}},answer,answer]
  ]);
  const result = await scan([root]);
  assert.equal(result.errors,0);
  assert.equal(result.files,1);
  assert.deepEqual(result.days['2026-05-01'],[
    {name:'Atlas',tokens:77,summary:'修复了日历界面的月份切换。',preview:'日历界面的月份切换修复'}
  ]);
  assert.doesNotMatch(JSON.stringify(result.cache),/secret-session-id|D:|private|机密|私人|动画视频|翻页效果|msg-5/);
  const warm = await scan([root],JSON.parse(JSON.stringify(result.cache)));
  assert.equal(warm.changed,false);
  assert.deepEqual(warm.days,result.days);
});

test('DSH replaces a repeated step but counts real retries, recovers a partial append and reuses cache',async t => {
  const {root,log} = fixture(t);
  const path = log('id',[[meta('a'),response(1,15,1)],[response(2,34,1)]]);
  const first = await scan([root]);
  assert.equal(first.days['2026-05-01'][0].tokens,34);
  const bytes = compressed([
    {type:'llm/retry-started',seq:3,data:{}},
    {type:'assistant/attempt',seq:4,time:time(),data:{turn:1,step:1,stream:[
      sample({inputTokens:1,outputTokens:2,cacheReadTokens:3,cacheWriteTokens:4,reasoningTokens:2})
    ]}},
    response(5,40,2,2)
  ]);
  appendFileSync(path,bytes.subarray(0,-4));
  const partial = await scan([root],first.cache);
  assert.equal(partial.errors,1);
  assert.equal(partial.days['2026-05-01'][0].tokens,34);
  appendFileSync(path,bytes.subarray(-4));
  const complete = await scan([root],partial.cache);
  assert.equal(complete.errors,0);
  assert.equal(complete.changed,true);
  assert.equal(complete.days['2026-05-01'][0].tokens,44);
  assert.equal(complete.days['2026-05-02'][0].tokens,40);
  rmSync(path);
  const empty = await scan([root],complete.cache);
  assert.equal(empty.files,0);
  assert.deepEqual(empty.days,{});
  assert.equal(empty.changed,true);
});

test('DSH ignores copied parent turns and superseded generations across multiple homes',async t => {
  const a = fixture(t), b = fixture(t);
  a.log('one',[[meta('a'),response(1,50)]],'v3.jsonl');
  b.log('copy',[[meta('a'),response(1,50),{type:'session/end-seed',seq:2,data:{}},response(3,15)]]);
  a.log('branch',[[{...meta('b'),isSeeded:true},response(1,50),
    {type:'session/end-seed',seq:2,data:{inherited:true}},response(3,2)]]);
  a.log('two',[[meta('c','Weather'),response(1,30)]],'v4.jsonl');
  const result = await scan([a.root,b.root]);
  assert.equal(result.files,3);
  assert.deepEqual(result.days['2026-05-01'].map(p=>[p.name,p.tokens]),[['Atlas',67],['Weather',30]]);
});

test('DSH override accepts its home or sessions directory and never scans unrelated JSONL logs',async t => {
  const {home,root,log} = fixture(t);
  const original = process.env.TOKEN_ATLAS_DSH_DIR;
  t.after(()=> {
    if (original === undefined) delete process.env.TOKEN_ATLAS_DSH_DIR;
    else process.env.TOKEN_ATLAS_DSH_DIR=original;
  });
  process.env.TOKEN_ATLAS_DSH_DIR = home;
  assert.deepEqual(await discover(),[root]);
  process.env.TOKEN_ATLAS_DSH_DIR = root;
  assert.deepEqual(await discover(),[root]);
  writeFileSync(join(root,'other.jsonl'),lines([meta('x'),response(1,700)]));
  assert.equal((await scan([root])).files,0);
  log('empty',[[meta('b')]]);
  const blank = await scan([root]);
  assert.equal(blank.files,1);
  assert.deepEqual(blank.days,{});
  assert.equal(blank.errors,0);
  writeFileSync(join(root,'session.v4.jsonl.zstd'),'invalid');
  const broken = await scan([root]);
  assert.equal(broken.files,1);
  assert.equal(broken.errors,1);
  assert.deepEqual(broken.days,{});
});
