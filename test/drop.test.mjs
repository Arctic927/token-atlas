import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../web/drop.js',import.meta.url),'utf8');
const drop = new Function(source+'\nreturn droppedSessions;')();
const transfer = (...roots) => ({
  items:roots.map(root => ({kind:'file',webkitGetAsEntry:()=>root}))
});
const folder = (name,...pages) => ({name,isDirectory:true,createReader() {
  let i = 0;
  return {readEntries(resolve) { queueMicrotask(()=>resolve(pages[i++] || [])); }};
}});
const file = name => ({name,isFile:true,file(resolve) { resolve(new File(['demo'],name)); }});

test('folder drop validates the entire selection synchronously before enumeration',async () => {
  let calls = 0;
  const denied = name => ({name,isDirectory:true,createReader(){calls++;}});
  for (const root of [denied('.codex'),denied('2026'),denied('Desktop'),file('sessions')]) {
    await assert.rejects(drop(transfer(root)),/sessions/);
  }
  await assert.rejects(drop(transfer(denied('sessions'),denied('sessions'))),/一个 sessions/);
  await assert.rejects(drop(transfer()),/一个 sessions/);
  assert.equal(calls,0);
  let read = false;
  const task = drop({items:[{kind:'file',webkitGetAsEntry() {
    read = true;
    return folder('sessions',[file('example.jsonl')]);
  }}]});
  assert.equal(read,true);
  assert.equal((await task).files.length,1);
});

test('folder drop reads all pages, matches nested paths to files and skips hidden and unrelated entries',async () => {
  const page = Array.from({length:100},(_,i)=>file('example-'+i+'.jsonl'));
  let calls = 0;
  const hidden = {name:'.config',isDirectory:true,createReader(){calls++;}};
  const blocked = ['.secret.jsonl','auth.json','other.txt','../bad.jsonl','sub\\bad.jsonl'].map(name=>({
    name,isFile:true,file(resolve){calls++;resolve(new File([],name));}
  }));
  const dir = folder('sessions',[hidden,...blocked],[
    folder('2026',[folder('01',page,[file('log.jsonl.zst')]),folder('02',page)])
  ]);
  const events = [];
  const {files,paths} = await drop(transfer(dir),n=>events.push(n));
  assert.equal(calls,0);
  assert.deepEqual(events,[100,200]);
  assert.equal(files.length,201);
  assert.equal(paths[100],'sessions/2026/01/log.jsonl.zst');
  assert.equal(paths.at(-1),'sessions/2026/02/example-99.jsonl');
  assert.deepEqual(paths,files.map(f=>f.webkitRelativePath));
  assert.deepEqual(structuredClone(paths),paths);
});

test('folder drop reports unsupported browsers, blocked access and empty directories',async () => {
  await assert.rejects(drop({items:[{kind:'file'}]}),/浏览器无法读取/);
  await assert.rejects(drop(transfer(null)),/浏览器无法读取/);
  await assert.rejects(drop(transfer(folder('sessions'))),/没有可读取/);
  const broken = name => ({...file('bad.jsonl'),file(resolve,reject){reject(new DOMException('hidden',name));}});
  await assert.rejects(drop(transfer(folder('sessions',[broken('NotAllowedError')]))),/检查文件夹权限/);
  const result = await drop(transfer(folder('sessions',[broken('NotFoundError'),file('current.jsonl')])));
  assert.deepEqual(result.paths,['sessions/current.jsonl']);
  assert.doesNotMatch(source,/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|getAsFileSystemHandle|showDirectoryPicker|createWritable|removeEntry)\s*\(/);
});
