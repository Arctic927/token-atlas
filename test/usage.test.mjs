import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, appendFileSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { zstdCompressSync } from 'node:zlib';
import { addEvent, parseFile, summarize, scopeOf, topicOf } from '../lib/sessions.mjs';
import { mergeUsage } from '../lib/account.mjs';

const meta = {
  type: 'session_meta', payload: {
    id: 'orig', creator_user_id: 'person', creator_account_id: 'account', cwd: 'D:\\work\\app'
  }
};
const scope = scopeOf(meta.payload);
const line = event => JSON.stringify(event) + '\n';
const usage = (total, last, day = 1) => ({
  type: 'event_msg', timestamp: new Date(2026, 10, day, 0, 1).toISOString(),
  payload: {
    type: 'token_count',
    info: {
      total_token_usage: { total_tokens: total, input_tokens: total-1, cached_input_tokens: 2, output_tokens: 1 },
      last_token_usage: { total_tokens: last }
    }
  }
});
const user = content => ({ type: 'response_item', payload: {role:'user',content:[{type:'input_text',text:content}]} });
function tempFile(t) {
  const folder = mkdtempSync(join(tmpdir(), 'token-atlas-'));
  t.after(() => rmSync(folder, {recursive:true,force:true}));
  return join(folder,'usage.jsonl');
}
function fileInfo(path, zipped=false) {
  const { size, mtimeMs } = statSync(path);
  return { id:'segment',path,size,mtimeMs,zipped };
}

test('account buckets overwrite the same day and retain historical days', () => {
  const merged = mergeUsage({'2026-10-01':12,'2026-10-02':15},[
    {startDate:'2026-10-02', tokens:18}, {startDate:'2026-10-03', tokens:0},
    {startDate:'2026-10-04', tokens:-1}, {startDate:'not-date', tokens:1}
  ]);
  assert.deepEqual(merged,{'2026-10-01':12,'2026-10-02':18,'2026-10-03':0});
  assert.deepEqual(mergeUsage(merged,null),merged);
});

test('local days use counter deltas once, without cache or reasoning double counts', () => {
  const record = { id:'orig',days:{} };
  for (const event of [meta, user('实现可视化界面'), usage(8,8), usage(8,8), usage(10,2,2), usage(4,4,2)]) addEvent(record,event);
  assert.deepEqual(record.days,{'2026-11-01':{'界面设计':8},'2026-11-02':{'界面设计':6}});
  assert.equal(JSON.stringify(record).includes('实现可视化'),false);
});

test('inherited usage is excluded while distinct history segments still count', () => {
  const r = { id:'segment',days:{} };
  addEvent(r, { ...meta, payload:{...meta.payload,history_base:{thread_id:'prior'}} });
  addEvent(r, usage(112,12));
  addEvent(r, usage(120,8));
  const prev = { id:'prior',days:{} };
  addEvent(prev, meta);
  addEvent(prev, usage(100,100));
  assert.equal(summarize([r,prev],scope)['2026-11-01'][0].tokens,120);
  assert.deepEqual(summarize([r,prev],'other'),{});
});

test('streaming keeps complete lines, resumes partial events and reindexes replacements',async t => {
  const path = tempFile(t);
  const tail = line(usage(52,12));
  writeFileSync(path,line(meta)+line(user('修复错误')) + line(usage(40,40))+tail.slice(0,40));
  const first = await parseFile(fileInfo(path),null,scope);
  assert.equal(first.previous,40);
  appendFileSync(path,tail.slice(40)+line(usage(52,12)));
  const next = await parseFile(fileInfo(path),first,scope);
  assert.equal(next.previous,52);
  assert.equal(next.days['2026-11-01']['调试与修复'],52);
  assert.equal(await parseFile(fileInfo(path),next,scope),next);
  writeFileSync(path,line(meta)+line(user('a'.repeat(800)))+line(usage(3,3)));
  const replacement = await parseFile(fileInfo(path),next,scope);
  assert.equal(replacement.days['2026-11-01']['项目协作'],3);
});

test('compressed sessions and account filtering work with oversized unrelated lines',async t => {
  const path = tempFile(t);
  const blob = line({ type:'response_item',payload:{role:'assistant',content:'x'.repeat(3000000)} });
  writeFileSync(path,zstdCompressSync(line(meta)+blob+line(user('视频剪辑'))+line(usage(23,23))));
  const record = await parseFile(fileInfo(path,true),null,scope);
  assert.equal(record.days['2026-11-01']['视频制作'],23);
  const other = await parseFile(fileInfo(path,true),null,'unrelated');
  assert.equal(other.skip,true);
  assert.equal(other.days,undefined);
  assert.equal(other.project,undefined);
});

test('unknown account identifiers and technical wrappers never supply an inferred topic', () => {
  assert.equal(scopeOf({}),null);
  assert.equal(topicOf('<environment_context>开发软件'), '');
  assert.equal(topicOf('安装插件 https://example.com/project/3d'), '环境配置');
});
