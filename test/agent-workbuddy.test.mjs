import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { discover, scan } from '../lib/agent-workbuddy.mjs';

const id = n => n.toString(16).padStart(32,'0');
const when = day => new Date(2026,6,day,12).getTime();
const json = (path,data) => writeFileSync(path,JSON.stringify(data));
const request = (n,day,tokens) => ({
  id:id(n),startedAt:when(day),messages:[],state:'complete',type:'craft',
  usage:{totalTokens:tokens,inputTokens:tokens-1,outputTokens:1,lastTokens:1,cacheTokens:20}
});
function fixture(t) {
  const temp=mkdtempSync(join(tmpdir(),'workbuddy-test-'));
  const env={LOCALAPPDATA:join(temp,'local'),APPDATA:join(temp,'roaming'),TOKEN_ATLAS_WORKBUDDY_DIR:''};
  const old={};
  for (const key of Object.keys(env)) {
    old[key]=process.env[key];
    process.env[key]=env[key];
  }
  t.after(()=>{
    for (const [key,v] of Object.entries(old)) {
      if (v===undefined) delete process.env[key];
      else process.env[key]=v;
    }
    rmSync(temp,{recursive:true,force:true});
  });
  const data=join(env.LOCALAPPDATA,'WorkBuddyExtension','Data');
  const history=join(data,'12345678-1234-1234-1234-123456789abc','VSCode',id(2),'history');
  let next=0;
  function workspace(name) {
    const metadata=join(env.APPDATA,'WorkBuddy','User','workspaceStorage',id(++next));
    mkdirSync(metadata,{recursive:true});
    json(join(metadata,'workspace.json'),{folder:'file:///c%3A/WorkBuddy/'+encodeURIComponent(name)});
    const space=createHash('md5').update('c:\\WorkBuddy\\'+name).digest('hex');
    return join(history,space);
  }
  function session(root,requests,messages=[]) {
    const dir=join(root,id(++next)), index=join(dir,'index.json');
    mkdirSync(join(dir,'messages'),{recursive:true});
    json(index,{messages,requests});
    return {dir,index};
  }
  return {temp,data,history,session,workspace};
}

test('WorkBuddy reads request totals, deduplicates copied history and separates projects and local days',async t=>{
  const {data,workspace,session}=fixture(t);
  assert.deepEqual(await discover(),[]);
  const alpha=workspace('地图 Demo'),beta=workspace('20260702164520');
  const original=session(alpha,[request(1,1,123),request(2,1,21),request(3,2,70),request(4,2,0)]);
  session(alpha,[request(1,1,125),request(2,1,21)]);
  session(beta,[request(5,1,45),{...request(6,1,0),usage:{inputTokens:100,outputTokens:6}}]);
  assert.deepEqual(await discover(),[data]);
  const first=await scan([data,data]);
  assert.equal(first.errors,0);
  assert.equal(first.files,3);
  assert.deepEqual(first.days['2026-07-01'].map(r=>[r.name,r.tokens]),[
    ['工作区 2026/07/02 16:45:20',151],['地图 Demo',146]
  ]);
  assert.equal(first.days['2026-07-02'][0].tokens,70);
  const cached=await scan([data],JSON.parse(JSON.stringify(first.cache)));
  assert.equal(cached.changed,false);
  assert.deepEqual(cached.days,first.days);
  writeFileSync(original.index,'{"requests":[');
  const partial=await scan([data],first.cache);
  assert.equal(partial.errors,1);
  assert.deepEqual(partial.days,first.days);
  json(original.index,{requests:[request(1,1,150)]});
  const next=await scan([data],partial.cache);
  assert.equal(next.changed,true);
  assert.equal(next.days['2026-07-01'][0].tokens,171);
  assert.equal(next.days['2026-07-02'],undefined);
});

test('WorkBuddy summarizes only visible text and does not cache private messages, IDs or file paths',async t=>{
  const {data,workspace,session}=fixture(t);
  const user={id:id(41),type:'text',role:'user',isComplete:true};
  const answer={id:id(42),type:'text',role:'assistant',isComplete:true};
  const req={...request(40,1,500),messages:[user.id,answer.id]};
  const {dir}=session(workspace('Library'),[req],[user,answer]);
  function message(meta,blocks) {
    json(join(dir,'messages',meta.id+'.json'),{...meta,
      extra:JSON.stringify({traceId:'private-trace'}),
      message:JSON.stringify({role:meta.role,content:blocks})
    });
  }
  message(user,[{type:'text',text:'<additional_data>private-system</additional_data><user_query>实现移动端日历的界面适配</user_query>'}]);
  message(answer,[{type:'reasoning',text:'已完成私有项目的 secret 内容'},
    {type:'text',text:'已完成离线日历的移动端适配，验证了日期切换和项目展开。'}]);
  const result=await scan([data]);
  const item=result.days['2026-07-01'][0];
  assert.equal(item.summary,'完成了离线日历的移动端适配。');
  assert.equal(item.preview,'离线日历的移动端适配');
  const output=JSON.stringify(result);
  assert.doesNotMatch(output,/private-|验证了日期|私有项目|实现移动端|secret|traceId|additional_data|user_query/);
  for (const raw of [user.id,answer.id,req.id,data,'Library']) {
    assert.equal(JSON.stringify(result.cache).includes(raw),false);
  }
});

test('WorkBuddy accepts a history override, ignores other file trees and never invents token counts',async t=>{
  const {data,workspace,history,session}=fixture(t);
  const folder=workspace('Journal');
  session(folder,[{...request(1,1,2),usage:{lastTokens:72}},{...request(2,1,3),usage:{totalTokens:-5}},
    {...request(3,1,12),startedAt:NaN},request(4,1,0),{...request(5,1,48),id:'../x'}]);
  session(join(history,'auth'),[request(7,1,92)]);
  process.env.TOKEN_ATLAS_WORKBUDDY_DIR=history;
  assert.deepEqual(await discover(),[history]);
  const first=await scan(await discover());
  assert.equal(first.files,0);
  assert.deepEqual(first.days,{});
  session(folder,[request(8,1,98)]);
  const next=await scan([data,history]);
  assert.equal(next.files,1);
  assert.equal(next.days['2026-07-01'][0].tokens,98);
  process.env.TOKEN_ATLAS_WORKBUDDY_DIR='../unsafe';
  assert.deepEqual(await discover(),[]);
});
