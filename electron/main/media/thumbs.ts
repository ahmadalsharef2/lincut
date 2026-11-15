// Filmstrip sprite sheets (SPEC §10.4, RESEARCH §7.4). Sheets are 10×10 tiles of height 56.
import fs from 'node:fs';
import path from 'node:path';
import type { MediaAsset } from '../../../shared/model/types.ts';
import type { ThumbSheet } from '../../../shared/ipc.ts';
import { ticksToSec } from '../../../shared/time.ts';
import {
  imageThumbArgs, scaledEvenWidth, thumbsExactArgs, thumbsKeyframeArgs,
  THUMB_COLS, THUMB_ROWS, THUMB_TILE_H,
} from '../../../shared/ffmpeg-args/media.ts';
import { runOk } from './ffmpeg.ts';

/** Sheet metadata as stored in thumbs.json (urls are built per request from `files`). */
export interface StoredSheet extends Omit<ThumbSheet, 'urls'> { files: string[] }

function tileWidth(asset: MediaAsset): number {
  const v = asset.video;
  if (!v) return scaledEvenWidth(16, 9);
  // ffmpeg autorotates before the filter graph, so use upright coded dims (SAR is not applied by scale).
  const swap = v.rotation === 90 || v.rotation === 270;
  return scaledEvenWidth(swap ? v.codedHeight : v.codedWidth, swap ? v.codedWidth : v.codedHeight);
}

async function collect(dir: string, tmpDir: string, prefix: string): Promise<string[]> {
  const names = (await fs.promises.readdir(tmpDir)).filter((n) => n.startsWith(prefix) && n.endsWith('.jpg')).sort();
  for (const n of names) await fs.promises.rename(path.join(tmpDir, n), path.join(dir, n));
  return names;
}

async function withTmp<T>(dir: string, fn: (tmp: string) => Promise<T>): Promise<T> {
  const tmp = await fs.promises.mkdtemp(path.join(dir, '.thumbs-'));
  try { return await fn(tmp); } finally { fs.promises.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
}

export async function keyframeThumbs(ffmpeg: string, input: string, dir: string, asset: MediaAsset, signal: AbortSignal): Promise<StoredSheet> {
  return withTmp(dir, async (tmp) => {
    await runOk(ffmpeg, thumbsKeyframeArgs(input, path.join(tmp, 'thumbs_k_%03d.jpg')), { signal, nice: true });
    const files = await collect(dir, tmp, 'thumbs_k_');
    if (!files.length) throw new Error('keyframe pass produced no sheets');
    const count = Math.min(files.length * THUMB_COLS * THUMB_ROWS, Math.max(1, Math.ceil(ticksToSec(asset.duration))));
    return { every: 1, tileW: tileWidth(asset), tileH: THUMB_TILE_H, cols: THUMB_COLS, rows: THUMB_ROWS, count, approx: true, files };
  });
}

export async function exactThumbs(ffmpeg: string, input: string, dir: string, asset: MediaAsset, every: number,
  hwDecode: boolean, signal: AbortSignal): Promise<StoredSheet> {
  return withTmp(dir, async (tmp) => {
    const prefix = `thumbs_${every}_`;
    await runOk(ffmpeg, thumbsExactArgs(input, path.join(tmp, `${prefix}%03d.jpg`), every, hwDecode), { signal, nice: true });
    const files = await collect(dir, tmp, prefix);
    if (!files.length) throw new Error(`thumbnail tier ${every}s produced no sheets`);
    const count = Math.min(files.length * THUMB_COLS * THUMB_ROWS, Math.max(1, Math.round(ticksToSec(asset.duration) / every)));
    return { every, tileW: tileWidth(asset), tileH: THUMB_TILE_H, cols: THUMB_COLS, rows: THUMB_ROWS, count, approx: false, files };
  });
}

export async function imageThumb(ffmpeg: string, input: string, dir: string, asset: MediaAsset, signal: AbortSignal): Promise<StoredSheet> {
  return withTmp(dir, async (tmp) => {
    await runOk(ffmpeg, imageThumbArgs(input, path.join(tmp, 'thumbs_img_001.jpg')), { signal });
    const files = await collect(dir, tmp, 'thumbs_img_');
    return { every: 1, tileW: tileWidth(asset), tileH: THUMB_TILE_H, cols: 1, rows: 1, count: 1, approx: false, files };
  });
}

/** Exact tiers to generate for a clip of `durSec`. */
export function thumbTiers(durSec: number): number[] {
  const tiers = [1];
  if (durSec > 60) tiers.push(5);
  if (durSec > 300) tiers.push(20);
  return tiers;
}
