import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { hash } from '../lib/storage.mjs';

test('desktop service follows the tray pipe and never opens an occupied port', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'atlas-desktop-'));
  const children = [];
  let requests = 0;
  const blocker = createServer((req,res) => { requests++; res.end('busy'); });
  t.after(async () => {
    if (blocker.listening) blocker.close();
    for (const child of children) {
      if (child.exitCode !== null || child.signalCode !== null) continue;
      const closed = once(child,'close');
      child.kill();
      await closed;
    }
    await rm(dir, { recursive:true, force:true, maxRetries:10 });
  });

  // Keep all state, including the application's .local directory, in this fixture.
  for (const name of ['server.mjs','lib','web']) {
    await cp(new URL('../' + name,import.meta.url),join(dir,name),{recursive:true});
  }
  const home = join(dir,'codex');
  const mock = join(dir,'mock.mjs');
  await mkdir(home);
  await writeFile(mock, [
    "import { createInterface } from 'node:readline';",
    'for await (const line of createInterface({input:process.stdin})) {',
    '  const {id,method} = JSON.parse(line);',
    "  const result = method === 'account/read' ? {account:null} : {};",
    '  if (id) console.log(JSON.stringify({id,result}));',
    '}'
  ].join('\n'));

  blocker.listen(0,'127.0.0.1');
  await once(blocker,'listening');
  const port = blocker.address().port;
  const url = 'http://127.0.0.1:' + port;
  const signal = AbortSignal.timeout(10000);
  function run(...args) {
    const child = spawn(process.execPath,['server.mjs','--classic','--desktop',...args],{
      cwd:dir, windowsHide:true,
      env:{ HOME:dir, USERPROFILE:dir, CODEX_HOME:home, TOKEN_ATLAS_CODEX:mock,
        TOKEN_ATLAS_PORT:String(port), SystemRoot:process.env.SystemRoot }
    });
    children.push(child);
    return child;
  }

  // With the pipe still open a bind failure must terminate, without probing
  // the other service or handing it off to an external browser.
  const busy = run('--open');
  assert.deepEqual(await once(busy,'close',{signal}),[1,null]);
  assert.equal(requests,0);
  await new Promise(resolve => blocker.close(resolve));

  const app = run();
  const output = createInterface({input:app.stdout,signal})[Symbol.asyncIterator]();
  assert.equal((await output.next()).value, 'atlas:ready');
  assert.equal((await output.next()).value, 'atlas:background=0');
  assert.equal(await (await fetch(url + '/health',{signal})).text(),'token-atlas');
  let state;
  do {
    await delay(25);
    state = await (await fetch(url + '/api',{headers:{'X-Atlas':'1'}, signal})).json();
  } while (state.syncing);
  assert.equal(state.status,'signedOut');

  // Toggle a synthetic site's configuration. No signed-in account or transfer
  // destination exists, so neither the host nor the test can upload anything.
  const local = join(dir,'.local',hash(home));
  await writeFile(join(local,'web-sites.json'), JSON.stringify([{id:'fixture',profile:'default'}]));
  for (const enabled of [true,false]) {
    await writeFile(join(local,'sftp-fixture.json'),enabled ? '{}' : 'null');
    const res = await fetch(url + '/manage',{
      signal, method:'POST', headers:{'X-Atlas':'1','Content-Type':'application/json'},
      body:JSON.stringify({action:'site',profileId:'default'})
    });
    assert.deepEqual(await res.json(), {site:null});
    assert.equal((await output.next()).value, 'atlas:background=' + Number(enabled));
  }
  const closed = once(app,'close',{signal});
  app.stdin.end();
  assert.deepEqual(await closed,[0,null]);
});
