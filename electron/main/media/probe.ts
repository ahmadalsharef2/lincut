// ffprobe JSON → MediaAsset fields (SPEC §10.1 step 2, RESEARCH §7.2). `parseProbe` is pure.
import type { AssetKind, AudioInfo, ColorInfo, MediaAsset, Rational, VideoInfo } from '../../../shared/model/types.ts';
import { FPS_PRESETS, secToTicks } from '../../../shared/time.ts';
import { keyframeScanArgs, probeArgs, vfrDetectArgs } from '../../../shared/ffmpeg-args/media.ts';
import { run, ToolError } from './ffmpeg.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

const IMAGE_CODECS = new Set(['png', 'mjpeg', 'jpeg', 'jpegls', 'webp', 'bmp', 'tiff', 'gif', 'apng']);

function gcd(a: number, b: number): number { a = Math.abs(a); b = Math.abs(b); while (b) { [a, b] = [b, a % b]; } return a || 1; }

export function parseRational(s: unknown, sep = '/'): Rational | null {
  if (typeof s !== 'string') return null;
  const [n, d] = s.split(sep).map(Number);
  if (!Number.isFinite(n) || !Number.isFinite(d) || !d || !n) return null;
  const g = gcd(n, d);
  return { num: n / g, den: d / g };
}

/** Keep the exact rational, but prefer the preset spelling when the measured rate matches one (2997/100 → 30000/1001). */
export function normalizeFps(r: Rational | null): Rational {
  if (!r || !r.num || !r.den) return { num: 0, den: 1 };
  const v = r.num / r.den;
  for (const p of FPS_PRESETS) if (Math.abs(p.num / p.den - v) < 0.0005 * v) return { ...p };
  return r;
}

function num(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : null;
}

function mapColor(v: Json): ColorInfo {
  const cs = String(v.color_space ?? '');
  const tr = String(v.color_transfer ?? '');
  const pr = String(v.color_primaries ?? '');
  const rg = String(v.color_range ?? '');
  const matrix: ColorInfo['matrix'] = cs === 'bt709' ? 'bt709'
    : cs === 'smpte170m' || cs === 'bt470bg' ? 'bt601'
    : cs.startsWith('bt2020') ? 'bt2020' : 'unknown';
  const transfer: ColorInfo['transfer'] = tr === 'bt709' ? 'bt709' : tr === 'iec61966-2-1' ? 'srgb'
    : tr === 'smpte2084' ? 'pq' : tr === 'arib-std-b67' ? 'hlg' : 'unknown';
  const primaries: ColorInfo['primaries'] = pr === 'bt709' ? 'bt709'
    : pr === 'smpte170m' || pr === 'bt470bg' ? 'bt601' : pr === 'bt2020' ? 'bt2020' : 'unknown';
  const range: ColorInfo['range'] = rg === 'tv' ? 'tv' : rg === 'pc' ? 'pc' : 'unknown';
  return { matrix, transfer, primaries, range };
}

function bitDepthOf(v: Json): number {
  const raw = num(v.bits_per_raw_sample);
  if (raw && raw > 0) return raw;
  const pf = String(v.pix_fmt ?? '');
  const m = /p(\d{2})(le|be)$/.exec(pf);
  if (m) return Number(m[1]);
  return 8;
}

function hasAlphaOf(codec: string, pixFmt: string): boolean {
  if (/^(yuva|rgba|bgra|argb|abgr|gbrap|ya8|ya16|rgba64|bgra64)/.test(pixFmt)) return true;
  return pixFmt === 'pal8' && (codec === 'png' || codec === 'gif');
}

export type ProbedAsset = Omit<MediaAsset, 'id' | 'fingerprint' | 'importedAt' | 'origin' | 'name' | 'path' | 'size' | 'mtimeMs'>;

/** Pure: ffprobe `-show_format -show_streams` JSON → asset fields. Throws EPROBE when nothing usable is found. */
export function parseProbe(j: Json): ProbedAsset {
  const streams: Json[] = Array.isArray(j?.streams) ? j.streams : [];
  const format: Json = j?.format ?? {};
  const formatName = String(format.format_name ?? '');
  const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition?.attached_pic));
  const audios = streams.filter((s) => s.codec_type === 'audio');
  const a = audios.find((s) => s.disposition?.default) ?? audios[0];

  const vCodec = String(v?.codec_name ?? '');
  // GIF counts as an image in v1 (first frame). An MJPEG .avi with many frames stays a video.
  const isImage = !!v && !a && (/image2|_pipe|^gif$/.test(formatName)
    || (IMAGE_CODECS.has(vCodec) && (num(v.nb_frames) ?? 1) <= 1));
  let kind: AssetKind;
  if (v && isImage) kind = 'image';
  else if (v) kind = 'video';
  else if (a) kind = 'audio';
  else throw new ToolError('EPROBE', 'no audio or video stream');

  let video: VideoInfo | null = null;
  if (v) {
    const disp = Array.isArray(v.side_data_list) ? v.side_data_list.find((d: Json) => d.side_data_type === 'Display Matrix') : null;
    // ffprobe's rotation is counter-clockwise; the model stores clockwise display rotation.
    const ccw = num(disp?.rotation) ?? (num(v.tags?.rotate) !== null ? -(num(v.tags?.rotate) as number) : 0);
    const rotation = (((Math.round(-ccw / 90) * 90) % 360) + 360) % 360 as 0 | 90 | 180 | 270;
    const codedWidth = num(v.width) ?? 0;
    const codedHeight = num(v.height) ?? 0;
    const sar = parseRational(v.sample_aspect_ratio, ':') ?? { num: 1, den: 1 };
    const sarW = Math.round(codedWidth * (sar.num / sar.den));
    const swap = rotation === 90 || rotation === 270;
    const avg = parseRational(v.avg_frame_rate);
    const rfr = parseRational(v.r_frame_rate);
    const fAvg = avg ? avg.num / avg.den : 0;
    const fR = rfr ? rfr.num / rfr.den : 0;
    const pixFmt = String(v.pix_fmt ?? '');
    const color = mapColor(v);
    const fieldOrder = String(v.field_order ?? 'unknown');
    video = {
      width: swap ? codedHeight : sarW,
      height: swap ? sarW : codedHeight,
      codedWidth, codedHeight, rotation, sar,
      codec: vCodec,
      profile: v.profile != null ? String(v.profile) : null,
      pixFmt,
      bitDepth: bitDepthOf(v),
      hasAlpha: hasAlphaOf(vCodec, pixFmt),
      fps: kind === 'image' ? { num: 0, den: 1 } : normalizeFps(avg ?? rfr),
      isVFR: kind !== 'image' && !!(fR && fAvg && Math.abs(fR - fAvg) / fR > 0.01),
      interlaced: kind !== 'image' && !['progressive', 'unknown', ''].includes(fieldOrder),
      color,
      hdr: color.transfer === 'pq' || color.transfer === 'hlg',
      frameCount: kind === 'image' ? 1 : Math.max(0, Math.round(num(v.nb_frames) ?? 0)),
    };
  }

  const audio: AudioInfo | null = a ? {
    codec: String(a.codec_name ?? ''),
    sampleRate: num(a.sample_rate) ?? 48000,
    channels: num(a.channels) ?? 2,
    streamIndex: num(a.index) ?? 0,
  } : null;

  const durSec = kind === 'image' ? 0
    : num(format.duration) ?? num(v?.duration) ?? num(a?.duration) ?? 0;
  const startSec = kind === 'image' ? 0
    : num((kind === 'video' ? v : a)?.start_time) ?? num(format.start_time) ?? 0;

  return {
    kind,
    duration: Math.max(0, secToTicks(durSec)),
    startOffset: secToTicks(Math.max(0, startSec)),
    container: formatName,
    video,
    audio,
  };
}

export async function probeJson(ffprobe: string, file: string): Promise<Json> {
  const r = await run(ffprobe, probeArgs(file), { timeoutMs: 30_000, maxStdoutBytes: 64 * 1024 * 1024 });
  if (r.code !== 0) throw new ToolError('EPROBE', `ffprobe failed: ${r.stderr.trim().split('\n').slice(-2).join(' ') || `exit ${r.code}`}`, r.stderr);
  try {
    return JSON.parse(r.stdout.toString('utf8')) as Json;
  } catch {
    throw new ToolError('EPROBE', 'ffprobe returned invalid JSON');
  }
}

/** Max distance between keyframes in the first `seconds` (seconds), or null if it could not be measured. */
export async function maxKeyframeGap(ffprobe: string, file: string, durationSec: number, seconds = 10): Promise<number | null> {
  try {
    const r = await run(ffprobe, keyframeScanArgs(file, seconds), { timeoutMs: 20_000 });
    if (r.code !== 0) return null;
    const times = r.stdout.toString('utf8').split('\n').map((l) => Number(l.split(',')[0])).filter((n) => Number.isFinite(n)).sort((x, y) => x - y);
    if (!times.length) return null;
    const windowEnd = Math.min(seconds, durationSec);
    let gap = 0;
    for (let i = 1; i < times.length; i++) gap = Math.max(gap, times[i] - times[i - 1]);
    gap = Math.max(gap, windowEnd - times[times.length - 1]);
    return gap;
  } catch {
    return null;
  }
}

/** Confirms the r/avg VFR heuristic with `vfrdet` (RESEARCH §7.2). */
export async function confirmVfr(ffmpeg: string, file: string): Promise<boolean> {
  try {
    const r = await run(ffmpeg, vfrDetectArgs(file), { timeoutMs: 30_000 });
    const m = /VFR:([\d.]+)/.exec(r.stderr);
    return m ? Number(m[1]) > 0.01 : true;
  } catch {
    return true;
  }
}
