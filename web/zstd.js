// The fallback consumes one Zstandard block at a time. fzstd's push API can
// enqueue many expanded blocks before the JSONL reader gets control back.
async function* decodeZstd(file, onRead = () => {}) {
  const invalid = () => new DOMException('压缩会话不完整或格式不受支持。', 'DataError');
  const blockLimit = 128 * 1024;
  if (!file.size) throw invalid();
  let native;
  try { native = new DecompressionStream('zstd'); } catch {}
  if (native) {
    const progress = new TransformStream({transform(data, controller) {
      onRead(data.byteLength);
      controller.enqueue(data);
    }});
    const input = file.stream().pipeThrough(progress).pipeThrough(native).getReader();
    try {
      for (;;) {
        const {done,value} = await input.read();
        if (done) return;
        for (let pos = 0; pos < value.length; pos += blockLimit) {
          yield value.subarray(pos,pos + blockLimit);
        }
      }
    } catch (error) {
      if (error instanceof TypeError) throw invalid();
      throw error;
    } finally {
      await input.cancel().catch(() => {});
      input.releaseLock();
    }
  }

  let offset = 0, pos = 0, bytes = new Uint8Array(0), frame, decoded;
  while (offset < file.size || pos < bytes.length) {
    // Keep enough lookahead for the largest frame header, block and checksum.
    if (offset < file.size && bytes.length - pos < 18 + 3 + blockLimit + 4) {
      const next = await file.slice(offset,offset + 512*1024).arrayBuffer();
      if (!next.byteLength) throw invalid();
      const tail = bytes.subarray(pos);
      bytes = new Uint8Array(tail.length + next.byteLength);
      bytes.set(tail);
      bytes.set(new Uint8Array(next),tail.length);
      offset += next.byteLength;
      pos = 0;
      onRead(next.byteLength);
    }
    if (!frame) {
      const header = bytes.subarray(pos,pos+18);
      const flags = header[4], single = flags & 32;
      // Limit the history allocation to 64 MiB before invoking the library.
      // For single segments the content size itself is the history size.
      if (header.length < 6 || header[0] !== 40 || header[1] !== 181 ||
          header[2] !== 47 || header[3] !== 253 || (flags & 3)) throw invalid();
      if (single) {
        if (flags >> 6 === 3 || (flags >> 6 === 2 && (header.length < 9 ||
            new DataView(header.buffer,header.byteOffset).getUint32(5,true) > 64*1024*1024))) throw invalid();
      } else if (header[5] > 128) throw invalid();
      try { frame = fzstdBlocks.header(header); } catch { throw invalid(); }
      pos += frame.b;
      decoded = frame.e = 0;
    }
    if (pos + 3 > bytes.length) throw invalid();
    const h = bytes[pos] | bytes[pos+1] << 8 | bytes[pos+2] << 16;
    const type = (h >> 1) & 3, size = h >> 3;
    const end = pos + 3 + (type === 1 ? 1 : size);
    if (type === 3 || size > frame.m || end > bytes.length) throw invalid();
    frame.b = 0;
    let block;
    try { block = fzstdBlocks.block(bytes.subarray(pos,end),frame); }
    catch { throw invalid(); }
    if (!block || block.length > frame.m) throw invalid();
    decoded += block.length;
    pos = end;
    if (frame.l) {
      pos += frame.c * 4;
      if (pos > bytes.length || (frame.u && decoded !== frame.u)) throw invalid();
      frame = null;
    } else {
      const overflow = frame.e + block.length - frame.w.length;
      if (overflow > 0) {
        frame.w.copyWithin(0,overflow);
        frame.e -= overflow;
      }
      frame.w.set(block,frame.e);
      frame.e += block.length;
    }
    if (block.length) yield block;
  }
  if (frame) throw invalid();
}
