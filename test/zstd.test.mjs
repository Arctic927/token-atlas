import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { zstdCompressSync, constants } from 'node:zlib';

const source = ['fzstd.js','zstd.js'].map(name =>
  readFileSync(new URL('../web/'+name,import.meta.url),'utf8')).join('\n');
const decoder = new Function('DecompressionStream',source+'\nreturn decodeZstd;');
const fallback = decoder(undefined);
const input = data => new File([data],'rollout.jsonl.zst');

async function verify(file, expected, decode = fallback) {
  let pos = 0, bytes = 0;
  for await (const chunk of decode(file,n => bytes += n)) {
    assert.ok(chunk instanceof Uint8Array && chunk.length <= 128*1024);
    assert.ok(expected.subarray(pos,pos+chunk.length).equals(chunk));
    pos += chunk.length;
  }
  assert.equal(pos, expected.length);
  assert.equal(bytes, file.size);
}

test('streaming Zstandard reads concatenated frames and handles compressed input boundaries',async () => {
  assert.doesNotMatch(source,/<\/script|\beval\(|\bfetch\(|importScripts\(/i);
  const frames = [Buffer.alloc(0),Buffer.from('第一段\n'),randomBytes(720*1024),
    Buffer.from('{"type":"event_msg","payload":{"type":"token_count"}}\n'.repeat(80000))];
  const data = Buffer.concat(frames.map(raw=>zstdCompressSync(raw)));
  const file = input(data);
  let reads = 0;
  await verify({size:file.size,slice(start,end) {
    assert.ok(end - start <= 512*1024);
    reads++;
    return file.slice(start,end);
  }},Buffer.concat(frames));
  assert.ok(reads > 1);
});

test('Zstandard tracks sliding history even when the frame omits its length',async () => {
  const raw = Buffer.concat(Array(55).fill(randomBytes(95001)));
  const data = zstdCompressSync(raw,{params:{
    [constants.ZSTD_c_contentSizeFlag]:0,
    [constants.ZSTD_c_checksumFlag]:1,
    [constants.ZSTD_c_windowLog]:19
  }});
  await verify(input(data),raw);
  await assert.rejects(verify(input(data.subarray(0,-1)),raw),{name:'DataError'});
});

test('decoder rejects invalid and oversized frames and preserves file access errors',async () => {
  const raw = Buffer.alloc(8000,1);
  const data = zstdCompressSync(raw);
  for (const broken of [[],[0,1,2],data.subarray(0,-1),
    [40,181,47,253,0,255],[40,181,47,253,160,0,0,0,15]]) {
    await assert.rejects(verify(input(Buffer.from(broken)),raw),{name:'DataError'});
  }
  const denied = {size:64,slice() { throw new DOMException('Denied','NotAllowedError'); }};
  await assert.rejects(verify(denied,raw),{name:'NotAllowedError'});
});

test('browser native Zstandard stream takes precedence and tracks compressed bytes',async () => {
  let used;
  const decode = decoder(class extends TransformStream {
    constructor(format) { super(); used = format; }
  });
  const original = Buffer.alloc(256*1024,77);
  await verify(input(original),original,decode);
  assert.equal(used,'zstd');
});
