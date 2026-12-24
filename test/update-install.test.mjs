import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backupOriginal, finishSwap, prepareSwap } from '../lib/update-install.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const old = 'MZ test previous', next = 'MZ test new';
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'atlas-apply-'));
  t.after(()=>rm(dir,{force:true,recursive:true,maxRetries:4}));
  const name = 'My app 测试.exe', exe = join(dir,name);
  await writeFile(exe,old);
  await writeFile(join(dir,'user-data.txt'),'keep');
  const files = await prepareSwap(exe,digest(next));
  await writeFile(files.next,next);
  await backupOriginal(files);
  return {files,async verify(expected) {
    assert.equal(await readFile(exe,'utf8'),expected);
    assert.equal(await readFile(join(dir,'user-data.txt'),'utf8'),'keep');
    assert.deepEqual((await readdir(dir)).sort(),[name,'user-data.txt'].sort());
  }};
}

test('preserve a custom executable name and remove the backup after restart',async t=>{
  const {files,verify} = await fixture(t);
  const events = [];
  await finishSwap(files,async(path,phase)=>{
    events.push([path,phase,await readFile(path,'utf8'),await readFile(files.backup,'utf8')]);
    return true;
  });
  assert.deepEqual(events,[[files.exe,'installed',next,old]]);
  await verify(next);
});

test('restore and reopen the previous executable if the new process fails to start',async t=>{
  const {files,verify} = await fixture(t);
  const events = [];
  await finishSwap(files,async(path,phase)=>{
    events.push([phase,await readFile(path,'utf8')]);
    return false;
  });
  assert.deepEqual(events,[['installed',next],['rollback',old]]);
  await verify(old);
});

test('recheck the staged binary and never overwrite a changed destination',async t=>{
  for (const kind of ['exe','backup','next']) {
    const {files,verify} = await fixture(t);
    await writeFile(files[kind],'changed');
    const events = [];
    await finishSwap(files,async(path,phase)=>events.push(phase));
    assert.deepEqual(events,kind==='exe'?[]:['rollback']);
    await verify(kind==='exe'?'changed':old);
  }
});
