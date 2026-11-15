// Preview-mode decision and edit-friendly transcode (SPEC §10.1 step 5, §10.3).
import fs from 'node:fs';
import path from 'node:path';
import type { MediaAsset } from '../../../shared/model/types.ts';
import { ticksToSec } from '../../../shared/time.ts';
import { audioPreviewArgs, previewTranscodeArgs, type PreviewEncoder } from '../../../shared/ffmpeg-args/media.ts';
import { runWithProgress, ToolError } from './ffmpeg.ts';

export interface PreviewDecision { source: 'original' | 'transcode'; reason: string | null }

const SAFE_VIDEO = new Set(['h264', 'vp9', 'av1']);
const SAFE_PIX = new Set(['yuv420p', 'yuvj420p', 'nv12']);
const SAFE_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']);

/** Pure. `gopSec` = max keyframe gap in the first 10 s (null = unknown, treated as fine). */
export function decidePreview(asset: Pick<MediaAsset, 'kind' | 'video' | 'audio' | 'container' | 'duration'>, gopSec: number | null): PreviewDecision {
  if (asset.kind === 'image') return { source: 'original', reason: null };
  const a = asset.audio;
  if (asset.kind === 'audio') {
    if (!a || SAFE_AUDIO.has(a.codec)) return { source: 'original', reason: null };
    return { source: 'transcode', reason: `audio:${a.codec}` };
  }
  const v = asset.video;
  if (!v) return { source: 'original', reason: null };
  const durSec = ticksToSec(asset.duration);
  if (!SAFE_VIDEO.has(v.codec)) return { source: 'transcode', reason: v.codec || 'codec' };
  if (v.bitDepth > 8) return { source: 'transcode', reason: `${v.bitDepth}-bit` };
  if (!SAFE_PIX.has(v.pixFmt)) return { source: 'transcode', reason: v.pixFmt || 'pix_fmt' };
  if (v.hdr) return { source: 'transcode', reason: 'hdr' };
  if (v.codedWidth * v.codedHeight > 1920 * 1080) return { source: 'transcode', reason: '>1080p' };
  if (v.isVFR) return { source: 'transcode', reason: 'vfr' };
  if (v.interlaced) return { source: 'transcode', reason: 'interlaced' };
  if (v.rotation !== 0) return { source: 'transcode', reason: 'rotation' };
  if (!/mp4|mov|m4v|matroska|webm/.test(asset.container)) return { source: 'transcode', reason: `container:${asset.container.split(',')[0]}` };
  if (a && !SAFE_AUDIO.has(a.codec)) return { source: 'transcode', reason: `audio:${a.codec}` };
  // Long GOPs make scrubbing slow; short files are cheap to seek anyway, so only flag longer ones.
  if (gopSec !== null && durSec > 10 && gopSec > 2.05) return { source: 'transcode', reason: 'long-gop' };
  return { source: 'original', reason: null };
}

export const previewFileName = (asset: Pick<MediaAsset, 'kind'>) => (asset.kind === 'audio' ? 'preview.m4a' : 'preview.mp4');

let nvencBroken = false;

export interface TranscodeOptions {
  ffmpeg: string;
  asset: MediaAsset;
  outFile: string;
  hwDecode: boolean;
  nvencAvailable: boolean;
  signal: AbortSignal;
  progress: (p: number) => void;
}

/** Writes `outFile` atomically. NVENC first, libx264 fallback. Returns the encoder used. */
export async function transcodePreview(o: TranscodeOptions): Promise<PreviewEncoder | 'aac'> {
  const tmp = path.join(path.dirname(o.outFile), `.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}-${path.basename(o.outFile)}`);
  const durSec = Math.max(0.001, ticksToSec(o.asset.duration));
  const a = o.asset;
  try {
    if (a.kind === 'audio') {
      if (!a.audio) throw new ToolError('EINVALID', 'no audio stream');
      await runWithProgress(o.ffmpeg, audioPreviewArgs(a.path, tmp, a.audio.streamIndex), durSec, o.progress, { signal: o.signal, nice: true });
      await fs.promises.rename(tmp, o.outFile);
      return 'aac';
    }
    const v = a.video;
    const base = {
      input: a.path, output: tmp,
      audioStream: a.audio ? a.audio.streamIndex : null,
      hasVideo: !!v,
      conformFps: v && v.isVFR && v.fps.num ? `${v.fps.num}/${v.fps.den}` : null,
      interlaced: !!v?.interlaced,
      hdr: !!v?.hdr,
    };
    const chain: PreviewEncoder[] = o.nvencAvailable && !nvencBroken ? ['h264_nvenc', 'libx264'] : ['libx264'];
    let lastErr: unknown = null;
    for (const encoder of chain) {
      try {
        await runWithProgress(o.ffmpeg, previewTranscodeArgs({ ...base, encoder, hwDecode: o.hwDecode && encoder === 'h264_nvenc' }),
          durSec, o.progress, { signal: o.signal, nice: encoder === 'libx264' });
        await fs.promises.rename(tmp, o.outFile);
        return encoder;
      } catch (e) {
        if ((e as { code?: string }).code === 'ECANCELLED') throw e;
        lastErr = e;
        if (encoder === 'h264_nvenc') nvencBroken = true;
      }
    }
    throw lastErr ?? new ToolError('EFFMPEG', 'transcode failed');
  } finally {
    fs.promises.rm(tmp, { force: true }).catch(() => {});
  }
}
