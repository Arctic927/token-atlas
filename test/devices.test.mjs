import { test } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { X509Certificate } from 'node:crypto';
import { createDevices, parseInvitation, privateAddress } from '../lib/devices.mjs';
import { makeDigest, summarize } from '../lib/merge.mjs';

const date = '2026-12-17', loopback = '127.0.0.1';
const addresses = () => [{ ip: loopback }];
const memo = new Map();

function profile(id, scope, tokens) {
  const p = { id, scope, account: { key: 'account-' + scope, label: 'user-' + scope }, revision: 0 };
  update(p, tokens);
  return p;
}
function update(p, tokens) {
  const records = [{
    id: 'segment-' + p.id, scope: p.scope, project: 'Atlas', days: { [date]: { '测试与验证': tokens } }
  }];
  const days = summarize(records, p.scope, {});
  p.local = { days, digest: makeDigest(records, p.scope, days) };
}
function instance(...profiles) {
  return start(profiles, new Map(memo));
}
function start(profiles, store) {
  const read = (key, fallback = null) => store.has(key) ? structuredClone(store.get(key)) : fallback;
  const write = (key, value) => store.set(key, structuredClone(value));
  const lookup = id => profiles.find(p => p.id === id);
  const refreshed = [];
  const app = createDevices({
    lookup, addresses, port: 0, read, write,
    refresh: p => refreshed.push(p.id),
    view: (p, remote) => ({ ...app.projects(p, remote), remote }),
    html: state => JSON.stringify(state)
  });
  return { app, read, refreshed, reboot: () => start(profiles, structuredClone(store)) };
}
async function host(t, ...profiles) {
  const machine = instance(...profiles);
  t.after(() => machine.app.disable());
  await machine.app.enable(loopback);
  const key = 'https-' + loopback;
  const credentials = machine.read(key);
  memo.set(key, credentials);
  const ca = new X509Certificate(Buffer.from(credentials.cert, 'base64')).toString();
  return { ...machine, ca };
}

// Keep all requests inside this process's own loopback listener. Verify TLS
// with its generated certificate, just as the other computer does.
function browser(machine, link) {
  const url = new URL(link);
  assert.equal(url.hostname, loopback);
  const jar = new Map();
  const cookie = () => [...jar].map(([key, value]) => key + '=' + value).join('; ');
  function visit(path, data, extra = {}) {
    return new Promise((resolve, reject) => {
      const req = https.request(url.origin + path, {
        agent: false, ca: machine.ca, method: data ? 'POST' : 'GET',
        headers: { 'X-Atlas': '1', 'Content-Type': 'application/json', Cookie: cookie(), ...extra },
        signal: AbortSignal.timeout(5000)
      }, response => {
        const cookies = response.headers['set-cookie'] || [];
        for (const text of cookies) {
          const [key, value] = text.split(';')[0].split('=');
          jar.set(key, value);
        }
        let text = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { text += chunk; });
        response.on('error', reject);
        response.on('end', () => resolve({ code: response.statusCode, cookies, text, json: () => JSON.parse(text) }));
      });
      req.on('error', reject);
      req.end(data && JSON.stringify(data));
    });
  }
  const pair = link => visit('/pair', { role: 'phone', code: new URL(link).hash.split('.')[1] });
  return { visit, pair, cookie };
}

test('only literal private addresses are accepted for sharing', async () => {
  for (const ip of ['10.0.0.1', '192.168.0.2', '172.16.0.1', '172.31.0.1', '100.64.0.4', '100.127.0.3']) {
    assert.equal(privateAddress(ip), true);
  }
  for (const ip of [loopback, '0.0.0.0', '172.15.0.1', '172.32.0.1', '100.63.0.4', '100.128.0.3',
    '169.254.169.254', '8.8.8.8', '10.0.0.300', '10.0.0.1.example.com', 'localhost', '::1']) {
    assert.equal(privateAddress(ip), false);
  }
  await assert.rejects(instance().app.enable('8.8.8.8'), /address/);
});

test('phone invitations are one-use, cancellable and expire; views are read-only', async t => {
  const p = profile('default', 'A', 8);
  const machine = await host(t, p);
  const { app } = machine;
  const ticket = await app.invitation(p, 'phone');
  const phone = browser(machine, ticket.link);
  assert.match(ticket.qr, /^data:image\//);
  assert.equal(app.info(p).pending, true);
  assert.equal((await phone.visit('/api')).code, 401);
  assert.equal((await phone.visit('/join')).code, 200);
  assert.equal((await phone.visit('/')).code, 401);
  app.cancel();
  assert.equal((await phone.pair(ticket.link)).code, 403);
  const expired = await app.invitation(p, 'phone');
  const clock = t.mock.method(Date, 'now', () => expired.expires + 1);
  assert.equal((await phone.pair(expired.link)).code, 403);
  clock.mock.restore();

  const fresh = await app.invitation(p, 'phone');
  const resp = await phone.pair(fresh.link);
  assert.equal(resp.code, 200);
  assert.equal(app.info(p).pending, false);
  assert.ok(resp.cookies.length >= 2);
  for (const text of resp.cookies) {
    assert.match(text, /^__Host-atlas-\w+=.+; Max-Age=\d+; Path=\/; Secure; HttpOnly; SameSite=Lax/);
  }
  assert.equal((await phone.pair(fresh.link)).code, 403);
  const initial = (await phone.visit('/')).json();
  assert.equal(initial.remote, true);
  assert.equal(initial.canSwitch, false);
  assert.equal(initial.local[date][0].tokens, 8);
  assert.doesNotMatch(JSON.stringify(initial), /segment-|parts|scope|account-A|user-A/);
  update(p, 83);
  assert.equal((await phone.visit('/api')).json().local[date][0].tokens, 83);
  assert.deepEqual(machine.refreshed, ['default', 'default']);
  for (const [path, data] of [['/api', {}], ['/snapshot'], ['/profiles'], ['/login', {}], ['/devices', {}]]) {
    assert.equal((await phone.visit(path, data)).code, 403);
  }
  for (const extra of [{ Origin: 'https://example.com' }, { Host: loopback + ':1' },
    { 'Sec-Fetch-Site': 'cross-site' }, { 'X-Atlas': '' }]) {
    assert.equal((await phone.visit('/api', undefined, extra)).code, 403);
  }
  const [client] = app.info(p).devices;
  app.revoke(p, client.id);
  assert.equal((await phone.visit('/api')).code, 401);
});

test('only explicitly paired accounts are switchable; rebinding never transfers access', async t => {
  const a = profile('default', 'A', 10), b = profile('second', 'B', 20);
  const machine = await host(t, a, b);
  const { app } = machine;
  const first = await app.invitation(a, 'phone');
  const phone = browser(machine, first.link);
  await phone.pair(first.link);
  const oldCookie = phone.cookie();
  await phone.pair((await app.invitation(a, 'phone')).link);
  assert.equal(app.info(a).devices.length, 1);
  assert.equal((await phone.visit('/api', undefined, { Cookie: oldCookie })).code, 401);
  const accounts = async () => (await phone.visit('/accounts')).json();
  const selected = await accounts();
  assert.equal(selected.profiles.length, 1);
  assert.equal((await phone.visit('/switch', { id: b.id })).code, 403);
  await phone.pair((await app.invitation(b, 'phone')).link);
  assert.equal((await accounts()).profiles.length, 2);
  assert.equal((await phone.visit('/api')).json().local[date][0].tokens, 20);
  assert.equal((await phone.visit('/switch', { id: selected.id })).code, 200);
  assert.equal((await phone.visit('/api')).json().local[date][0].tokens, 10);
  a.scope = 'unrelated';
  assert.equal((await accounts()).profiles.length, 1);
  assert.equal((await phone.visit('/switch', { id: selected.id })).code, 403);
  app.forget(b.id);
  assert.equal((await phone.visit('/api')).code, 401);
});

test('a previously paired phone can reopen days later after a restart and receives new totals', async t => {
  const p = profile('default', 'A', 23);
  const initial = await host(t, p);
  const { link } = await initial.app.invitation(p, 'phone');
  const phone = browser(initial, link);
  const pair = await phone.pair(link);
  const headers = { Cookie: phone.cookie() };
  const maxAge = Number(pair.cookies[0].match(/Max-Age=(\d+)/)[1]);
  const then = Date.now();
  const relaunched = initial.reboot();
  initial.app.disable();
  t.after(() => relaunched.app.disable());
  const clock = t.mock.method(Date, 'now', () => then + 3 * 86400000);
  await relaunched.app.resume();
  assert.equal(relaunched.app.info(p).enabled, true);
  update(p, 125);
  const newLink = await relaunched.app.invitation(p, 'phone');
  const reopened = browser(initial, newLink.link);
  const fresh = await reopened.visit('/api', undefined, headers);
  assert.equal(fresh.code, 200);
  assert.equal(fresh.json().local[date][0].tokens, 125);
  assert.deepEqual(relaunched.refreshed, ['default']);
  clock.mock.mockImplementation(() => then + (maxAge + 1) * 1000);
  assert.equal((await reopened.visit('/api', undefined, headers)).code, 401);
  clock.mock.restore();
});

test('computer invitations verify the certificate and workspace, then exchange only digests', async t => {
  const first = profile('main', 'A', 100), other = profile('other', 'B', 300);
  const machine = await host(t, first, other);
  const { app } = machine;
  const second = profile('work', 'A', 20), third = profile('home', 'A', 7);
  const client = instance(second).app, another = instance(third).app;
  const { link } = await app.invitation(first, 'pc');
  assert.throws(() => parseInvitation(link), /invite/);
  assert.throws(() => parseInvitation(link.replace(loopback, '10.0.0.2')), /identity/);
  for (const bad of [link.replace('https:', 'http:'), link.replace(loopback, '8.8.8.8'),
    link.replace('/join', '/bad'), link.replace('/join', '/join?bad=1'), link + '.other']) {
    assert.throws(() => parseInvitation(bad, ip => ip === loopback), /invite/);
  }
  await assert.rejects(app.join(first, link), /self/);
  await assert.rejects(instance(other).app.join(other, link), /account/);
  assert.equal(app.info(first).devices.length, 0);
  await client.join(second, link);
  await assert.rejects(another.join(third, link), /revoked/);
  assert.equal(client.info(second).connected, true);
  assert.ok(client.info(second).last);
  assert.equal(client.stayOpen(), true);
  assert.deepEqual(client.background(), [second.id]);
  assert.equal(app.projects(first, false).local[date][0].tokens, 120);
  assert.equal(client.projects(second, false).local[date][0].tokens, 120);
  assert.equal(app.projects(other, true).local[date][0].tokens, 300);
  const initial = first.revision;
  await client.exchange(second, true);
  assert.equal(first.revision, initial);

  await another.join(third, (await app.invitation(first, 'pc')).link);
  update(second, 24);
  await client.exchange(second, true);
  await another.exchange(third, true);
  for (const [app, p] of [[machine.app, first], [client, second], [another, third]]) {
    const state = app.projects(p, true);
    assert.equal(state.devices, 3);
    assert.equal(state.local[date][0].tokens, 131);
    assert.doesNotMatch(JSON.stringify(state.local), /parts|segment-|reports/);
  }
  second.local.digest.days[date][0].notes = ['must not be uploaded'];
  await client.exchange(second, true);
  assert.equal(client.info(second).error, 'offline');
  assert.equal(app.projects(first, true).local[date][0].tokens, 131);
  assert.doesNotMatch(JSON.stringify(machine.read('sharing')), /must not be uploaded/);
  update(second, 27);
  const [peer] = app.info(first).devices;
  app.revoke(first, peer.id);
  await client.exchange(second, true);
  assert.equal(client.info(second).error, 'revoked');
  assert.equal(client.projects(second, false).local[date][0].tokens, 27);
  assert.equal(app.projects(first, true).local[date][0].tokens, 107);
  client.revoke(second, 'host');
  assert.equal(client.stayOpen(), false);
  assert.equal(client.projects(second, false).local[date][0].tokens, 27);
});
