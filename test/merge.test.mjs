import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDigest, mergeDays, validateDigest } from '../lib/merge.mjs';
import { summarize } from '../lib/sessions.mjs';
import { hash } from '../lib/storage.mjs';

const scope = 'sample-private-scope';
const date = '2026-11-27', next = '2026-11-28';
function record(id, count, name = 'Scene', day = date) {
  return {
    id, thread: 'private-thread', project: name, scope,
    days: { [day]: { '游戏开发': count } },
    reports: { [day]: [{ kind: '进展', at: 123, text: '完成了游戏场景的升级，内测代号Alpha' }] },
    request: { text: 'only on this machine' }
  };
}
const wire = records => validateDigest(JSON.parse(JSON.stringify(makeDigest(records, scope))));
const mobile = (...digests) => mergeDays({}, null, digests);

test('reviewed translations stay scoped to one local day and are excluded from device digests', () => {
  const records = [record('first',11),record('second',13,'Scene',next),record('third',7,'Board')];
  const entry = {through:123,summary:'优化游戏光照',preview:'光照优化',
    summaryEn:'Improved game lighting.',previewEn:'Game lighting'};
  const key = hash(date+'/Scene');
  const days = summarize(records,scope,{[key]:entry});
  assert.equal(days[date][0].summaryEn,entry.summaryEn);
  assert.equal(days[date][0].previewEn,entry.previewEn);
  assert.equal(days[date][0].tokens,11);
  assert.equal(days[date][1].summaryEn,undefined);
  assert.equal(days[next][0].previewEn,undefined);
  assert.equal(summarize(records,scope,{[key]:{...entry,through:1}})[date][0].summaryEn,undefined);
  assert.equal(summarize(records,scope,{[key]:{...entry,summaryEn:'private@example.test'}})[date][0].summaryEn,undefined);
  assert.doesNotMatch(JSON.stringify(makeDigest(records,scope,days)),/lighting|summaryEn|previewEn/);
});

test('a summary exposes only project-level phrases and pseudonymous counters', () => {
  const records = [
    record('private-uuid', 19), record('private-uuid-2', 2),
    { ...record('wrong', 30, 'wrong-user'), scope: 'other' },
    { ...record('unknown', 40, 'unknown-user'), scope: null },
    { ...record('skipped', 50, 'skipped-user'), skip: true }
  ];
  const digest = wire(records);
  assert.doesNotMatch(JSON.stringify(digest), /private|Alpha|游戏开发|reports|request|wrong|unknown|skipped|thread/);
  const [row] = digest.days[date];
  assert.equal(row.summary, '完成了游戏场景的升级。');
  assert.equal(row.preview, '游戏场景的升级');
  assert.equal(row.parts.length, 2);
  assert.equal(mobile(digest)[date][0].tokens, 21);
  assert.deepEqual(makeDigest(records, null).days, {});
  assert.deepEqual(mobile(wire([])), {});
});

test('mask private folder names and filter reviewed summaries before sharing', () => {
  const records = [
    record('a', 10, 'person@example.com'), record('b', 5, 'D:\\private\\project'),
    record('c', 20), record('d', 6, 'sk-privateaccount')
  ];
  const days = summarize(records, scope, {
    [hash(date + '/Scene')]: { through: 124, summary: '密码为 abcdef。', preview: 'Bearer secret' }
  });
  const digest = validateDigest(makeDigest(records, scope, days));
  assert.doesNotMatch(JSON.stringify(digest), /person|private|密码|Bearer|abcdef|secret/);
  const rows = mobile(digest)[date];
  assert.equal(rows.find(p => p.name === 'Scene').summary, '');
  assert.equal(rows.find(p => p.name === '未命名项目').tokens, 21);
  assert.deepEqual(mergeDays(days, digest, [wire([])]), days);
});

test('a repeated device, a copied segment and a growing segment each count once', () => {
  const records = [record('id1', 100), record('id2', 4), record('id3', 53, 'Atlas')];
  const localDays = summarize(records, scope, {
    [hash(date + '/Scene')]: { through: 200, summary: '修复了场景漫游路线。', preview: '漫游路线修复' }
  });
  const local = makeDigest(records, scope, localDays);
  const copy = wire([record('id1', 65), record('id2', 4), record('id3', 53, 'Atlas')]);
  const peer = wire([record('ID1', 118), record('id4', 7), record('id5', 88, 'Kit')]);
  const remote = mobile(copy, peer, copy, peer);
  assert.deepEqual(remote[date].map(p => [p.name, p.tokens]), [['Scene', 129], ['Kit', 88], ['Atlas', 53]]);
  const merged = mergeDays(localDays, local, [copy, peer, local]);
  assert.deepEqual(merged[date][0], { ...localDays[date][0], tokens: 129 });
  assert.deepEqual(merged[date][0].topics, ['游戏开发']);
  assert.equal(merged[date][0].summary, '修复了场景漫游路线。');
  assert.equal(localDays[date][0].tokens, 104);
  assert.equal(mergeDays(localDays, local, []), localDays);
});

test('duplicate segments across time zones do not create extra active days', () => {
  const records = [record('id', 25)];
  const localDays = summarize(records, scope);
  const same = wire([record('id', 25, 'Scene', next)]);
  const split = record('id', 10);
  split.days[next] = { '游戏开发': 20 };
  const newer = wire([split]);
  assert.deepEqual(mergeDays(localDays, wire(records), [same]), localDays);
  const merged = mergeDays(localDays, wire(records), [same, newer]);
  assert.equal(merged[date][0].tokens, 10);
  assert.equal(merged[next][0].tokens, 20);
});

test('validate a bounded schema and reject malformed or private payloads', () => {
  const example = wire([record('sample', 42)]);
  const clone = validateDigest(example);
  assert.deepEqual(clone, example);
  assert.notEqual(clone.days[date][0].parts[0], example.days[date][0].parts[0]);
  for (const value of [null, [], { version: 2, days: {} }, { ...example, email: 'extra' },
    { version: 1, days: { '2026-02-30': example.days[date] } },
    JSON.parse('{"version":1,"days":{"__proto__":[]}}')]) {
    assert.throws(() => validateDigest(value), /摘要/);
  }
  for (const change of [
    p => { p.notes = []; }, p => { p.name = ''; }, p => { p.name = 'a\u202eb'; },
    p => { p.name = '__/../'; }, p => { p.preview = '<img src=x>'; },
    p => { p.summary = 'secret abc'; }, p => { p.summary = '字'.repeat(97); },
    p => { p.parts.push([...p.parts[0]]); }, p => { p.parts[0][0] = 123; },
    p => { p.parts[0][0] = '0'.repeat(25); }, p => { p.parts = []; },
    ...[0, -5, 1.2, '5', NaN, Infinity, Number.MAX_SAFE_INTEGER].map(n => p => { p.parts[0][1] = n; })
  ]) {
    const bad = structuredClone(example);
    change(bad.days[date][0]);
    assert.throws(() => validateDigest(bad), /摘要/);
  }
});
