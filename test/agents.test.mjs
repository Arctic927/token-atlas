import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { appendFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';

const day = '2026-05-13';
const added = ['antigravity','gemini','opencode','qwen','kimi'];
const timestamp = day+'T12:00:00';
const line = value => JSON.stringify(value) + '\n';
const claudeEntry = (tokens,project='Luna',at=timestamp) => line({
  type:'assistant',timestamp:at,cwd:'/demo/'+project,
  message:{id:randomUUID(),role:'assistant',usage:{input_tokens:tokens},
    content:[{type:'text',text:'完成了月相日历的移动端适配。'}]}
});

async function sandbox(t) {
  const root = await mkdtemp(join(tmpdir(),'atlas-agents-'));
  const home = join(root,'home'), codex = join(home,'codex'), claude = join(home,'claude');
  const cli = join(home,'unexpected.mjs'), sentinel = join(home,'unexpected-call');
  let child;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const closed = once(child,'close',{signal:AbortSignal.timeout(5000)});
    child.stdin.end();
    try { assert.deepEqual(await closed,[0,null]); }
    finally { if (child.exitCode === null) child.kill(); }
  }
  t.after(async () => {
    try {
      await stop();
      await assert.rejects(readFile(sentinel),{code:'ENOENT'});
    } finally { await rm(root,{recursive:true,force:true,maxRetries:5}); }
  });
  for (const name of ['server.mjs','lib','web']) {
    await cp(new URL('../'+name,import.meta.url),join(root,name),{recursive:true});
  }
  await mkdir(codex,{recursive:true});
  // A local-only calendar must never invoke an account CLI, even on manual refresh.
  await writeFile(cli,"import {writeFileSync} from 'node:fs'; writeFileSync(new URL('./unexpected-call',import.meta.url),'called');");
  async function start() {
    const probe = createServer();
    probe.listen(0,'127.0.0.1');
    await once(probe,'listening');
    const {port} = probe.address();
    await new Promise(resolve => probe.close(resolve));
    const signal = AbortSignal.timeout(15000);
    child = spawn(process.execPath,['server.mjs','--desktop'],{
      cwd:root,windowsHide:true,env:{
        SystemRoot:process.env.SystemRoot,HOME:home,USERPROFILE:home,
        APPDATA:home,LOCALAPPDATA:home,CODEX_HOME:codex,TOKEN_ATLAS_CODEX:cli,
        TOKEN_ATLAS_PORT:String(port),TOKEN_ATLAS_CLAUDE_DIR:claude,
        ...Object.fromEntries(added.map(id=>['TOKEN_ATLAS_'+id.toUpperCase()+'_DIR',join(home,id)])),
        TOKEN_ATLAS_DSH_DIR:join(home,'dsh'),TOKEN_ATLAS_WORKBUDDY_DIR:join(home,'workbuddy')
      }
    });
    const output = createInterface({input:child.stdout,signal})[Symbol.asyncIterator]();
    assert.equal((await output.next()).value,'atlas:ready');
    assert.equal((await output.next()).value,'atlas:background=0');
    const request = (path,body,headers={'X-Atlas':'1'}) => fetch('http://127.0.0.1:'+port+path,{
      signal,method:body ? 'POST' : 'GET',headers:{...headers,'Content-Type':'application/json'},
      body:body ? JSON.stringify(body) : undefined
    });
    async function json(path,body) {
      const response = await request(path,body);
      assert.equal(response.status,200);
      return response.json();
    }
    const action = (action,id,handle) => json('/agents',{action,id,handle});
    async function settled(id) {
      for (;;) {
        const state = await json('/api');
        const agent = id === 'overview' ? state.overview : state.agents.find(a=>a.id===id);
        if (!agent.scanning) return state;
        await wait(20);
      }
    }
    return {request,action,json,settled};
  }
  return {start,stop,codex,claude,root};
}

test('upgrades use built-in icons while preserving the old cache and allowing new overrides',async t => {
  const {root,start,stop} = await sandbox(t);
  const icon = await readFile(join(root,'web','icon.png'));
  const old = join(root,'.local','agent-icons');
  const custom = join(root,'.local','custom-agent-icons');
  await mkdir(old,{recursive:true});
  await writeFile(join(old,'codex.png'),icon);
  const upgraded = await start();
  const page = await (await upgraded.request('/')).text();
  assert.doesNotMatch(page,/\.agent-icon\.codex svg\{display:none\}/);
  assert.deepEqual(await readFile(join(old,'codex.png')),icon);
  await stop();
  await mkdir(custom);
  await writeFile(join(custom,'claude.png'),icon);
  const optedIn = await start();
  const next = await (await optedIn.request('/')).text();
  assert.match(next,/\.agent-icon\.claude svg\{display:none\}/);
  assert.doesNotMatch(next,/\.agent-icon\.codex svg\{display:none\}/);
});

test('local desktop switches sources, refreshes independently and exports only the active calendar',async t => {
  const {start,codex,claude} = await sandbox(t);
  for (const [folder,project,account,at,count] of [
    ['sessions','Orion','sample',timestamp,713],
    ['archived_sessions','Ceres','second','2026-05-12T12:00:00',270]
  ]) {
    const id=randomUUID(), sessions=join(codex,folder);
    await mkdir(sessions);
    await writeFile(join(sessions,'rollout-'+id+'.jsonl'),[
      {type:'session_meta',timestamp:at,payload:{id,cwd:'/demo/'+project,creator_account_id:account,creator_user_id:'local'}},
      {type:'event_msg',timestamp:at,payload:{type:'token_count',info:{total_token_usage:{total_tokens:count}}}}
    ].map(line).join(''));
  }
  await mkdir(claude);
  const path=join(claude,'usage.jsonl');
  await writeFile(path,claudeEntry(51));
  const {request,action,json,settled} = await start();
  const initial=await json('/api');
  assert.deepEqual(initial.agents.map(a=>a.id),['codex','claude','antigravity','gemini','opencode','dsh','workbuddy','qwen','kimi']);
  assert.ok(initial.agents.every(a=>!a.connected));
  assert.equal(initial.overview.connected,false);
  for (const action of ['select','connect','disconnect','workspace']) {
    assert.equal((await request('/agents',{action,id:'overview'})).status,400);
  }
  assert.equal((await request('/manage',{action:'list'})).status,404);
  const connect={action:'connect',id:'claude'};
  assert.equal((await request('/agents',connect,{})).status,403);
  assert.equal((await request('/agents',connect,{'X-Atlas':'1',Origin:'https://example.test'})).status,403);
  assert.equal((await request('/agents',{action:'select',id:'claude'})).status,400);
  assert.equal((await request('/agents',{action:'connect',id:'../file'})).status,400);
  await action('connect','codex');
  const first=await settled('codex');
  assert.equal(first.agent.id,'codex');
  assert.equal(first.local[day][0].tokens,713);
  assert.equal(first.workspaces.length,2);
  assert.doesNotMatch(JSON.stringify(first),/Ceres/);
  assert.equal((await request('/agents',{action:'workspace',id:'codex',handle:'invalid'})).status,400);
  const second=await action('workspace','codex',first.workspaces[1].handle);
  assert.equal((await request('/snapshot?source='+first.exportId)).status,409);
  assert.equal(second.local['2026-05-12'][0].tokens,270);
  assert.doesNotMatch(JSON.stringify(second),/Orion/);
  await action('workspace','codex',first.workspaces[0].handle);
  await action('connect','claude');
  const connected=await settled('claude');
  assert.equal(connected.agent.id,'codex');
  assert.deepEqual(connected.local,first.local);
  assert.doesNotMatch(JSON.stringify(connected),/Luna/);
  const other=await action('select','claude');
  assert.equal((await request('/snapshot?source='+first.exportId)).status,409);
  assert.equal((await request('/snapshot?source='+other.exportId+'&brief=1')).status,200);
  const cn = await request('/snapshot?source='+other.exportId+'&lang=zh-CN&brief=1');
  assert.match(await cn.text(),/<html lang="zh-CN" data-export-language="zh-CN">/);
  const en = await request('/snapshot?lang=unknown');
  assert.match(await en.text(),/<html lang="en" data-export-language="en">/);
  assert.equal(other.local[day][0].tokens,51);
  await appendFile(path,claudeEntry(12));
  await json('/api',{});
  const refreshed=await settled('claude');
  assert.equal(refreshed.local[day][0].tokens,63);
  assert.equal(refreshed.local[day][0].name,'Luna');
  assert.ok(refreshed.local[day][0].summary);
  assert.deepEqual(refreshed.cloud,{});
  assert.doesNotMatch(JSON.stringify(refreshed),/Orion|\/demo\//);
  for (const brief of [false,true]) {
    const response=await request(brief ? '/snapshot?brief=1' : '/snapshot');
    assert.match(response.headers.get('Content-Disposition'),/Token-Atlas-claude-/);
    const html=await response.text();
    assert.doesNotMatch(html,/Orion|Ceres|\/demo\//);
    const snapshot=JSON.parse(html.match(/<script[^>]*id="state"[^>]*>([^<]+)<\/script>/)[1]);
    assert.equal(snapshot.snapshot,true);
    assert.equal(snapshot.agent.id,'claude');
    for (const key of ['agents','overview','profileId','workspaces']) assert.ok(!(key in snapshot));
    if (brief) assert.deepEqual(snapshot.local[day],[{name:'Luna',tokens:63}]);
    else assert.deepEqual(snapshot.local,refreshed.local);
  }
  assert.deepEqual((await action('select','codex')).local,first.local);
});

test('overview sums local days per app, respects workspace changes and exports only agent totals',async t => {
  const {start,codex,claude} = await sandbox(t);
  await mkdir(join(codex,'sessions'));
  for (const [project,account,count] of [['Orion','team',713],['Ceres','other',270]]) {
    const id = randomUUID(), at = account === 'team' ? timestamp : '2026-05-12T12:00:00';
    await writeFile(join(codex,'sessions','rollout-'+id+'.jsonl'),[
      {type:'session_meta',timestamp:at,payload:{id,cwd:'/demo/'+project,creator_account_id:account,creator_user_id:'local'}},
      {type:'event_msg',timestamp:at,payload:{type:'token_count',info:{total_token_usage:{total_tokens:count}}}}
    ].map(line).join(''));
  }
  await mkdir(claude);
  await writeFile(join(claude,'usage.jsonl'),
    claudeEntry(27)+claudeEntry(260,'Orion')+claudeEntry(800,'Orion','2026-05-12T12:00:00'));
  const {request,action,settled} = await start();
  await action('connect','codex');
  const initial = await settled('codex');
  assert.equal(initial.overview.connected,true);
  assert.equal(initial.agent.id,'codex');
  const single = await action('select','overview');
  const agent = (id,name,tokens) => ({id,name,tokens});
  const top = agent('codex','Codex',713);
  assert.deepEqual(single.local,{[day]:[top]});
  await action('connect','claude');
  const overview = await settled('claude');
  assert.equal(overview.profileId,'overview');
  assert.deepEqual(overview.agent,overview.overview);
  assert.equal(overview.agents.length,9);
  assert.deepEqual(overview.local,{
    [day]:[top,agent('claude','Claude',287)],
    '2026-05-12':[agent('claude','Claude',800)]
  });
  assert.doesNotMatch(JSON.stringify(overview),/Orion|Ceres|Luna|月相日历|workspaces/);
  assert.equal((await request('/snapshot?source='+single.exportId)).status,409);
  for (const suffix of ['','&brief=1']) {
    const res = await request('/snapshot?source='+overview.exportId+suffix);
    assert.equal(res.status,200);
    assert.match(res.headers.get('Content-Disposition'),/Token-Atlas-overview-/);
    const html=await res.text();
    assert.doesNotMatch(html,/Orion|Ceres|Luna|月相日历/);
    const snapshot = JSON.parse(html.match(/<script[^>]*id="state"[^>]*>([^<]+)<\/script>/)[1]);
    assert.equal(snapshot.agent.id,'overview');
    assert.deepEqual(snapshot.local,overview.local);
    for (const key of ['agents','overview','profileId','exportId','workspaces']) assert.ok(!(key in snapshot));
  }
  await action('select','codex');
  await action('workspace','codex',initial.workspaces[1].handle);
  const other = await action('select','overview');
  assert.deepEqual(other.local,{
    [day]:[agent('claude','Claude',287)],
    '2026-05-12':[agent('claude','Claude',800),agent('codex','Codex',270)]
  });
  assert.equal((await request('/snapshot?source='+overview.exportId)).status,409);
  const reduced = await action('disconnect','codex');
  assert.equal(reduced.agent.id,'overview');
  assert.equal((await request('/snapshot?source='+other.exportId)).status,409);
  assert.deepEqual(reduced.local['2026-05-12'],[agent('claude','Claude',800)]);
  const empty = await action('disconnect','claude');
  assert.equal(empty.agent.id,'codex');
  assert.equal(empty.overview.connected,false);
  assert.deepEqual(empty.local,{});
});

test('overview refreshes enabled readers on demand and on restart, keeping failed reads visible as stale', async t => {
  const {start,stop,claude,root} = await sandbox(t);
  const chats = join(root,'home','qwen','projects','example','chats');
  const gemini = join(root,'home','gemini','tmp','demo','chats');
  for (const dir of [chats,gemini,claude]) await mkdir(dir,{recursive:true});
  const qwenFile = join(chats,'qwen.jsonl'), claudeFile = join(claude,'messages.jsonl');
  const qwen = tokens => line({type:'assistant',timestamp,uuid:randomUUID(),cwd:'/demo/Test',usageMetadata:{totalTokenCount:tokens}});
  await writeFile(claudeFile,claudeEntry(90));
  await writeFile(qwenFile,qwen(40));
  await writeFile(join(gemini,'session-a.jsonl'),line({type:'gemini',timestamp,id:'g1',tokens:{total:10}}));
  const app = await start();
  for (const id of ['claude','gemini','qwen']) {
    await app.action('connect',id);
    assert.equal((await app.settled(id)).agents.find(a=>a.id===id).connected,true);
  }
  const before = await app.action('select','overview');
  assert.deepEqual(before.local[day].map(a=>a.tokens),[90,40,10]);
  await appendFile(claudeFile,claudeEntry(30));
  await appendFile(qwenFile,qwen(100));
  const pending = await app.json('/api',{});
  assert.ok(pending.scanning && pending.agent.scanning);
  assert.deepEqual(pending.agents.filter(a=>a.scanning).map(a=>a.id),['claude','gemini','qwen']);
  const refreshed = await app.settled('overview');
  assert.deepEqual(refreshed.local[day].map(a=>a.tokens),[140,120,10]);
  assert.equal(refreshed.exportId,before.exportId);
  assert.equal(refreshed.syncError,'');
  await stop();
  await appendFile(qwenFile,qwen(44));
  await rm(claudeFile);
  const next = await start();
  const resumed = await next.settled('overview');
  assert.equal(resumed.agent.id,'overview');
  assert.ok(resumed.agent.connected && resumed.syncError);
  assert.deepEqual(resumed.local[day].map(a=>a.tokens),[184,120,10]);
  const stale = resumed.agents.find(a=>a.id==='claude');
  assert.ok(stale.synced && stale.enabled && stale.problem && !stale.connected);
  await writeFile(claudeFile,claudeEntry(19));
  await next.json('/api',{});
  const recovered = await next.settled('overview');
  assert.equal(recovered.syncError,'');
  assert.deepEqual(recovered.local[day].map(a=>a.tokens),[184,19,10]);
  await next.action('select','qwen');
  const single = await next.json('/api',{});
  assert.deepEqual(single.agents.filter(a=>a.scanning).map(a=>a.id),['qwen']);
});

test('new apps stay dim on missing data, and retrying switches only after a successful read',async t => {
  const {start,root,claude} = await sandbox(t);
  await mkdir(claude);
  await writeFile(join(claude,'usage.jsonl'),claudeEntry(51));
  const {action,settled} = await start();
  await action('connect','claude');
  await settled('claude');
  const selected = await action('select','claude');
  for (const id of added) {
    await action('connect',id);
    const view = await settled(id);
    assert.deepEqual(view.local,selected.local);
    const app = view.agents.find(a=>a.id===id);
    assert.match(app.problem,/未找到本机会话/,id);
    assert.ok(!app.enabled && !app.connected);
  }
  const chats = join(root,'home','qwen','projects','nebula','chats');
  await mkdir(chats,{recursive:true});
  const file = join(chats,'conversation.jsonl');
  await writeFile(file,line({type:'user',timestamp,uuid:'q1'}));
  await action('connect','qwen');
  const empty = (await settled('qwen')).agents.find(a=>a.id==='qwen');
  assert.match(empty.problem,/没有 Token/);
  assert.ok(!empty.connected && !empty.enabled);
  await appendFile(file,line({type:'assistant',timestamp,cwd:'/test/Nebula',uuid:'q2',usageMetadata:{totalTokenCount:321}}));
  await action('connect','qwen');
  const next = await settled('qwen');
  assert.deepEqual(next.local,selected.local);
  assert.equal(next.agents.find(a=>a.id==='qwen').connected,true);
  assert.equal((await action('select','qwen')).local[day][0].tokens,321);
});

test('a missing application can retry, persist its connection, and disconnect without changing its logs',async t => {
  const {start,stop,claude} = await sandbox(t);
  const app=await start();
  await app.action('connect','claude');
  const initial = await app.settled('claude');
  assert.equal(initial.overview.connected,false);
  const failed=initial.agents.find(a=>a.id==='claude');
  assert.ok(failed.problem);
  assert.equal(failed.connected,false);
  await mkdir(claude);
  const path=join(claude,'session.jsonl'), contents=claudeEntry(37);
  await writeFile(path,contents);
  await app.action('connect','claude');
  const retried=(await app.settled('claude')).agents.find(a=>a.id==='claude');
  assert.equal(retried.connected,true);
  assert.equal(retried.problem,'');
  await app.action('select','claude');
  await stop();
  const next=await start();
  const resumed=await next.settled('claude');
  assert.equal(resumed.agent.id,'claude');
  assert.equal(resumed.local[day][0].tokens,37);
  await next.json('/api',{});
  const cleared=await next.action('disconnect','claude');
  assert.equal(cleared.agents.find(a=>a.id==='claude').enabled,false);
  assert.deepEqual(cleared.local,{});
  assert.equal(await readFile(path,'utf8'),contents);
  await stop();
  const reopened=await start();
  const empty=await reopened.json('/api');
  assert.ok(empty.agents.every(a=>!a.connected));
  assert.deepEqual(empty.local,{});
});
