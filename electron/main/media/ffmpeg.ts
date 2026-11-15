// ffmpeg/ffprobe resolution and spawn helpers (SPEC §2.2 "ffmpeg binaries").
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getSettings } from '../settings.ts';
import { parseProgressChunk, type ProgressState } from '../../../shared/ffmpeg-args/media.ts';

export interface Tools { ffmpeg: string; ffprobe: string }

function isExecutable(p: string): boolean {
  try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; }
}

function findInPath(name: string): string | null {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, name);
    if (isExecutable(p)) return p;
  }
  return null;
}

function resolveOne(name: 'ffmpeg' | 'ffprobe', setting: string | null, envName: string): string {
  const candidates: (string | null | undefined)[] = [
    setting,
    process.env[envName],
    process.resourcesPath ? path.join(process.resourcesPath, 'ffmpeg', name) : null,
    `/usr/bin/${name}`,
  ];
  for (const c of candidates) if (c && isExecutable(c)) return c;
  return findInPath(name) ?? name;
}

export function resolveTools(): Tools {
  const s = getSettings();
  return {
    ffmpeg: resolveOne('ffmpeg', s.ffmpegPath, 'LINCUT_FFMPEG'),
    ffprobe: resolveOne('ffprobe', s.ffprobePath, 'LINCUT_FFPROBE'),
  };
}

export class ToolError extends Error {
  code: string;
  log: string;
  constructor(code: string, message: string, log = '') {
    super(message);
    this.code = code;
    this.log = log;
  }
}

export interface RunOptions {
  signal?: AbortSignal;
  /** Called with every stdout chunk (raw). When set, stdout is not accumulated. */
  onStdout?: (chunk: Buffer) => void;
  /** Kill after this many ms. */
  timeoutMs?: number;
  /** Run under `nice -n 10` (background jobs). */
  nice?: boolean;
  maxStdoutBytes?: number;
}

export interface RunResult { code: number | null; stdout: Buffer; stderr: string }

const NICE = isExecutable('/usr/bin/nice') ? '/usr/bin/nice' : null;

/** Spawn a tool; resolves with exit code + output, rejects only on spawn failure or abort. */
export function run(bin: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) { reject(new ToolError('ECANCELLED', 'cancelled')); return; }
    const [cmd, argv] = opts.nice && NICE ? [NICE, ['-n', '10', bin, ...args]] : [bin, args];
    const child = spawn(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let outBytes = 0;
    let err = '';
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const onAbort = () => { child.kill('SIGTERM'); };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    if (opts.timeoutMs) timer = setTimeout(() => child.kill('SIGKILL'), opts.timeoutMs);
    child.stdout.on('data', (b: Buffer) => {
      if (opts.onStdout) { opts.onStdout(b); return; }
      if (opts.maxStdoutBytes && outBytes > opts.maxStdoutBytes) return;
      out.push(b); outBytes += b.length;
    });
    child.stderr.on('data', (b: Buffer) => { if (err.length < 256_000) err += b.toString('utf8'); });
    child.on('error', (e) => {
      if (settled) return; settled = true;
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      reject(new ToolError('EFFMPEG', `failed to start ${path.basename(bin)}: ${e.message}`));
    });
    child.on('close', (code) => {
      if (settled) return; settled = true;
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      if (opts.signal?.aborted) { reject(new ToolError('ECANCELLED', 'cancelled')); return; }
      resolve({ code, stdout: Buffer.concat(out), stderr: err });
    });
  });
}

/** Run and require exit 0. */
export async function runOk(bin: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  const r = await run(bin, args, opts);
  if (r.code !== 0) {
    const tail = r.stderr.trim().split('\n').slice(-6).join('\n');
    throw new ToolError('EFFMPEG', `${path.basename(bin)} exited with ${r.code}${tail ? `: ${tail}` : ''}`, r.stderr);
  }
  return r;
}

/** ffmpeg with `-progress pipe:1`: reports 0..1 against `durationSec`. */
export async function runWithProgress(bin: string, args: string[], durationSec: number,
  onProgress: (p: number) => void, opts: RunOptions = {}): Promise<RunResult> {
  let st: ProgressState = { outTimeSec: null, done: false };
  let last = -1;
  let carry = '';
  return runOk(bin, args, {
    ...opts,
    onStdout: (b) => {
      const text = carry + b.toString('utf8');
      const nl = text.lastIndexOf('\n');
      carry = nl >= 0 ? text.slice(nl + 1) : text;
      st = parseProgressChunk(nl >= 0 ? text.slice(0, nl) : '', st);
      if (st.outTimeSec !== null && durationSec > 0) {
        const p = Math.min(0.99, st.outTimeSec / durationSec);
        if (p - last >= 0.01) { last = p; onProgress(p); }
      }
    },
  });
}
