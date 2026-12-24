// Windows locks a running EXE. The bundled Node process lives in a separate
// directory and can finish the swap after the native host releases its lock.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, constants } from 'node:fs';
import { copyFile, lstat, rename, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { dirname, isAbsolute, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

async function digest(path) {
  const file = await lstat(path);
  if (!file.isFile() || file.nlink !== 1 || file.size > 128*1024*1024) throw new Error('invalid');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
export async function prepareSwap(exe,expected) {
  if (!isAbsolute(exe) || !/\.exe$/i.test(exe)) throw new Error('invalid');
  const prefix = join(dirname(exe),'.token-atlas-'+randomUUID());
  return {exe,old:await digest(exe),expected,next:prefix+'.tmp',backup:prefix+'.bak'};
}

export async function backupOriginal(files) {
  const {exe,old,next,backup,expected} = files;
  if (await digest(next) !== expected) throw new Error('invalid');
  await copyFile(exe,backup,constants.COPYFILE_EXCL);
  files.hasBackup = true;
  if (await digest(backup) !== old) throw new Error('busy');
}

const remove = path => unlink(path).catch(()=>{});
export async function removeStaged(files) {
  await remove(files.next);
  if (files.hasBackup) await remove(files.backup);
}

async function replace(source,target,from,to) {
  if (await digest(source) !== to || await digest(target) !== from) throw new Error('invalid');
  // Same-directory rename replaces the EXE atomically. Never delete it first.
  for (let attempt=0;;++attempt) {
    try { await rename(source,target); return; }
    catch (e) {
      if (attempt >= 60 || !['EBUSY','EPERM','EACCES'].includes(e.code)) throw e;
      await sleep(125);
    }
  }
}

async function launch(exe,result) {
  const env = {...process.env,TOKEN_ATLAS_UPDATE_RESULT:result};
  delete env.TOKEN_ATLAS_EXECUTABLE;
  const child = spawn(exe,[],{env,cwd:dirname(exe),detached:true,stdio:'ignore'});
  let failed = false;
  child.once('error',()=>{ failed = true; });
  child.unref();
  // A normal close is a user choice. Only roll back on an actual launch
  // failure, never replace a process that's still running or slow to start.
  const port = process.env.TOKEN_ATLAS_PORT || '43721';
  for (let attempt=0;attempt<80;attempt++) {
    await sleep(200);
    if (failed || child.signalCode) return false;
    if (child.exitCode !== null) return child.exitCode === 0;
    try {
      const res = await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(400),redirect:'error'});
      if (res.ok && await res.text() === 'token-atlas') return true;
    } catch {}
  }
  return true;
}

export async function finishSwap(files,restart=launch) {
  const {exe,old,expected,next,backup} = files;
  try {
    if (!files.hasBackup || await digest(backup) !== old) throw new Error('invalid');
    await replace(next,exe,old,expected);
  } catch {
    await removeStaged(files);
    if (await digest(exe) === old) await restart(exe,'rollback');
    return;
  }
  let started = false;
  try {
    if (await digest(exe) === expected) started = await restart(exe,'installed');
  } catch {}
  if (started) {
    await remove(backup);
    return;
  }
  // On an unexpected file change leave both copies intact for recovery.
  await replace(backup,exe,expected,old);
  await restart(exe,'rollback');
}
