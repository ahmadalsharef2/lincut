import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { expect, test } from 'vitest';

// src/export-window/node.ts reaches Node through window.require (export window has nodeIntegration).
const req = createRequire(import.meta.url);
(globalThis as { require?: unknown }).require = (id: string) => (id === 'electron' ? { ipcRenderer: {} } : req(id));
const { ExactReader } = await import('../../../src/export-window/procs.ts');

class FakeStream extends EventEmitter {
  paused = false;
  pause() { this.paused = true; return this; }
  resume() { this.paused = false; return this; }
}

test('reads exact frame sizes across irregular chunks, partial at EOF', async () => {
  const s = new FakeStream();
  const r = new ExactReader(s as unknown as NodeJS.ReadableStream, 16);
  const bytes = Uint8Array.from({ length: 25 }, (_, i) => i);
  setTimeout(() => {
    s.emit('data', bytes.subarray(0, 3));
    s.emit('data', bytes.subarray(3, 17));
    setTimeout(() => {
      s.emit('data', bytes.subarray(17, 25));
      s.emit('end');
    }, 5);
  }, 5);
  const f = new Uint8Array(10);
  expect(await r.read(f)).toBe(10);
  expect([...f]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(await r.read(f)).toBe(10);
  expect([...f]).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  expect(await r.read(f)).toBe(5);
  expect([...f.subarray(0, 5)]).toEqual([20, 21, 22, 23, 24]);
  expect(r.eof).toBe(true);
});

test('pauses the stream above the buffer limit and resumes on read', async () => {
  const s = new FakeStream();
  const r = new ExactReader(s as unknown as NodeJS.ReadableStream, 8);
  s.emit('data', new Uint8Array(12));
  expect(s.paused).toBe(true);
  await r.read(new Uint8Array(10));
  expect(s.paused).toBe(false);
});
