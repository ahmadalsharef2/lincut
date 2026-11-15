// XDG data/cache/config directories with LINCUT_*_DIR overrides (SPEC §10.5).
import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface AppPaths {
  data: string;
  cache: string;
  config: string;
  trash: string;
  mediaCache: string;
  exportTmp: string;
  tmp: string;
}

function xdg(envName: string, fallback: string): string {
  const v = process.env[envName];
  return v && path.isAbsolute(v) ? v : path.join(os.homedir(), fallback);
}

let cached: AppPaths | null = null;

export function getPaths(): AppPaths {
  if (cached) return cached;
  const data = process.env.LINCUT_DATA_DIR || path.join(xdg('XDG_DATA_HOME', '.local/share'), 'lincut');
  const cache = process.env.LINCUT_CACHE_DIR || path.join(xdg('XDG_CACHE_HOME', '.cache'), 'lincut');
  const config = process.env.LINCUT_CONFIG_DIR || path.join(xdg('XDG_CONFIG_HOME', '.config'), 'lincut');
  cached = {
    data, cache, config,
    trash: path.join(data, 'trash'),
    mediaCache: path.join(cache, 'media'),
    exportTmp: path.join(cache, 'export-tmp'),
    tmp: path.join(cache, 'tmp'),
  };
  for (const dir of [data, cache, config, cached.trash, cached.mediaCache, cached.exportTmp, cached.tmp]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return cached;
}

/** Point Chromium's profile into our config dir so test runs with temp LINCUT_CONFIG_DIR stay isolated. Call before ready. */
export function applyElectronPaths(): void {
  const p = getPaths();
  app.setPath('userData', path.join(p.config, 'chromium'));
}

const here = path.dirname(fileURLToPath(import.meta.url));

/** dist-electron/ (bundled main.js + preload.cjs). */
export const electronDistDir = here;
/** Renderer build output (vite `dist/`). */
export const rendererDistDir = path.resolve(here, '../dist');
export const preloadPath = path.join(here, 'preload.cjs');

export const devServerUrl = (process.env.VITE_DEV_SERVER_URL || '').replace(/\/+$/, '');

export function isSafeId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);
}

/** Resolve `rel` inside `root`; null if it escapes. */
export function resolveInside(root: string, rel: string): string | null {
  const abs = path.resolve(root, rel);
  const r = path.resolve(root);
  return abs === r || abs.startsWith(r + path.sep) ? abs : null;
}

export async function writeFileAtomic(file: string, data: string | Uint8Array): Promise<number> {
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const fh = await fs.promises.open(tmp, 'w');
  try {
    await fh.writeFile(data);
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fs.promises.rename(tmp, file);
  try {
    const dh = await fs.promises.open(path.dirname(file), 'r');
    try { await dh.sync(); } finally { await dh.close(); }
  } catch { /* directory fsync is best-effort */ }
  return typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength;
}

export async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.promises.readFile(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function exists(p: string): boolean {
  try { fs.accessSync(p); return true; } catch { return false; }
}
