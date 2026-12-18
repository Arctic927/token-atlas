import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, webcrypto } from 'node:crypto';
import { buildSite, seal } from '../lib/mirror.mjs';

const key = randomBytes(32).toString('base64url');
const today = '2026-12-17';
const sample = {
  today, label:'DO-NOT-SEND', plan:'DO-NOT-SEND', profileId:'DO-NOT-SEND',
  cloud:{[today]:0, 'DO-NOT-SEND':123}, synced:100, status:'online',
  local:{[today]:[{name:'演示项目', tokens:12, summary:'测试了日历。', preview:'日历测试',
    notes:['DO-NOT-SEND'], parts:['DO-NOT-SEND'], topics:['DO-NOT-SEND']}]}
};

async function open(bytes, key) {
  const aes = await webcrypto.subtle.importKey('raw', Buffer.from(key,'base64url'), 'AES-GCM', false, ['decrypt']);
  const plain = await webcrypto.subtle.decrypt({name:'AES-GCM', iv:bytes.subarray(0,12)}, aes, bytes.subarray(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

test('a mirror publishes only phone-safe fields and preserves zero daily totals', async () => {
  const packet = seal(sample,key);
  assert.ok(!packet.includes('演示项目'));
  const view = await open(packet,key);
  assert.equal(view.revision,view.published);
  assert.equal(view.mirror,true);
  assert.equal(view.remote,true);
  assert.equal(view.snapshot,false);
  assert.equal(view.cloud[today],0);
  assert.deepEqual(view.local[today],[{name:'演示项目',tokens:12,summary:'测试了日历。',preview:'日历测试'}]);
  assert.doesNotMatch(JSON.stringify(view),/DO-NOT-SEND|profileId|label|plan|parts|notes|topics/);
});

test('mirror packets interoperate with Web Crypto and reject invalid keys and tampering', async () => {
  const packet = seal(sample,key);
  assert.notDeepEqual(packet.subarray(0,12),seal(sample,key).subarray(0,12));
  for (const invalid of [null, '', 'x'.repeat(43), key + '=', key.slice(0,-1)]) {
    assert.throws(() => seal(sample, invalid), /invalid key/);
  }
  await assert.rejects(open(packet,randomBytes(32).toString('base64url')));
  for (const offset of [0,12,packet.length-1]) {
    const bad = Buffer.from(packet);
    bad[offset] ^= 1;
    await assert.rejects(open(bad,key));
  }
});

test('static mirror has relative paths, no login manager and a matching script CSP', () => {
  const site = buildSite();
  assert.deepEqual(Object.keys(site).sort(),['app.webmanifest','icon.png','index.html']);
  assert.ok(Buffer.isBuffer(site['icon.png']));
  const manifest = JSON.parse(site['app.webmanifest']);
  assert.equal(manifest.start_url,'./');
  assert.equal(manifest.scope,'./');
  assert.equal(manifest.icons[0].src,'./icon.png');
  const html = site['index.html'];
  assert.doesNotMatch(html,/\/manage|\/\* (?:SHEET|APP|STATE|SCRIPT) \*\/|unsafe-eval|DO-NOT-SEND/);
  assert.ok(!html.includes(key));
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/\r\n?/g,'\n');
  const hash = createHash('sha256').update(script).digest('base64');
  assert.ok(html.includes("script-src 'sha256-" + hash + "'"));
  assert.ok(script.includes("fetch('./usage.bin'"));
  assert.doesNotThrow(() => new Function(script));
});
