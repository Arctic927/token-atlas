import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discover, scan } from '../lib/agent-gemini.mjs';

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(),'atlas-gemini-'));
  t.after(() => rm(home,{recursive:true,force:true,maxRetries:5}));
  const base = join(home,'.gemini'), projects = join(base,'tmp'), project = join(projects,'star-map');
  const chats = join(project,'chats');
  await mkdir(chats,{recursive:true});
  return {home,base,projects,project,chats,file:join(chats,'session-abc.jsonl')};
}
const line = msg => JSON.stringify(msg) + '\n';
const timestamp = new Date(2026,4,3,23,59).toISOString();
const turn = (id,tokens,extra = {}) => ({type:'gemini',id,timestamp,tokens,...extra});

test('Gemini discovers CLI chats, joins old snapshots and replayed messages, and excludes cached input',async t => {
  const {home,base,projects,project,chats,file} = await fixture(t);
  for (const key of ['TOKEN_ATLAS_GEMINI_DIR','GEMINI_CLI_HOME']) {
    const saved = process.env[key];
    t.after(() => { if (saved === undefined) delete process.env[key]; else process.env[key] = saved; });
    delete process.env[key];
  }
  process.env.GEMINI_CLI_HOME = home;
  assert.deepEqual(await discover(),[projects]);
  process.env.TOKEN_ATLAS_GEMINI_DIR = join(home,'absent');
  assert.deepEqual(await discover(),[]);
  process.env.TOKEN_ATLAS_GEMINI_DIR = base;
  assert.deepEqual(await discover(),[projects]);
  process.env.TOKEN_ATLAS_GEMINI_DIR = projects;
  assert.deepEqual(await discover(),[projects]);

  const first = turn('private-message',{input:94,output:6,cached:50,total:100},{
    content:[{thought:true,text:'完成了内部验证。'},{text:'已完成星图界面的移动端适配，验证了日期切换和图标展开。'}]
  });
  const history = [{id:'user',type:'user',content:'请帮我制作便于手机浏览的地图功能。'},first];
  await writeFile(join(project,'.project_root'),'D:\\Private\\StarMap\n');
  await writeFile(join(chats,'session-abc.json'),JSON.stringify({sessionId:'abc',messages:history}));
  await writeFile(join(chats,'settings.json'),JSON.stringify({messages:[turn('unrelated',{total:1000})]}));
  await writeFile(file,[
    {sessionId:'abc',projectHash:'secret'},
    ...history,{$set:{messages:history}},
    turn('latest',null),turn('latest',{total:25}),turn('latest',{total:22}),
    {$rewindTo:'private-message'},
    turn('other',{input:100,output:15,cached:70,thoughts:8,tool:2},{
      timestamp:new Date(2026,4,4,0,1).toISOString()
    })
  ].map(line).join(''));
  await mkdir(join(chats,'parent-uuid'));
  await writeFile(join(chats,'parent-uuid','sub.jsonl'),line(turn('sub',{total:8},{content:'完成了内部任务。'})));
  const result = await scan([projects,chats]);
  assert.equal(result.errors,0);
  assert.equal(result.files,3);
  assert.deepEqual(result.days['2026-05-03'],[
    {name:'StarMap',tokens:130,summary:'完成了星图界面的移动端适配。',preview:'星图界面的移动端适配'}
  ]);
  assert.equal(result.days['2026-05-04'][0].tokens,125);
  assert.doesNotMatch(JSON.stringify(result),/private-message|Private|secret|请帮我|内部|日期切换/);
});

test('Gemini handles unsized messages, snapshots with no supported metadata and cache refresh',async t => {
  const {projects,file} = await fixture(t);
  await writeFile(file,line({not:'a message'}));
  assert.equal((await scan([projects])).problem,'unsupported');
  await writeFile(file,line(turn('wrong',{total:'4'}))+line(turn('no-usage',null)));
  assert.equal((await scan([projects])).problem,'noUsage');
  await appendFile(file,line(turn('answer',{total:45})));
  const first = await scan([projects]);
  assert.equal(first.days['2026-05-03'][0].name,'star-map');
  assert.equal((await scan([projects],first.cache)).changed,false);
  await appendFile(file,line(turn('answer',{total:47})));
  const revised = await scan([projects],JSON.parse(JSON.stringify(first.cache)));
  assert.equal(revised.changed,true);
  assert.equal(revised.days['2026-05-03'][0].tokens,47);
  await rm(file);
  assert.deepEqual(await scan([projects],revised.cache),{files:0,cache:{},days:{},errors:0,changed:true});
});
