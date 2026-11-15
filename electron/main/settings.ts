// settings.json load/save/defaults (SPEC §11 Settings).
import fs from 'node:fs';
import path from 'node:path';
import type { Settings } from '../../shared/ipc.ts';
import { getPaths, writeFileAtomic } from './paths.ts';

export function defaultSettings(): Settings {
  const p = getPaths();
  return {
    projectsDir: path.join(p.data, 'projects'),
    defaultImageSec: 5, defaultTextSec: 3, defaultTransitionSec: 0.5, defaultFreezeSec: 3,
    defaultFps: { num: 30, den: 1 },
    previewQuality: 'full',
    encoderPreference: 'auto',
    hwDecodeForJobs: false,
    displayBackend: 'auto',
    ffmpegPath: null, ffprobePath: null,
    lastExportDir: null,
    shortcuts: {},
    uiScale: 1,
  };
}

let current: Settings | null = null;
const file = () => path.join(getPaths().config, 'settings.json');

function sanitize(raw: unknown, base: Settings): Settings {
  const out: Settings = { ...base };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  const num = (k: keyof Settings, min: number, max: number) => {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v)) (out as unknown as Record<string, unknown>)[k] = Math.min(max, Math.max(min, v));
  };
  const strOrNull = (k: keyof Settings) => {
    const v = r[k];
    if (v === null || (typeof v === 'string' && v.length > 0)) (out as unknown as Record<string, unknown>)[k] = v;
  };
  if (typeof r.projectsDir === 'string' && path.isAbsolute(r.projectsDir)) out.projectsDir = r.projectsDir;
  num('defaultImageSec', 0.1, 3600); num('defaultTextSec', 0.1, 3600);
  num('defaultTransitionSec', 0.1, 5); num('defaultFreezeSec', 0.1, 3600);
  num('uiScale', 0.8, 1.5);
  const fps = r.defaultFps as { num?: unknown; den?: unknown } | undefined;
  if (fps && typeof fps.num === 'number' && typeof fps.den === 'number' && fps.num > 0 && fps.den > 0) out.defaultFps = { num: fps.num, den: fps.den };
  if (r.previewQuality === 'full' || r.previewQuality === 'half' || r.previewQuality === 'quarter') out.previewQuality = r.previewQuality;
  if (r.encoderPreference === 'auto' || r.encoderPreference === 'hardware' || r.encoderPreference === 'software') out.encoderPreference = r.encoderPreference;
  if (typeof r.hwDecodeForJobs === 'boolean') out.hwDecodeForJobs = r.hwDecodeForJobs;
  if (r.displayBackend === 'auto' || r.displayBackend === 'x11') out.displayBackend = r.displayBackend;
  strOrNull('ffmpegPath'); strOrNull('ffprobePath'); strOrNull('lastExportDir');
  if (r.shortcuts && typeof r.shortcuts === 'object') {
    const sc: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(r.shortcuts as Record<string, unknown>)) {
      if (Array.isArray(v)) sc[k] = v.filter((x): x is string => typeof x === 'string');
    }
    out.shortcuts = sc;
  }
  return out;
}

export function getSettings(): Settings {
  if (current) return current;
  let raw: unknown = null;
  try { raw = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { /* first run */ }
  current = sanitize(raw, defaultSettings());
  fs.mkdirSync(current.projectsDir, { recursive: true });
  return current;
}

const listeners = new Set<(s: Settings) => void>();
export function onSettingsChange(cb: (s: Settings) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export async function setSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = sanitize({ ...getSettings(), ...(patch ?? {}) }, getSettings());
  current = next;
  fs.mkdirSync(next.projectsDir, { recursive: true });
  await writeFileAtomic(file(), JSON.stringify(next, null, 2));
  for (const l of listeners) l(next);
  return next;
}
