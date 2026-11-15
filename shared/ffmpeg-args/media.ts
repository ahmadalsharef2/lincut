// shared/ffmpeg-args/media.ts — pure ffmpeg/ffprobe argument builders for the media service (W2).
// SPEC §10.3/§10.4, RESEARCH §7.2–§7.5. No Node or Electron imports: unit-testable anywhere.

/** Bumped whenever a builder changes its output, so cached derived files are regenerated. */
export const MEDIA_ARGS_VERSION = 2;

export type PreviewEncoder = 'h264_nvenc' | 'libx264';

export const THUMB_TILE_H = 56;
export const THUMB_COLS = 10;
export const THUMB_ROWS = 10;
export const PEAKS_PER_SEC = 100;
export const PEAKS_SAMPLE_RATE = 8000;

export function probeArgs(input: string): string[] {
  return ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', input];
}

/** Keyframe times of the first `seconds` of the first video stream (csv, one pts_time per line). */
export function keyframeScanArgs(input: string, seconds = 10): string[] {
  return ['-v', 'error', '-select_streams', 'v:0', '-skip_frame', 'nokey', '-show_entries', 'frame=pts_time',
    '-of', 'csv=p=0', '-read_intervals', `%+${seconds}`, input];
}

/** `vfrdet` over the first 10 s; stderr contains `VFR:<ratio> (<vfr>/<total>)`. */
export function vfrDetectArgs(input: string, seconds = 10): string[] {
  return ['-hide_banner', '-nostdin', '-t', String(seconds), '-i', input, '-map', '0:v:0', '-vf', 'vfrdet', '-an', '-f', 'null', '-'];
}

export interface PreviewTranscodeOpts {
  input: string;
  output: string;
  encoder: PreviewEncoder;
  /** Absolute ffprobe stream index of the audio stream to keep, or null for none. */
  audioStream: number | null;
  hasVideo: boolean;
  /** Frame rate to conform VFR sources to ("30000/1001"); null keeps timestamps (CFR). */
  conformFps: string | null;
  interlaced: boolean;
  hdr: boolean;
  hwDecode: boolean;
}

const HDR_TONEMAP = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable,zscale=t=bt709:m=bt709:r=tv';

/** Edit-friendly preview copy: H.264 8-bit 4:2:0, ≤1080p, short GOP, no B-frames, AAC 48 kHz stereo. */
export function previewTranscodeArgs(o: PreviewTranscodeOpts): string[] {
  const a: string[] = ['-hide_banner', '-nostdin', '-y', '-v', 'error'];
  if (o.hwDecode && o.hasVideo) a.push('-hwaccel', 'cuda');
  a.push('-i', o.input);
  if (o.hasVideo) a.push('-map', '0:v:0');
  if (o.audioStream !== null) a.push('-map', `0:${o.audioStream}`);
  if (o.hasVideo) {
    const vf: string[] = [];
    if (o.conformFps) vf.push(`fps=${o.conformFps}`);
    if (o.interlaced) vf.push('yadif');
    if (o.hdr) vf.push(HDR_TONEMAP);
    vf.push("scale=-2:'min(1080,ih)':flags=bicubic", 'format=yuv420p');
    a.push('-vf', vf.join(','));
    if (o.conformFps) a.push('-fps_mode', 'cfr', '-r', o.conformFps);
    else a.push('-fps_mode', 'passthrough');
    if (o.encoder === 'h264_nvenc') {
      a.push('-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'll', '-rc', 'vbr', '-cq', '23', '-b:v', '0',
        '-g', '12', '-bf', '0', '-forced-idr', '1');
    } else {
      a.push('-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'fastdecode', '-crf', '20', '-g', '12', '-bf', '0', '-threads', '4');
    }
    a.push('-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv');
  }
  if (o.audioStream !== null) a.push('-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-ar', '48000');
  a.push('-avoid_negative_ts', 'make_zero', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', '-f', 'mp4', o.output);
  return a;
}

/** Audio-only sources Chromium cannot decode → AAC 192k 48 kHz .m4a. */
export function audioPreviewArgs(input: string, output: string, audioStream: number): string[] {
  return ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', input, '-map', `0:${audioStream}`, '-vn',
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000', '-movflags', '+faststart',
    '-progress', 'pipe:1', '-nostats', '-f', 'mp4', output];
}

/** Pass 1: keyframes only (approximate), one tile per second, 10×10 sheets. `outPattern` like …/thumbs_k_%03d.jpg
 *  `eof_action=pass` is required: with a single keyframe the fps filter would otherwise emit nothing. */
export function thumbsKeyframeArgs(input: string, outPattern: string): string[] {
  return ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-skip_frame', 'nokey', '-i', input, '-map', '0:v:0',
    '-vf', `fps=1:eof_action=pass,scale=-2:${THUMB_TILE_H},tile=${THUMB_COLS}x${THUMB_ROWS}`, '-fps_mode', 'passthrough', '-q:v', '5', outPattern];
}

/** Pass 2: exact thumbs every `every` seconds (`eof_action=pass` keeps clips shorter than `every` from producing nothing). */
export function thumbsExactArgs(input: string, outPattern: string, every: number, hwDecode: boolean): string[] {
  const a = ['-hide_banner', '-nostdin', '-y', '-v', 'error'];
  if (hwDecode) a.push('-hwaccel', 'cuda');
  a.push('-i', input, '-map', '0:v:0', '-vf', `fps=1/${every}:eof_action=pass,scale=-2:${THUMB_TILE_H},tile=${THUMB_COLS}x${THUMB_ROWS}`,
    '-q:v', '5', outPattern);
  return a;
}

/** Single-tile thumb for still images. */
export function imageThumbArgs(input: string, output: string): string[] {
  return ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', input, '-frames:v', '1',
    '-vf', `scale=-2:${THUMB_TILE_H}`, '-q:v', '4', output];
}

/** Width ffmpeg's `scale=-2:h` produces for a w×h input. */
export function scaledEvenWidth(w: number, h: number, outH = THUMB_TILE_H): number {
  if (!w || !h) return Math.round(outH * 16 / 9 / 2) * 2;
  return Math.max(2, Math.round((outH * w) / (h * 2)) * 2);
}

/** Mono s16le at 8 kHz on stdout, reduced to min/max peaks in main. */
export function peaksArgs(input: string, audioStream: number): string[] {
  return ['-hide_banner', '-nostdin', '-v', 'error', '-i', input, '-map', `0:${audioStream}`, '-vn',
    '-ac', '1', '-ar', String(PEAKS_SAMPLE_RATE), '-f', 's16le', '-acodec', 'pcm_s16le', 'pipe:1'];
}

/** atempo factors, each in [0.5, 2], whose product equals `rate` (0.1..100). */
export function atempoChain(rate: number): number[] {
  if (!(rate > 0) || !Number.isFinite(rate)) return [1];
  const out: number[] = [];
  let r = rate;
  while (r > 2) { out.push(2); r /= 2; }
  while (r < 0.5) { out.push(0.5); r /= 0.5; }
  out.push(Number(r.toPrecision(12)));
  return out;
}

/** Canonical string for a playback rate (cache key and URL segment). */
export function rateKey(rate: number): string {
  return String(Math.round(rate * 10000) / 10000);
}

export function stretchArgs(input: string, output: string, audioStream: number, rate: number): string[] {
  const chain = atempoChain(rate).map((f) => `atempo=${f}`).join(',');
  return ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', input, '-map', `0:${audioStream}`, '-vn',
    '-af', chain, '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-ar', '48000', '-movflags', '+faststart',
    '-progress', 'pipe:1', '-nostats', '-f', 'mp4', output];
}

/** One PNG frame at `atSec` (accurate seek: -ss after -i would be slow; ffmpeg ≥ 4 seeks accurately with -ss before -i). */
export function frameExtractArgs(input: string, output: string, atSec: number): string[] {
  return ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-ss', atSec.toFixed(6), '-i', input, '-map', '0:v:0',
    '-frames:v', '1', '-vf', "scale=-2:'min(2160,ih)'", '-f', 'image2', '-c:v', 'png', output];
}

/** 1-frame trial encode used by capabilities detection. */
export function trialEncodeArgs(encoder: string, vaapiDevice: string | null): string[] {
  const a = ['-hide_banner', '-nostdin', '-v', 'error'];
  const isVaapi = encoder.endsWith('_vaapi');
  if (isVaapi) a.push('-vaapi_device', vaapiDevice ?? '/dev/dri/renderD128');
  a.push('-f', 'lavfi', '-i', 'color=c=black:s=256x256:r=30:d=0.2', '-frames:v', '1');
  if (isVaapi) a.push('-vf', 'format=nv12,hwupload');
  else a.push('-pix_fmt', 'yuv420p');
  a.push('-c:v', encoder, '-f', 'null', '-');
  return a;
}

export interface ProgressState { outTimeSec: number | null; done: boolean }

/** Parse one chunk of `-progress pipe:1` output (key=value lines). */
export function parseProgressChunk(text: string, prev: ProgressState): ProgressState {
  let { outTimeSec, done } = prev;
  for (const line of text.split('\n')) {
    const i = line.indexOf('=');
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    if (k === 'out_time_us' || k === 'out_time_ms') {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) outTimeSec = n / 1e6;   // ffmpeg's out_time_ms is microseconds too
    } else if (k === 'progress' && v === 'end') done = true;
  }
  return { outTimeSec, done };
}
