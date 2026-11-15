// Pitch-preserving stretched audio per (asset, rate) via an atempo chain (SPEC §10.4).
import fs from 'node:fs';
import path from 'node:path';
import type { MediaAsset } from '../../../shared/model/types.ts';
import { ticksToSec } from '../../../shared/time.ts';
import { rateKey, stretchArgs } from '../../../shared/ffmpeg-args/media.ts';
import { runWithProgress, ToolError } from './ffmpeg.ts';

export const stretchedFileName = (rate: number) => `stretched_${rateKey(rate)}.m4a`;

export async function generateStretched(ffmpeg: string, asset: MediaAsset, rate: number, dir: string,
  signal: AbortSignal, progress: (p: number) => void): Promise<string> {
  if (!asset.audio) throw new ToolError('EINVALID', 'asset has no audio');
  const out = path.join(dir, stretchedFileName(rate));
  const tmp = path.join(dir, `.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}-${path.basename(out)}`);
  try {
    const outDur = Math.max(0.001, ticksToSec(asset.duration) / rate);
    await runWithProgress(ffmpeg, stretchArgs(asset.path, tmp, asset.audio.streamIndex, rate), outDur, progress, { signal, nice: true });
    await fs.promises.rename(tmp, out);
    return out;
  } finally {
    fs.promises.rm(tmp, { force: true }).catch(() => {});
  }
}

const STRETCH_BUDGET = 2 * 1024 ** 3;

/** LRU-evict stretched_*.m4a across the media cache down to 2 GB (by last access, then mtime). */
export async function evictStretched(mediaCacheRoot: string, keep: string | null, budget = STRETCH_BUDGET): Promise<void> {
  const files: { p: string; size: number; t: number }[] = [];
  let dirs: string[] = [];
  try { dirs = await fs.promises.readdir(mediaCacheRoot); } catch { return; }
  for (const d of dirs) {
    let names: string[] = [];
    try { names = await fs.promises.readdir(path.join(mediaCacheRoot, d)); } catch { continue; }
    for (const n of names) {
      if (!/^stretched_[\d.]+\.m4a$/.test(n)) continue;
      const p = path.join(mediaCacheRoot, d, n);
      try { const st = await fs.promises.stat(p); files.push({ p, size: st.size, t: Math.max(st.atimeMs, st.mtimeMs) }); } catch { /* raced */ }
    }
  }
  let total = files.reduce((s, f) => s + f.size, 0);
  for (const f of files.sort((a, b) => a.t - b.t)) {
    if (total <= budget) break;
    if (f.p === keep) continue;
    await fs.promises.rm(f.p, { force: true }).catch(() => {});
    total -= f.size;
  }
}
