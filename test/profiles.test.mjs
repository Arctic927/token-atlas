import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

// Spawn a local, synthetic JSON-RPC server. No user credentials or network involved.
const mockServer = String.raw`
import { createInterface } from 'node:readline';
import { appendFileSync } from 'node:fs';
import { toNamespacedPath } from 'node:path';
const env = process.env;
const send = msg => console.log(JSON.stringify(msg));
const primary = env.CODEX_HOME === env.ATLAS_DEFAULT;
const workspace = primary ? 'personal' : 'team';
const mode = env.ATLAS_MODE;
for await (const raw of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(raw);
  appendFileSync(env.ATLAS_LOG, JSON.stringify([method, primary]) + '\n');
  if (!id) continue;
  const reply = result => send({ id, result });
  if (method === 'initialize') reply({ codexHome: mode === 'wrong-home' ? env.ATLAS_DEFAULT : toNamespacedPath(env.CODEX_HOME) });
  else if (method === 'account/read') reply({
    account: mode === 'signedOut' ? null : { type: 'chatgpt', email: 'same@example.net', planType: 'plus' },
    userId: mode === 'legacy' ? null : 'user',
    workspaceRouting: ['legacy','sessions'].includes(mode) ? null : { chatgptAccountId: workspace }
  });
  else if (method === 'accountSession/list' && mode === 'sessions') reply({
    activeSessionId: 'session',
    sessions: [
      { sessionId: 'inactive', isActive: false, userId: 'user', selectedWorkspaceAccountId: 'other' },
      { sessionId: 'session', isActive: true, userId: 'user', selectedWorkspaceAccountId: workspace }
    ]
  });
  else if (method === 'account/usage/read') reply({
    dailyUsageBuckets: [{ startDate:'2026-12-10', tokens: primary ? 123 : 45 }]
  });
  else if (method === 'account/login/start' && !primary && params.type === 'chatgptDeviceCode') {
    reply({
      type: 'chatgptDeviceCode', userCode: 'TEST-1234', loginId: 'login',
      verificationUrl: mode === 'untrusted' ? 'https://example.net' : 'https://auth.openai.com/codex/device'
    });
    send({ method: 'account/login/completed', params: { loginId: 'different', success: true } });
    if (mode !== 'pending') send({ method: 'account/login/completed',
      params: { loginId: 'login', success: mode !== 'failed', error: 'private RPC detail' } });
  }
  else if (!primary && ['account/login/cancel', 'account/logout'].includes(method)) reply({});
  else send({ id, error: { code: -32601, message: 'Unsupported' } });
}
`;

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-profile-'));
  const env = {
    HOME: dir, USERPROFILE: dir, CODEX_HOME: join(dir, 'codex'),
    ATLAS_DEFAULT: join(dir, 'codex'), TOKEN_ATLAS_CODEX: join(dir, 'fixture.mjs'),
    ATLAS_LOG: join(dir, 'calls.jsonl'), ATLAS_MODE: 'normal'
  };
  const previous = { ...process.env };
  Object.assign(process.env, env);
  t.after(async () => {
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 10 });
  });
  assert.equal(homedir(), dir);
  mkdirSync(env.CODEX_HOME);
  mkdirSync(join(dir,'lib'));
  writeFileSync(env.TOKEN_ATLAS_CODEX, mockServer);
  const api = {};
  for (const name of ['storage', 'account', 'profiles']) {
    const file = join(dir, 'lib', name + '.mjs');
    copyFileSync(new URL('../lib/' + name + '.mjs', import.meta.url), file);
    Object.assign(api, await import(pathToFileURL(file)));
  }
  const calls = () => readFileSync(env.ATLAS_LOG, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  return { ...api, calls };
}

async function result(api) {
  for (let i = 0; i < 150 && api.loginState().status === 'pending'; i++) await delay(20);
  return api.loginState();
}

test('independent authorization, account selection, scoped cache migration and logout', async t => {
  const p = await fixture(t);
  assert.equal(p.selectedProfile(), 'default');
  assert.deepEqual(p.listProfiles().map(row => row.id), ['default']);
  const legacy = p.hash('codex:same@example.net');
  p.save('usage-' + legacy, { key: legacy, days: { '2026-12-09': 42 } });
  p.save('binding-' + legacy, p.hash('personal/user'));
  const primary = await p.syncAccount();
  assert.equal(primary.status, 'online');
  assert.equal(p.load('binding-' + primary.key), p.hash('personal/user'));
  assert.deepEqual(primary.days, { '2026-12-09': 42, '2026-12-10': 123 });
  assert.equal((await p.startLogin()).userCode, 'TEST-1234');
  const { id, status } = await result(p);
  assert.equal(status, 'success');
  assert.equal(p.selectedProfile(), 'default');
  assert.equal(p.listProfiles().length, 2);
  assert.notEqual(p.listProfiles()[1].label, p.listProfiles()[0].label);
  assert.equal(JSON.stringify(p.listProfiles()).includes('same@'), false);
  assert.throws(() => p.selectProfile('../other'));
  assert.throws(() => p.lastAccount('../other'));
  p.selectProfile(id);
  assert.equal(p.selectedProfile(), id);
  const other = await p.syncAccount(id);
  assert.notEqual(other.key, primary.key);
  assert.equal(p.load('binding-' + other.key), p.hash('team/user'));
  assert.deepEqual(other.days, { '2026-12-10': 45 });
  assert.deepEqual(p.lastAccount().days, primary.days);
  await assert.rejects(p.removeProfile(id));
  p.selectProfile('default');
  await assert.rejects(p.removeProfile('default'));
  await p.removeProfile(id);
  assert.throws(() => p.selectProfile(id));
  assert.deepEqual(p.calls().filter(([method]) => method === 'account/logout'), [['account/logout', false]]);
});

test('legacy CLI preserves the existing default binding, never infers an added profile from email', async t => {
  const p = await fixture(t);
  process.env.ATLAS_MODE = 'legacy';
  const legacy = p.hash('codex:same@example.net');
  p.save('binding-' + legacy, 'unrelated');
  assert.equal((await p.syncAccount()).key, legacy);
  await p.startLogin();
  const { id } = await result(p);
  const added = await p.syncAccount(id);
  assert.notEqual(added.key, legacy);
  assert.equal(p.load('binding-' + added.key), null);
  process.env.ATLAS_MODE = 'sessions';
  const modern = await p.syncAccount();
  assert.equal(p.load('binding-' + modern.key), p.hash('personal/user'));
  assert.equal(p.load('binding-' + legacy), 'unrelated');
  process.env.ATLAS_MODE = 'signedOut';
  assert.equal((await p.syncAccount(id)).status, 'signedOut');
  assert.equal(p.lastAccount(id).key, undefined);
  assert.equal(p.lastAccount().key, modern.key);
});

test('rejected, misdirected and cancelled logins never register an account', async t => {
  const p = await fixture(t);
  for (const mode of ['wrong-home', 'failed', 'untrusted']) {
    process.env.ATLAS_MODE = mode;
    await p.startLogin();
    const state = await result(p);
    assert.equal(state.status, 'error');
    assert.doesNotMatch(JSON.stringify(state), /example.net|private RPC detail|TEST-1234/);
  }
  process.env.ATLAS_MODE = 'pending';
  assert.equal((await p.startLogin()).status, 'pending');
  await delay(25);
  assert.equal(p.loginState().status, 'pending');
  await p.cancelLogin();
  assert.equal(p.loginState().status, 'idle');
  assert.deepEqual(p.calls().filter(([method]) => method === 'account/login/cancel'), [['account/login/cancel', false]]);
  assert.equal(p.listProfiles().length, 1);
});
