// shared/ffmpeg-args/export.ts — W6. Pure builders for the export pipeline (SPEC §9.3, §9.4).
// No Node / DOM imports: used by the main process (encoder chain), the export window and the dialog.
import type { Rational } from '../model/types.ts';
import type { Capabilities, EncoderId, ExportRequest } from '../ipc.ts';

export type ExportCodec = ExportRequest['codec'];
export type ExportBitrate = ExportRequest['bitrate'];
export type PresetMode = 'lower' | 'recommended' | 'higher';

const fpsNum = (fps: Rational): number => fps.num / fps.den;
const sec = (s: number): string => (Math.max(0, s)).toFixed(6);

/* ───────── output size ───────── */

/** Short side = resolution, long side = round(short × aspect); W multiple of 8, H multiple of 4 (§9.3). */
export function exportSize(canvas: { width: number; height: number }, resolution: number): { width: number; height: number } {
  const cw = Math.max(1, canvas.width);
  const ch = Math.max(1, canvas.height);
  let w: number;
  let h: number;
  if (cw >= ch) { h = resolution; w = Math.round((resolution * cw) / ch); }
  else { w = resolution; h = Math.round((resolution * ch) / cw); }
  w = Math.max(8, Math.round(w / 8) * 8);
  h = Math.max(4, Math.round(h / 4) * 4);
  return { width: w, height: h };
}

/** `/a/b/video.mp4` → `/a/b/video.part.mp4` (ffmpeg infers the muxer from the extension). */
export function partPath(outputPath: string, container: 'mp4' | 'mov'): string {
  const ext = '.' + container;
  const base = outputPath.toLowerCase().endsWith(ext) ? outputPath.slice(0, -ext.length) : outputPath;
  return `${base}.part${ext}`;
}

/** Ensures the output path carries the container extension. */
export function withExtension(outputPath: string, container: 'mp4' | 'mov'): string {
  return outputPath.toLowerCase().endsWith('.' + container) ? outputPath : `${outputPath}.${container}`;
}

/* ───────── encoder chain ───────── */

const HW: Record<ExportCodec, EncoderId[]> = { h264: ['h264_nvenc', 'h264_vaapi'], hevc: ['hevc_nvenc', 'hevc_vaapi'] };
const SW: Record<ExportCodec, EncoderId> = { h264: 'libx264', hevc: 'libx265' };

/** Hardware encoders first (only those the startup trial marked available), software always last. */
export function encoderChain(
  codec: ExportCodec,
  pref: ExportRequest['encoder'],
  encoders: Partial<Capabilities['encoders']> | null | undefined,
): EncoderId[] {
  const hw = pref === 'software' ? [] : HW[codec].filter((id) => encoders?.[id]?.available === true);
  return [...hw, SW[codec]];
}

export function isHardwareEncoder(id: EncoderId): boolean {
  return id.endsWith('_nvenc') || id.endsWith('_vaapi');
}

/** Short UI label of an encoder family ("NVENC", "VAAPI", "x264", "x265"). */
export function encoderLabel(id: EncoderId | null): string {
  if (!id) return '';
  if (id.endsWith('_nvenc')) return 'NVENC';
  if (id.endsWith('_vaapi')) return 'VAAPI';
  return id === 'libx264' ? 'x264' : 'x265';
}

/* ───────── rate control (§9.3 table) ───────── */

const QUALITY: Record<EncoderId, { flag: string; v: Record<PresetMode, number> }> = {
  h264_nvenc: { flag: '-cq', v: { lower: 26, recommended: 21, higher: 18 } },
  hevc_nvenc: { flag: '-cq', v: { lower: 28, recommended: 23, higher: 20 } },
  h264_vaapi: { flag: '-qp', v: { lower: 26, recommended: 22, higher: 19 } },
  hevc_vaapi: { flag: '-qp', v: { lower: 28, recommended: 24, higher: 21 } },
  libx264: { flag: '-crf', v: { lower: 24, recommended: 20, higher: 17 } },
  libx265: { flag: '-crf', v: { lower: 28, recommended: 24, higher: 21 } },
};

export function encoderArgs(id: EncoderId, bitrate: ExportBitrate): string[] {
  const custom = bitrate.mode === 'custom' ? bitrate : null;
  const k = custom ? Math.max(100, Math.round(custom.kbps)) : 0;
  const cbr = custom?.rc === 'cbr';
  const rateArgs = (): string[] =>
    cbr
      ? ['-b:v', `${k}k`, '-minrate', `${k}k`, '-maxrate', `${k}k`, '-bufsize', `${2 * k}k`]
      : ['-b:v', `${k}k`, '-maxrate', `${Math.round(1.5 * k)}k`, '-bufsize', `${2 * k}k`];
  const q = custom ? null : QUALITY[id] ?? null;
  const quality = q ? [q.flag, String(q.v[bitrate.mode as PresetMode])] : [];
  switch (id) {
    case 'h264_nvenc':
    case 'hevc_nvenc': {
      const profile = id === 'h264_nvenc' ? ['-profile:v', 'high'] : ['-profile:v', 'main', '-tag:v', 'hvc1'];
      const rc = custom ? ['-rc', cbr ? 'cbr' : 'vbr', ...rateArgs()] : ['-rc', 'vbr', ...quality, '-b:v', '0'];
      return ['-c:v', id, '-preset', 'p5', '-tune', 'hq', ...rc, ...profile, '-bf', '2', '-spatial-aq', '1'];
    }
    case 'h264_vaapi':
    case 'hevc_vaapi': {
      const rc = custom ? ['-rc_mode', cbr ? 'CBR' : 'VBR', ...rateArgs()] : ['-rc_mode', 'CQP', ...quality];
      return ['-c:v', id, ...rc, ...(id === 'hevc_vaapi' ? ['-tag:v', 'hvc1'] : [])];
    }
    case 'libx264': {
      const rc = custom ? [...rateArgs(), ...(cbr ? ['-x264-params', 'nal-hrd=cbr'] : [])] : quality;
      return ['-c:v', 'libx264', '-preset', 'medium', '-profile:v', 'high', ...rc];
    }
    case 'libx265': {
      return ['-c:v', 'libx265', '-preset', 'medium', ...(custom ? rateArgs() : quality), '-tag:v', 'hvc1', '-x265-params', 'log-level=error'];
    }
    default:
      return ['-c:v', String(id), ...(custom ? rateArgs() : [])]; // unknown id (bad caps data): let ffmpeg decide
  }
}

/* ───────── encoder process ───────── */

export interface EncoderArgsInput {
  encoder: EncoderId;
  width: number;
  height: number;
  fps: Rational;
  /** Pixel format written to stdin. 'rgba' is converted by swscale with an explicit BT.709 tv-range matrix. */
  inputPixFmt: 'rgba' | 'yuv420p';
  audioPath: string | null;         // f32le 48 kHz stereo file, or null for no audio stream
  audioKbps: number;
  bitrate: ExportBitrate;
  container: 'mp4' | 'mov';
  outPath: string;                  // the .part file
  vaapiDevice: string | null;
}

export function buildEncoderArgs(o: EncoderArgsInput): string[] {
  const vaapi = o.encoder.endsWith('_vaapi');
  const gop = Math.max(1, Math.round(2 * fpsNum(o.fps)));
  const filters: string[] = [];
  if (o.inputPixFmt === 'rgba') filters.push('scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int');
  if (vaapi) filters.push('format=nv12', 'hwupload');
  else if (o.inputPixFmt === 'rgba') filters.push('format=yuv420p');
  return [
    '-hide_banner', '-nostdin', '-nostats', '-loglevel', 'error', '-y',
    ...(vaapi ? ['-vaapi_device', o.vaapiDevice ?? '/dev/dri/renderD128'] : []),
    '-f', 'rawvideo', '-pix_fmt', o.inputPixFmt, '-s', `${o.width}x${o.height}`, '-framerate', `${o.fps.num}/${o.fps.den}`, '-i', 'pipe:0',
    ...(o.audioPath ? ['-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', o.audioPath] : []),
    '-map', '0:v',
    ...(o.audioPath ? ['-map', '1:a', '-c:a', 'aac', '-b:a', `${o.audioKbps}k`, '-ar', '48000', '-ac', '2'] : []),
    ...(filters.length ? ['-vf', filters.join(',')] : []),
    ...encoderArgs(o.encoder, o.bitrate),
    '-g', String(gop),
    ...(vaapi ? [] : ['-pix_fmt', 'yuv420p']),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-movflags', '+faststart', '-shortest',
    '-f', o.container, o.outPath,
  ];
}

/* ───────── per-clip decoders ───────── */

export interface VideoDecoderArgsInput {
  path: string;
  seekSec: number;                  // startOffset-normalised source time (ffmpeg -ss is relative to file start)
  fps: Rational;                    // asset fps: output frame k has source time (i0 + k)/fps
  width: number;                    // output size (even)
  height: number;
  matrix: 'bt709' | 'bt601' | 'bt2020';
  range: 'tv' | 'pc';
  noAutorotate: boolean;
  hwaccel: boolean;
  /** Flip rows so the first row in memory is the bottom of the image (GL texture convention, R§12.1). */
  vflip: boolean;
}

/** One decoder per active clip; emits RGBA frames of exactly width×height×4 bytes on stdout. */
export function buildVideoDecoderArgs(o: VideoDecoderArgsInput): string[] {
  const vf = [
    `fps=${o.fps.num}/${o.fps.den}`,
    `scale=${o.width}:${o.height}:flags=bicubic:in_color_matrix=${o.matrix}:in_range=${o.range === 'pc' ? 'pc' : 'tv'}`,
    'format=rgba',
    ...(o.vflip ? ['vflip'] : []),
  ];
  return [
    '-hide_banner', '-nostdin', '-nostats', '-v', 'error',
    ...(o.hwaccel ? ['-hwaccel', 'cuda'] : []),
    ...(o.noAutorotate ? ['-noautorotate'] : []),
    ...(o.seekSec > 0 ? ['-ss', sec(o.seekSec)] : []),
    '-i', o.path,
    '-map', '0:v:0', '-an', '-sn', '-dn',
    '-vf', vf.join(','),
    '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
  ];
}

/** Splits a tempo factor into atempo stages within 0.5..2.0. */
export function atempoChain(rate: number): string[] {
  const out: string[] = [];
  let r = rate;
  while (r > 2.0 + 1e-9) { out.push('atempo=2.0'); r /= 2; }
  while (r < 0.5 - 1e-9) { out.push('atempo=0.5'); r /= 0.5; }
  if (Math.abs(r - 1) > 1e-6) out.push(`atempo=${r.toFixed(6)}`);
  return out;
}

export interface AudioDecoderArgsInput {
  path: string;
  seekSec: number;
  durSec: number;                   // source seconds to decode
  streamIndex: number;              // absolute ffprobe stream index
  rate: number;
  preservePitch: boolean;
  /** Source channel count. Mono is up-mixed at unity (Web Audio's speaker rule, D19); ffmpeg's default is −3 dB. */
  channels?: number;
}

/** Decodes one clip's source range to f32le 48 kHz stereo on stdout (§9.4 step 2). */
export function buildAudioDecoderArgs(o: AudioDecoderArgsInput): string[] {
  const tempo = Math.abs(o.rate - 1) < 1e-6
    ? []
    : o.preservePitch
      ? atempoChain(o.rate)
      : ['aresample=48000', `asetrate=${Math.round(48000 * o.rate)}`];
  const upmix = o.channels === 1 ? ['pan=stereo|c0=c0|c1=c0'] : [];
  const af = [...upmix, ...tempo, 'aresample=48000', 'aformat=sample_fmts=flt:channel_layouts=stereo'];
  return [
    '-hide_banner', '-nostdin', '-nostats', '-v', 'error',
    ...(o.seekSec > 0 ? ['-ss', sec(o.seekSec)] : []),
    '-t', sec(Math.max(o.durSec, 0.001)), // input option: limits SOURCE seconds read (before atempo)
    '-i', o.path,
    '-map', `0:${o.streamIndex}`, '-vn', '-sn', '-dn',
    '-af', af.join(','),
    '-f', 'f32le', '-ar', '48000', '-ac', '2', 'pipe:1',
  ];
}

/* ───────── dialog size estimate (§9.3) ───────── */

const BPP: Record<ExportCodec, Record<PresetMode, number>> = {
  h264: { lower: 0.06, recommended: 0.1, higher: 0.16 },
  hevc: { lower: 0.04, recommended: 0.065, higher: 0.1 },
};

export function estimateBytes(o: {
  codec: ExportCodec; bitrate: ExportBitrate; width: number; height: number; fps: Rational;
  durationSec: number; audioKbps: number | null;
}): number {
  const video = o.bitrate.mode === 'custom'
    ? o.bitrate.kbps * 1000 * o.durationSec
    : BPP[o.codec][o.bitrate.mode] * o.width * o.height * fpsNum(o.fps) * o.durationSec;
  const audio = o.audioKbps ? o.audioKbps * 1000 * o.durationSec : 0;
  return (video + audio) / 8;
}

/** Default kbps shown when switching to Custom: the Recommended estimate as a bitrate. */
export function recommendedKbps(codec: ExportCodec, width: number, height: number, fps: Rational): number {
  return Math.max(500, Math.round((BPP[codec].recommended * width * height * fpsNum(fps)) / 1000 / 100) * 100);
}
