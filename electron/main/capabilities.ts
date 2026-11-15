// ffmpeg / encoder / hwaccel / tool detection with 1-frame trial encodes, cached in capabilities.json.
import fs from 'node:fs';
import path from 'node:path';
import type { Capabilities, EncoderId, ToolInfo } from '../../shared/ipc.ts';
import { trialEncodeArgs } from '../../shared/ffmpeg-args/media.ts';
import { getPaths, readJson, writeFileAtomic, exists } from './paths.ts';
import { resolveTools, run } from './media/ffmpeg.ts';

const ENCODERS: EncoderId[] = ['h264_nvenc', 'hevc_nvenc', 'h264_vaapi', 'hevc_vaapi', 'libx264', 'libx265'];
const CACHE_VERSION = 1;

interface CacheFile { version: number; key: string; caps: Capabilities }

let inflight: Promise<Capabilities> | null = null;
let memo: Capabilities | null = null;

async function out(bin: string, args: string[], timeoutMs = 10_000): Promise<string | null> {
  try {
    const r = await run(bin, args, { timeoutMs });
    return r.code === 0 ? `${r.stdout.toString('utf8')}${r.stderr}` : null;
  } catch {
    return null;
  }
}

function which(name: string): string | null {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, name);
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch { /* next */ }
  }
  return null;
}

async function tool(names: string[], versionArgs: string[] | null): Promise<ToolInfo | null> {
  for (const n of names) {
    const p = which(n);
    if (!p) continue;
    let version: string | null = null;
    if (versionArgs) {
      const o = await out(p, versionArgs, 5000);
      version = o ? o.split('\n')[0].trim().slice(0, 120) || null : null;
    }
    return { path: p, version };
  }
  return null;
}

function cacheKey(ffmpeg: string): string {
  try {
    const st = fs.statSync(ffmpeg);
    return `${ffmpeg}:${st.size}:${st.mtimeMs}`;
  } catch {
    return ffmpeg;
  }
}

async function detect(): Promise<Capabilities> {
  const { ffmpeg, ffprobe } = resolveTools();
  const [versionOut, hwOut, filtersOut, encodersOut, probeOut, smiOut, emojiOut] = await Promise.all([
    out(ffmpeg, ['-hide_banner', '-version']),
    out(ffmpeg, ['-hide_banner', '-hwaccels']),
    out(ffmpeg, ['-hide_banner', '-filters']),
    out(ffmpeg, ['-hide_banner', '-encoders']),
    out(ffprobe, ['-hide_banner', '-version']),
    out('nvidia-smi', ['--query-gpu=name,driver_version', '--format=csv,noheader'], 5000),
    out('fc-list', [':', 'family'], 10_000),
  ]);
  const version = /ffmpeg version (\S+)/.exec(versionOut ?? '')?.[1] ?? '';
  const hwaccels = (hwOut ?? '').split('\n').map((l) => l.trim()).filter((l) => l && !/hardware acceleration/i.test(l));
  const filters = (filtersOut ?? '').split('\n').map((l) => /^\s*[TSC.|]{2,3}\s+(\S+)\s/.exec(l)?.[1]).filter((x): x is string => !!x);
  const compiled = new Set((encodersOut ?? '').split('\n').map((l) => /^\s*V[\w.]{5}\s+(\S+)/.exec(l)?.[1]).filter((x): x is string => !!x));
  const vaapiDevice = exists('/dev/dri/renderD128') ? '/dev/dri/renderD128' : null;

  const encoders = {} as Capabilities['encoders'];
  await Promise.all(ENCODERS.map(async (id) => {
    if (!versionOut) { encoders[id] = { available: false, reason: 'ffmpeg not found' }; return; }
    if (!compiled.has(id)) { encoders[id] = { available: false, reason: 'not compiled into ffmpeg' }; return; }
    if (id.endsWith('_vaapi') && !vaapiDevice) { encoders[id] = { available: false, reason: 'no VA-API render node' }; return; }
    try {
      const r = await run(ffmpeg, trialEncodeArgs(id, vaapiDevice), { timeoutMs: 15_000 });
      encoders[id] = r.code === 0 ? { available: true, reason: null }
        : { available: false, reason: r.stderr.trim().split('\n').slice(-1)[0]?.slice(0, 200) || `exit ${r.code}` };
    } catch (e) {
      encoders[id] = { available: false, reason: String((e as Error).message) };
    }
  }));

  const nvidiaSmi = smiOut ? smiOut.trim().split('\n')[0] || null : null;
  const [whisper, piper, espeak, aubio] = await Promise.all([
    tool(['whisper-cli', 'whisper-cpp', 'whisper'], null),
    tool(['piper'], null),
    tool(['espeak-ng', 'espeak'], ['--version']),
    tool(['aubio', 'aubioonset'], null),
  ]);
  return {
    ffmpeg: { path: ffmpeg, version, ok: !!versionOut, hwaccels, filters },
    ffprobe: { path: ffprobe, ok: !!probeOut },
    encoders,
    cudaDecode: hwaccels.includes('cuda') && !!nvidiaSmi,
    vaapiDevice: encoders.h264_vaapi.available || encoders.hevc_vaapi.available ? vaapiDevice : null,
    gpu: { nvidiaSmi },
    emojiFont: /Noto Color Emoji/i.test(emojiOut ?? ''),
    tools: { whisper, piper, espeak, flite: filters.includes('flite'), aubio },
  };
}

export async function getCapabilities(refresh = false): Promise<Capabilities> {
  if (memo && !refresh) return memo;
  if (inflight) return inflight;
  inflight = (async () => {
    const file = path.join(getPaths().config, 'capabilities.json');
    const key = cacheKey(resolveTools().ffmpeg);
    if (!refresh) {
      const c = await readJson<CacheFile>(file);
      if (c && c.version === CACHE_VERSION && c.key === key && c.caps?.encoders) { memo = c.caps; return c.caps; }
    }
    const caps = await detect();
    memo = caps;
    await writeFileAtomic(file, JSON.stringify({ version: CACHE_VERSION, key, caps } satisfies CacheFile, null, 2)).catch(() => {});
    return caps;
  })().finally(() => { inflight = null; });
  return inflight;
}
