// Waveform peaks: mono s16le @ 8 kHz → Int8 min/max pairs at 100 peaks/s (SPEC §10.4, RESEARCH §7.5).
import fs from 'node:fs';
import path from 'node:path';
import { PEAKS_PER_SEC, PEAKS_SAMPLE_RATE, peaksArgs } from '../../../shared/ffmpeg-args/media.ts';
import { runOk } from './ffmpeg.ts';
import { writeFileAtomic } from '../paths.ts';

/** Streaming reducer; feed s16le chunks, then `finish()`. Pure, exported for tests. */
export function createPeakReducer(samplesPerBucket = PEAKS_SAMPLE_RATE / PEAKS_PER_SEC) {
  const out: number[] = [];
  let mn = 0, mx = 0, n = 0;
  let carry: Buffer | null = null;
  return {
    push(chunk: Buffer) {
      let b = chunk;
      if (carry) { b = Buffer.concat([carry, b]); carry = null; }
      if (b.length & 1) { carry = b.subarray(b.length - 1); b = b.subarray(0, b.length - 1); }
      for (let i = 0; i < b.length; i += 2) {
        const s = b.readInt16LE(i);
        if (s < mn) mn = s;
        if (s > mx) mx = s;
        if (++n === samplesPerBucket) { out.push(mn >> 8, mx >> 8); mn = mx = n = 0; }
      }
    },
    finish(): Int8Array {
      if (n > 0) out.push(mn >> 8, mx >> 8);
      return Int8Array.from(out);
    },
  };
}

export interface PeaksMeta { version: number; peaksPerSec: number; length: number }

export async function generatePeaks(ffmpeg: string, input: string, audioStream: number, dir: string, signal: AbortSignal): Promise<PeaksMeta> {
  const red = createPeakReducer();
  await runOk(ffmpeg, peaksArgs(input, audioStream), { signal, nice: true, onStdout: (b) => red.push(b) });
  const data = red.finish();
  await writeFileAtomic(path.join(dir, 'peaks.bin'), new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  const meta: PeaksMeta = { version: 1, peaksPerSec: PEAKS_PER_SEC, length: data.length / 2 };
  await writeFileAtomic(path.join(dir, 'peaks.json'), JSON.stringify(meta));
  return meta;
}

export async function readPeaks(dir: string): Promise<Uint8Array | null> {
  try {
    const b = await fs.promises.readFile(path.join(dir, 'peaks.bin'));
    return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  } catch {
    return null;
  }
}
