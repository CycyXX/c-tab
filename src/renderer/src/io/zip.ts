/**
 * Reads one file out of a ZIP archive: stored or deflated entries, nothing else (no ZIP64, no
 * encryption). It is enough for the archives other programs hand us (TuxGuitar's .tg files), and
 * it works without Node, so it runs in the app and in the tests alike.
 */

/** Larger entries are refused, so a small archive cannot expand into all of the memory. */
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

const bad = () => new Error('The ZIP archive is damaged.');

/** The contents of the entry called `name`, or null when the archive has no such file. */
export async function readZipEntry(data: Uint8Array, name: string): Promise<Uint8Array | null> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // The end-of-central-directory record is in the last 22 bytes plus a comment of up to 64 KiB.
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('This is not a ZIP archive.');

  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (p + 46 > data.length || view.getUint32(p, true) !== CENTRAL) throw bad();
    const method = view.getUint16(p + 10, true);
    const packed = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    if (p + 46 + nameLength > data.length) throw bad();
    const entryName = decoder.decode(data.subarray(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + extraLength + commentLength;
    if (entryName !== name) continue;

    if (packed === 0xffffffff || size === 0xffffffff) throw new Error('ZIP64 archives are not supported.');
    if (size > MAX_ENTRY_BYTES) throw new Error(`${name} in the archive is too large.`);
    if (local + 30 > data.length || view.getUint32(local, true) !== LOCAL) throw bad();
    // The sizes come from the central directory: a local header may leave them out.
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (start + packed > data.length) throw bad();
    const packedBytes = data.subarray(start, start + packed);
    if (method === 0) return packedBytes.slice();
    if (method === 8) return inflateRaw(packedBytes, MAX_ENTRY_BYTES);
    throw new Error(`The ZIP archive uses a compression method (${method}) that is not supported.`);
  }
  return null;
}

async function inflateRaw(bytes: Uint8Array, limit: number): Promise<Uint8Array> {
  const source = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    },
  });
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) throw new Error('The ZIP archive expands to more than it may.');
      chunks.push(value);
    }
  } catch (e) {
    await reader.cancel().catch(() => undefined);
    throw e instanceof Error && /expands/.test(e.message) ? e : bad();
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
