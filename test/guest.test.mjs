import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspect } from 'node:util';
import { zstdCompressSync } from 'node:zlib';

const source = readFileSync(new URL('../web/guest.js',import.meta.url),'utf8');
const read = new Function(source + '\nreturn readGuestFiles')();
const file = (text,name = 'session.jsonl') => new File([text],name);
const meta = (id,extra = {}) => ({type:'session_meta',payload:{
  id,creator_account_id:'workspace',creator_user_id:'person',cwd:'C:\\Private\\Atlas',...extra
}});
const ask = message => ({type:'event_msg',payload:{type:'user_message',message}});
const count = (total,last=total,d=1) => ({type:'event_msg',timestamp:new Date(2026,9,d,12).toISOString(),
  payload:{type:'token_count',info:{total_token_usage:{total_tokens:total},last_token_usage:{total_tokens:last}}}});
const log = (...items) => items.map(item=>JSON.stringify(item)).join('\r\n');
const snapshot = data => file('<script type="application/json" id="state">'+ JSON.stringify(data).replaceAll('<','\\u003c')
  + '</script><img src="https://invalid.example/x"><script>throw "executed"</script>','usage.html');

test('guest parser is file-only and counts a growing duplicate, forks and rollovers once',async () => {
  assert.doesNotMatch(source,/<\/script|fetch\s*\(|localStorage|sessionStorage|XMLHttpRequest|innerHTML|eval\s*\(/i);
  const progress = [];
  const initial = [meta('one'),ask('私人内容，帮我做界面设计'),count(100),count(100)];
  const view = await read([file(log(...initial)),file(log(...initial,count(125,25,2),count(3,3,2)),'renamed.jsonl'),
    file(log(meta('two',{forked_from_id:'one'}),count(300,5)), 'fork.jsonl')],p=>progress.push(p));
  assert.equal(view.guest,true);
  assert.equal(view.snapshot,true);
  assert.equal(view.remote,true);
  assert.deepEqual(view.cloud,{});
  assert.equal(view.local['2026-10-01'][0].name,'Atlas');
  assert.equal(view.local['2026-10-01'][0].tokens,105);
  assert.equal(view.local['2026-10-01'][0].preview,'界面设计');
  assert.equal(view.local['2026-10-02'][0].tokens,28);
  assert.equal(progress[0],0);
  assert.equal(progress.at(-1),100);
  assert.ok(progress.every((p,i)=>i===0 || p>progress[i-1]));
  assert.doesNotMatch(JSON.stringify(view),/私人内容|Private|workspace|person|forked_from_id/);
});

test('guest parser skips oversized and malformed lines and keeps last unterminated count',async () => {
  const input = log(meta('thread'))+'\n'+'X'.repeat(3*1024*1024)+'\n{\n'+log(
    {type:'response_item',payload:{role:'user',content:[{type:'input_text',text:'生成视频'}]}},count(65));
  const view = await read([file(input)]);
  assert.equal(view.local['2026-10-01'][0].tokens,65);
  assert.equal(view.local['2026-10-01'][0].preview,'视频制作');
  assert.equal(view.errors,1);
});

test('guest parser refuses mixed accounts and never guesses the owner of legacy batches',async () => {
  const one = file(log(meta('one'),count(4)));
  const legacy = file(log(meta('old',{creator_user_id:null}),count(2)));
  const other = extra => file(log(meta('two',extra),count(6)));
  await assert.rejects(read([one,other({creator_user_id:'second'})]),/同一个账号/);
  await assert.rejects(read([one,other({creator_account_id:'another'})]),/同一个账号/);
  await assert.rejects(read([file(log(meta('one'),count(4),meta('other',{creator_user_id:'two'}),count(10)))]),/同一个账号/);
  await assert.rejects(read([legacy,one]),/单独打开/);
  assert.equal((await read([legacy])).local['2026-10-01'][0].tokens,2);
  await assert.rejects(read([file('', 'log.jsonl.zst')]),/未压缩/);
  await assert.rejects(read([file('')]),/未找到/);
});

test('guest HTML import uses a bounded JSON allow-list and never executes markup',async () => {
  const info = {snapshot:true,today:'2026-10-01',cloud:{'2026-10-01':0},label:'private',
    local:{'2026-10-01':[{name:'demo',tokens:90,preview:'测试',summary:'<img src="/bad">',notes:['private']}]}};
  const view = await read([snapshot(info)]);
  assert.equal(view.today,'2026-10-01');
  assert.equal(view.cloud['2026-10-01'],0);
  assert.equal(view.local['2026-10-01'][0].preview,'测试');
  assert.doesNotMatch(JSON.stringify(view),/private|<img|notes/);
  await assert.rejects(read([snapshot({...info,today:'2026-02-31'})]),/快照/);
  await assert.rejects(read([snapshot({...info,snapshot:false})]),/快照/);
  await assert.rejects(read([snapshot({...info,cloud:{'2026-10-01':-3}})]),/快照/);
  await assert.rejects(read([snapshot(info),file('')]),/一份/);
  await assert.rejects(read([file('<script>throw 1</script>','fake.html')]),/快照/);
});

const directory = (files, options={}) => read(files,undefined,{directory:true,...options});

test('directory mode separates accounts, workspaces and legacy logs and honors a previous choice',async () => {
  const one = file(log(meta('one'),count(125,125,3)),'one.jsonl');
  const two = file(log(meta('two'),count(10)),'two.jsonl');
  const other = file(log(meta('one',{creator_user_id:'other'}),count(200,200,2)),'other.jsonl');
  const work = file(log(meta('one',{creator_account_id:'another'}),count(300)),'work.jsonl');
  const old = file(log(meta('old',{creator_user_id:null}),count(42,42,4)),'old.jsonl');
  const files = [one,two,other,work,old];
  const view = await directory(files);
  assert.ok(view.directory && view.guest && view.snapshot && view.remote);
  assert.equal(view.account,view.accounts[0].id);
  assert.match(view.account,/^[0-9a-f]{32}$/);
  assert.deepEqual(view.accounts.map(a => [a.latest,a.count]),[
    ['2026-10-03',2],['2026-10-02',1],['2026-10-01',1],['2026-10-04',1]
  ]);
  assert.equal(view.accounts[3].id,'legacy');
  assert.equal(view.local['2026-10-01'][0].tokens,10);
  assert.equal(view.local['2026-10-03'][0].tokens,125);
  assert.equal(Object.keys(view.local).length,2);
  const account = view.accounts[1].id;
  const chosen = await directory(files.reverse(),{account});
  assert.deepEqual(chosen.accounts,view.accounts);
  assert.equal(chosen.account,account);
  assert.equal(chosen.local['2026-10-02'][0].tokens,200);
  assert.equal(Object.keys(chosen.local).length,1);
  await assert.rejects(directory([one,two,old],{account}),e => e.code === 'accountMissing' && e.accounts.length === 2);
  const legacy = await directory([old]);
  assert.equal(legacy.account,'legacy');
  assert.equal(legacy.local['2026-10-04'][0].tokens,42);
});

test('directory mode skips non-session files and invalid segments without mixing their counts',async () => {
  const view = await directory([
    file(log(meta('valid'),count(9)),'one.jsonl'),
    file(log(meta('a'),count(100),meta('b',{creator_user_id:'b'}),count(200)),'mixed.jsonl'),
    file(log(meta('d'),count(Number.MAX_SAFE_INTEGER),count(1)),'invalid.jsonl'),
    file('invalid','bad.jsonl'),file('','empty.jsonl'),
    file(log(meta('wrong'),count(90)),'auth.json'),snapshot({})
  ]);
  assert.equal(view.local['2026-10-01'][0].tokens,9);
  assert.equal(view.accounts.length,1);
  assert.equal(view.accounts[0].count,1);
  assert.equal(view.errors,4);
  await assert.rejects(directory([file('','auth.json')]),/sessions/);
  await assert.rejects(directory([file('','empty.jsonl')]),/未找到/);
});

test('directory stats survive structured cloning without retaining private messages or IDs',async () => {
  const initial = new Map();
  const samples = (value,stamp) => new File([
    log(meta('private-id'),ask('敏感原文，帮我制作视频'),count(value))
  ],'private-filename.jsonl',{lastModified:stamp});
  const first = samples(111,1);
  const other = file(log(meta('other'),count(20)),'other.jsonl');
  const view = await directory([first,other],{cache:initial});
  assert.equal(view.local['2026-10-01'][0].tokens,131);
  const cache = structuredClone(initial);
  assert.doesNotMatch(inspect([cache,view],{depth:null}),/private-id|private-filename|Private|敏感原文|workspace|person/);
  assert.equal(cache.size,2);
  first.slice = () => assert.fail('unchanged file was re-read');
  const cached = await directory([first],{cache});
  assert.equal(cached.local['2026-10-01'][0].tokens,111);
  assert.equal(cache.size,1);
  assert.equal((await directory([samples(222,2)],{cache})).local['2026-10-01'][0].tokens,222);
  assert.equal((await directory([samples(4444,2)],{cache})).local['2026-10-01'][0].tokens,4444);
  await assert.rejects(directory([],{cache}),/sessions/);
  assert.equal(cache.size,0);
});

test('directory mode preserves permission errors and never accepts a partial compressed file',async () => {
  const blocked = file('blocked','unreadable.jsonl');
  const good = file(log(meta('valid'),count(22)),'valid.jsonl');
  blocked.slice = () => ({arrayBuffer:async () => { throw new DOMException('private path','NotAllowedError'); }});
  await assert.rejects(directory([good,blocked]),e => e.name === 'NotAllowedError' && !e.message.includes('private'));
  const compressed = file('compressed','compressed.jsonl.zst');
  const view = await directory([good,compressed]);
  assert.equal(view.compressionErrors,1);
  assert.equal(view.local['2026-10-01'][0].tokens,22);
  await assert.rejects(directory([compressed]),/无法解压/);
  const broken = new Function('decodeZstd',source + '\nreturn readGuestFiles')(async function*() {
    yield new TextEncoder().encode(log(meta('partial'),count(999))+'\n');
    throw new DOMException('bad frame','DataError');
  });
  const partial = await broken([good,compressed],undefined,{directory:true});
  assert.equal(partial.local['2026-10-01'][0].tokens,22);
  assert.equal(partial.errors,1);
});

test('authorized folder scans decompress Zstandard logs and deduplicate copies, not segments',async () => {
  const scripts = ['fzstd.js','zstd.js','guest.js'].map(name =>
    readFileSync(new URL('../web/' + name,import.meta.url),'utf8')).join('\n');
  const scan = new Function(scripts + '\nreturn readGuestFiles')();
  const id = '22000000-0000-4000-8000-000000000000';
  const name = 'rollout-' + id + '.jsonl';
  const first = file(log(meta('thread'),count(12)),name);
  const archive = file(zstdCompressSync(log(meta('thread'),count(12),count(17))),name + '.zst');
  const second = file(zstdCompressSync(log(meta('thread'),ask('视频制作'),count(25))),
    'rollout-22000000-0000-4000-8000-000000000001.jsonl.zst');
  const invalid = file('not a frame','broken.jsonl.zst');
  const progress = [], cache = new Map();
  const view = await scan([first,archive,second,invalid],n=>progress.push(n),{directory:true,cache});
  assert.equal(view.compressionErrors,1);
  assert.equal(view.accounts[0].count,1);
  assert.equal(view.local['2026-10-01'][0].tokens,42);
  assert.equal(view.local['2026-10-01'][0].preview,'视频制作');
  assert.equal(progress.at(-1),100);
  assert.ok(progress.every((p,i)=>i===0 || p>progress[i-1]));
  assert.equal(cache.size,3);
});

test('cache keys distinguish identical file names in different subfolders',async () => {
  const files = ['a','b'].map((key,i) => {
    const entry = new File([log(meta(key),count(i+1))],'same.jsonl',{lastModified:100});
    Object.defineProperty(entry,'webkitRelativePath',{value:'sessions/' + key + '/same.jsonl'});
    return entry;
  });
  const cache = new Map();
  const view = await directory(files,{cache});
  assert.equal(view.local['2026-10-01'][0].tokens,3);
  assert.equal(cache.size,2);
  assert.equal((await directory([files[1]],{cache})).local['2026-10-01'][0].tokens,2);
  assert.equal(cache.size,1);
});
