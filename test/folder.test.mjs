import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildSite} from '../lib/mirror.mjs';
import {desktopEntry} from '../lib/http.mjs';

const script = name => readFileSync(new URL('../web/'+name+'.js',import.meta.url),'utf8');
const worker = new Function('self',script('guest')+'\n'+script('folder-worker'));
async function send(data) {
  const events = [];
  const scope = {postMessage: message => events.push(message)};
  worker(scope);
  await scope.onmessage({data:{directory:true,cache:new Map(),...data}});
  return events.at(-1);
}
const directory = (name,children) => ({name,kind:'directory',async *values(){yield* children;}});
function example(name='rollout.jsonl') {
  const log = [{type:'session_meta',payload:{id:'test',cwd:'/work/demo'}},
    {type:'event_msg',timestamp:'2026-12-16T08:00:00Z',payload:{type:'token_count',info:{total_token_usage:{total_tokens:378}}}}];
  return new File([log.map(row=>JSON.stringify(row)).join('\n')],name);
}

test('folder reader rejects the Codex root and unrelated folders before traversing',async () => {
  for (const name of ['.codex','Desktop','archived_sessions','2026']) {
    const handle = {kind:'directory',name,values(){assert.fail('directory was enumerated');}};
    assert.match((await send({handle})).failure.message,/sessions/);
  }
  const file = example();
  file.webkitRelativePath = '.codex/sessions/demo.jsonl';
  assert.match((await send({files:[file]})).failure.message,/sessions/);
});

test('folder reader recurses, skips hidden folders and never opens unrelated files',async () => {
  const forbidden = {kind:'file',name:'auth.json',getFile(){assert.fail('unrelated file');}};
  const session = {kind:'file',name:'rollout.jsonl',getFile:async()=>example()};
  const hidden = directory('.other',[{...forbidden,name:'x.jsonl'}]);
  const handle = directory('sessions',[hidden,forbidden,directory('2026',[directory('12',[session])])]);
  const {view,cache} = await send({handle});
  assert.equal(view.local['2026-12-16'][0].tokens,378);
  assert.equal(cache.size,1);
});

test('an active file is retried once, lack of permission is returned immediately',async () => {
  for (const name of ['NotReadableError','NotAllowedError']) {
    let calls = 0;
    const handle = directory('sessions',[{kind:'file',name:'rollout.jsonl',async getFile() {
      const f = example();
      if (++calls === 1) f.slice = ()=>({async arrayBuffer(){throw new DOMException('',name);}});
      return f;
    }}]);
    const result = await send({handle});
    if (name==='NotAllowedError') {
      assert.equal(calls,1);
      assert.equal(result.failure.name,name);
    } else {
      assert.equal(calls,2);
      assert.equal(result.view.accounts[0].count,1);
    }
  }
});

test('built website uses only read access and a bundled, offline parser',()=>{
  const page = buildSite()['index.html'];
  assert.match(page,/获取本地权限/);
  assert.match(page,/worker-src blob:/);
  assert.match(page,/showDirectoryPicker\(\{id:'codex-sessions',mode:'read'\}/);
  assert.doesNotMatch(page,/\/\* (?:GUEST|WORKER) \*\/|readwrite['"]\s*\}\)|<\/script>\s*<script src/);
  assert.match(page,/http:\/\/127\.0\.0\.1:43721\/open" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(page,/id="folder-remember"[^>]*checked/);
  for (const name of ['folder','folder-worker','guest','zstd','drop']) {
    assert.doesNotMatch(script(name),/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|importScripts|createWritable|removeEntry)\s*\(/);
  }
});

test('desktop shortcut only serves a fixed page to a user-activated top-level navigation',()=>{
  const headers = {'sec-fetch-mode':'navigate','sec-fetch-dest':'document','sec-fetch-user':'?1'};
  const open = (changes, method='GET', url='/open') => {
    const response = {setHeader(){},writeHead(code){this.status=code;},end(html){this.html=html;}};
    if (desktopEntry({method,url,headers:{...headers,...changes}},response)) return response;
  };
  const page = open({});
  assert.equal(page.status,200);
  assert.match(page.html,/location\.replace\("\/"\)/);
  assert.doesNotMatch(page.html,/account|\/api|\/manage|usage.bin/);
  for (const changes of [{'sec-fetch-user':undefined},{'sec-fetch-dest':'iframe'},{'sec-fetch-mode':'cors'}]) {
    assert.equal(open(changes).status,403);
  }
  assert.equal(open({},'POST').status,403);
  assert.equal(open({},'GET','/open?redirect=example'),undefined);
  assert.equal(open({},'GET','/api'),undefined);
});

test('worker receives relative names of dropped files even when the clone omits custom properties',async()=>{
  const files = [example()];
  const {view} = await send({files,paths:['sessions/2026/12/rollout.jsonl']});
  assert.equal(view.local['2026-12-16'][0].tokens,378);
  const invalid = await send({files:[example()],paths:['.codex/rollout.jsonl']});
  assert.match(invalid.failure.message,/sessions/);
});
