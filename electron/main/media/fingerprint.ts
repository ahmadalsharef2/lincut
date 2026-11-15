// sha1 of (8-byte LE size + first 1 MiB + last 1 MiB) — cache key and relink identity (SPEC §10.1).
import crypto from 'node:crypto';
import fs from 'node:fs';

const CHUNK = 1024 * 1024;

export async function fingerprintFile(file: string): Promise<{ fingerprint: string; size: number; mtimeMs: number }> {
  const fh = await fs.promises.open(file, 'r');
  try {
    const st = await fh.stat();
    const size = st.size;
    const h = crypto.createHash('sha1');
    const sz = Buffer.alloc(8);
    sz.writeBigUInt64LE(BigInt(size));
    h.update(sz);
    const headLen = Math.min(CHUNK, size);
    const head = Buffer.alloc(headLen);
    if (headLen > 0) await fh.read(head, 0, headLen, 0);
    h.update(head);
    if (size > CHUNK) {
      const tailLen = Math.min(CHUNK, size - CHUNK);
      const tail = Buffer.alloc(tailLen);
      await fh.read(tail, 0, tailLen, size - tailLen);
      h.update(tail);
    }
    return { fingerprint: h.digest('hex'), size, mtimeMs: st.mtimeMs };
  } finally {
    await fh.close();
  }
}
