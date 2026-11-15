// MediaService (SPEC §10.1): import → probe + fingerprint + allowlist + derived jobs; media:derived events.
import fs from 'node:fs';
import path from 'node:path';
import { newId } from '../../../shared/model/ids.ts';
import type { ID, MediaAsset, Ticks } from '../../../shared/model/types.ts';
import type { ImportResult, MediaDerived } from '../../../shared/ipc.ts';
import { ticksToSec } from '../../../shared/time.ts';
import { MEDIA_ARGS_VERSION, frameExtractArgs, rateKey } from '../../../shared/ffmpeg-args/media.ts';
import { getPaths, readJson, writeFileAtomic, exists } from '../paths.ts';
import { runOk, ToolError, type Tools } from './ffmpeg.ts';
import { confirmVfr, maxKeyframeGap, parseProbe, probeJson } from './probe.ts';
import { fingerprintFile } from './fingerprint.ts';
import type { JobQueue } from './jobs.ts';
import { decidePreview, previewFileName, transcodePreview, type PreviewDecision } from './transcode.ts';
import { exactThumbs, imageThumb, keyframeThumbs, thumbTiers, type StoredSheet } from './thumbs.ts';
import { generatePeaks, readPeaks, type PeaksMeta } from './peaks.ts';
import { evictStretched, generateStretched, stretchedFileName } from './audio.ts';

const VIDEO_EXT = ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'mts', 'm2ts', '3gp'];
const AUDIO_EXT = ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'];
export const MEDIA_EXTENSIONS = { video: VIDEO_EXT, audio: AUDIO_EXT, image: IMAGE_EXT };
const ALL_EXT = new Set([...VIDEO_EXT, ...AUDIO_EXT, ...IMAGE_EXT]);

interface PreviewMeta { version: number; source: 'original' | 'transcode'; reason: string | null; encoder: string | null; done: boolean }
interface ThumbsMeta { version: number; sheets: StoredSheet[] }

interface Entry {
  asset: MediaAsset;
  dir: string;
  missing: boolean;
  decision: PreviewDecision | null;
  preview: MediaDerived['preview'];
  previewFile: string | null;
  thumbs: StoredSheet[];
  peaks: MediaDerived['peaks'];
  peaksJob: Promise<void> | null;
  started: { preview: boolean; thumbs: boolean; peaks: boolean };
  stretchJobs: Map<string, ID>;
}

export interface MediaServiceDeps {
  jobs: JobQueue;
  tools: () => Tools;
  nvencAvailable: () => Promise<boolean>;
  hwDecode: () => boolean;
  projectDir: (projectId: ID) => string;
  emitDerived: (d: MediaDerived) => void;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  });
  await Promise.all(workers);
  return out;
}

function errInfo(e: unknown): { code: string; message: string } {
  const code = (e as { code?: string })?.code;
  const message = String((e as Error)?.message ?? e);
  return { code: code && /^E[A-Z]+$/.test(code) ? code : 'EPROBE', message };
}

export class MediaService {
  private entries = new Map<ID, Entry>();
  /** In-flight `add` per asset id: projects:load and media:register may race for the same assets. */
  private adding = new Map<ID, Promise<Entry>>();
  lastImportDir: string | null = null;

  constructor(private deps: MediaServiceDeps) {}

  /* ───────── allowlist lookups for protocols.ts ───────── */

  originalPath(assetId: string): string | null {
    const e = this.entries.get(assetId);
    return e && !e.missing ? e.asset.path : null;
  }

  previewPath(assetId: string): string | null {
    const e = this.entries.get(assetId);
    if (!e) return null;
    if (e.previewFile && exists(e.previewFile)) return e.previewFile;
    return e.missing ? null : e.asset.path;
  }

  stretchedPath(assetId: string, key: string): string | null {
    const e = this.entries.get(assetId);
    if (!e || !/^[0-9.]+$/.test(key)) return null;
    const p = path.join(e.dir, `stretched_${key}.m4a`);
    return exists(p) ? p : null;
  }

  knownFingerprint(fp: string): boolean {
    for (const e of this.entries.values()) if (e.asset.fingerprint === fp) return true;
    return false;
  }

  assetInfo(assetId: ID): MediaAsset | null {
    return this.entries.get(assetId)?.asset ?? null;
  }

  /* ───────── IPC surface ───────── */

  async import(projectId: ID, paths: string[]): Promise<ImportResult[]> {
    const files: string[] = [];
    const bad: ImportResult[] = [];
    for (const p of paths) {
      if (typeof p !== 'string' || !path.isAbsolute(p)) { bad.push({ path: String(p), asset: null, error: { code: 'EINVALID', message: 'path must be absolute' } }); continue; }
      try {
        const st = await fs.promises.stat(p);
        if (st.isDirectory()) files.push(...(await this.walk(p)));
        else files.push(p);
      } catch {
        bad.push({ path: p, asset: null, error: { code: 'ENOENT', message: 'file not found' } });
      }
    }
    if (files.length) this.lastImportDir = path.dirname(files[files.length - 1]);
    const copy = await this.copyPolicy(projectId);
    const results = await mapLimit(files, 4, async (f) => {
      if (!copy) return this.importOne(projectId, f);
      try {
        return { ...(await this.importOne(projectId, await this.copyIntoProject(projectId, f))), path: f };
      } catch (e) {
        return { path: f, asset: null, error: errInfo(e) };
      }
    });
    return [...results, ...bad];
  }

  /** `mediaPolicy: 'copy'` (read from the saved project.json): imports are copied into <project>/media/. */
  private async copyPolicy(projectId: ID): Promise<boolean> {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(projectId))) return false;
    const p = await readJson<{ mediaPolicy?: string }>(path.join(this.deps.projectDir(projectId), 'project.json'));
    return p?.mediaPolicy === 'copy';
  }

  private async copyIntoProject(projectId: ID, file: string): Promise<string> {
    const dir = path.join(this.deps.projectDir(projectId), 'media');
    if (path.dirname(file) === dir) return file;
    await fs.promises.mkdir(dir, { recursive: true });
    const ext = path.extname(file);
    const stem = path.basename(file, ext);
    let dst = path.join(dir, `${stem}${ext}`);
    for (let i = 2; exists(dst); i++) dst = path.join(dir, `${stem} (${i})${ext}`);
    await fs.promises.copyFile(file, dst);
    return dst;
  }

  private async walk(dir: string, depth = 0): Promise<string[]> {
    if (depth > 8) return [];
    const out: string[] = [];
    for (const d of await fs.promises.readdir(dir, { withFileTypes: true })) {
      if (d.name.startsWith('.')) continue;
      const p = path.join(dir, d.name);
      if (d.isDirectory()) out.push(...(await this.walk(p, depth + 1)));
      else if (ALL_EXT.has(path.extname(d.name).slice(1).toLowerCase())) out.push(p);
    }
    return out.sort();
  }

  private async importOne(_projectId: ID, file: string, origin: MediaAsset['origin'] = 'user'): Promise<ImportResult> {
    try {
      const { ffprobe, ffmpeg } = this.deps.tools();
      const [json, fp] = await Promise.all([probeJson(ffprobe, file), fingerprintFile(file)]);
      const probed = parseProbe(json);
      if (probed.video?.isVFR && probed.kind === 'video') probed.video.isVFR = await confirmVfr(ffmpeg, file);
      const asset: MediaAsset = {
        id: newId(),
        kind: probed.kind,
        name: path.basename(file),
        path: file,
        origin,
        size: fp.size,
        mtimeMs: fp.mtimeMs,
        fingerprint: fp.fingerprint,
        importedAt: new Date().toISOString(),
        duration: probed.duration,
        startOffset: probed.startOffset,
        container: probed.container,
        video: probed.video,
        audio: probed.audio,
      };
      await this.add(asset);
      return { path: file, asset, error: null };
    } catch (e) {
      return { path: file, asset: null, error: errInfo(e) };
    }
  }

  async register(_projectId: ID, assets: MediaAsset[]): Promise<MediaDerived[]> {
    const out: MediaDerived[] = [];
    for (const a of Array.isArray(assets) ? assets : []) {
      if (!a || typeof a.id !== 'string' || typeof a.path !== 'string' || !path.isAbsolute(a.path) || !/^[0-9a-f]{40}$/.test(String(a.fingerprint))) continue;
      const pending = this.adding.get(a.id);
      if (pending) { out.push(this.toDerived(await pending)); continue; }
      const existing = this.entries.get(a.id);
      if (existing && existing.asset.path === a.path) { out.push(this.toDerived(existing)); continue; }
      out.push(this.toDerived(await this.add(a)));
    }
    return out;
  }

  async relink(_projectId: ID, assetId: ID, newPath: string): Promise<MediaAsset> {
    const e = this.entries.get(assetId);
    if (!e) throw new ToolError('EINVALID', 'unknown asset');
    if (typeof newPath !== 'string' || !path.isAbsolute(newPath)) throw new ToolError('EINVALID', 'path must be absolute');
    if (!exists(newPath)) throw new ToolError('ENOENT', 'file not found');
    const fp = await fingerprintFile(newPath);
    if (fp.fingerprint !== e.asset.fingerprint) throw new ToolError('EINVALID', 'fingerprint mismatch: this is a different file');
    e.asset = { ...e.asset, path: newPath, name: path.basename(newPath), size: fp.size, mtimeMs: fp.mtimeMs };
    e.missing = false;
    this.ensureDerived(e);
    this.emit(e);
    return e.asset;
  }

  derived(assetIds: ID[]): MediaDerived[] {
    const out: MediaDerived[] = [];
    for (const id of Array.isArray(assetIds) ? assetIds : []) {
      const e = this.entries.get(id);
      if (e) out.push(this.toDerived(e));
    }
    return out;
  }

  async requestTranscode(assetId: ID, reason: string): Promise<void> {
    const e = this.entries.get(assetId);
    if (!e) throw new ToolError('EINVALID', 'unknown asset');
    if (e.asset.kind === 'image') return;
    if (e.decision?.source === 'transcode' && (e.preview.status === 'running' || e.preview.status === 'queued' || e.preview.status === 'done')) return;
    e.decision = { source: 'transcode', reason: String(reason || 'renderer') };
    e.started.preview = false;
    e.previewFile = null;
    e.preview = { source: 'transcode', status: 'queued', progress: 0, url: null, reason: e.decision.reason, error: null };
    this.startPreview(e);
    this.emit(e);
  }

  async peaks(assetId: ID): Promise<{ peaksPerSec: number; data: Uint8Array }> {
    const e = this.entries.get(assetId);
    if (!e) throw new ToolError('EINVALID', 'unknown asset');
    if (!e.asset.audio) return { peaksPerSec: 100, data: new Uint8Array(0) };
    if (e.peaks?.status !== 'done') {
      this.startPeaks(e);
      if (e.peaksJob) await e.peaksJob;
    }
    const data = await readPeaks(e.dir);
    if (!data) throw new ToolError('EFFMPEG', e.peaks?.status === 'error' ? 'peaks generation failed' : 'peaks not available');
    return { peaksPerSec: 100, data };
  }

  async stretchedAudio(assetId: ID, rate: number): Promise<{ url: string | null; jobId: ID | null }> {
    const e = this.entries.get(assetId);
    if (!e) throw new ToolError('EINVALID', 'unknown asset');
    if (!e.asset.audio) throw new ToolError('EINVALID', 'asset has no audio');
    if (!(rate >= 0.1 && rate <= 100)) throw new ToolError('EINVALID', 'rate out of range');
    const key = rateKey(rate);
    const url = `media://asset/${assetId}/stretched/${key}`;
    if (exists(path.join(e.dir, stretchedFileName(rate)))) return { url, jobId: null };
    const pending = e.stretchJobs.get(key);
    if (pending) {
      const info = this.deps.jobs.get(pending);
      if (info && (info.status === 'queued' || info.status === 'running')) return { url: null, jobId: pending };
    }
    const job = this.deps.jobs.enqueue({
      type: 'stretch', assetId, label: `Audio ×${key} · ${e.asset.name}`, priority: 5,
      run: async (ctx) => {
        const out = await generateStretched(this.deps.tools().ffmpeg, e.asset, rate, e.dir, ctx.signal, ctx.progress);
        void evictStretched(getPaths().mediaCache, out).catch(() => {});
      },
    });
    e.stretchJobs.set(key, job.id);
    return { url: null, jobId: job.id };
  }

  async extractFrame(projectId: ID, assetId: ID, at: Ticks): Promise<MediaAsset> {
    const e = this.entries.get(assetId);
    if (!e || e.missing) throw new ToolError('EINVALID', 'unknown or missing asset');
    if (!e.asset.video) throw new ToolError('EINVALID', 'asset has no video');
    const dir = path.join(this.deps.projectDir(projectId), 'media');
    await fs.promises.mkdir(dir, { recursive: true });
    const ms = Math.max(0, Math.round(ticksToSec(at) * 1000));
    const out = path.join(dir, `frame_${assetId}_${ms}.png`);
    const atSec = ticksToSec(Math.max(0, at) + e.asset.startOffset);
    const src = e.asset.kind === 'image' ? e.asset.path : e.asset.path;
    const job = this.deps.jobs.enqueue({
      type: 'frame', assetId, label: `Frame · ${e.asset.name}`, priority: 10,
      run: async (ctx) => { await runOk(this.deps.tools().ffmpeg, frameExtractArgs(src, out, e.asset.kind === 'image' ? 0 : atSec), { signal: ctx.signal }); },
    });
    await job.done;
    const r = await this.importOne(projectId, out, 'generated');
    if (!r.asset) throw new ToolError(r.error?.code ?? 'EFFMPEG', r.error?.message ?? 'frame extract failed');
    return r.asset;
  }

  /* ───────── internals ───────── */

  private add(asset: MediaAsset): Promise<Entry> {
    const p = this.addNow(asset).finally(() => this.adding.delete(asset.id));
    this.adding.set(asset.id, p);
    return p;
  }

  private async addNow(asset: MediaAsset): Promise<Entry> {
    const dir = path.join(getPaths().mediaCache, asset.fingerprint);
    await fs.promises.mkdir(dir, { recursive: true });
    const e: Entry = {
      asset, dir,
      missing: !exists(asset.path),
      decision: null,
      preview: { source: 'original', status: 'queued', progress: 0, url: null, reason: null, error: null },
      previewFile: null,
      thumbs: [],
      peaks: asset.audio ? { status: 'queued', url: null } : null,
      peaksJob: null,
      started: { preview: false, thumbs: false, peaks: false },
      stretchJobs: new Map(),
    };
    this.entries.set(asset.id, e);
    await this.loadCached(e);
    this.ensureDerived(e);
    return e;
  }

  private async loadCached(e: Entry): Promise<void> {
    const pm = await readJson<PreviewMeta>(path.join(e.dir, 'preview.json'));
    if (pm && pm.version === MEDIA_ARGS_VERSION) {
      e.decision = { source: pm.source, reason: pm.reason };
      const file = path.join(e.dir, previewFileName(e.asset));
      if (pm.source === 'original') this.setPreviewOriginal(e);
      else if (pm.done && exists(file)) {
        e.previewFile = file;
        e.preview = { source: 'transcode', status: 'done', progress: 1, url: this.previewUrl(e), reason: pm.reason, error: null };
        e.started.preview = true;
      }
    }
    const tm = await readJson<ThumbsMeta>(path.join(e.dir, 'thumbs.json'));
    if (tm && tm.version === MEDIA_ARGS_VERSION && tm.sheets.every((s) => s.files.every((f) => exists(path.join(e.dir, f))))) {
      e.thumbs = tm.sheets;
      e.started.thumbs = true;
    }
    const km = await readJson<PeaksMeta>(path.join(e.dir, 'peaks.json'));
    if (e.asset.audio && km && km.version === 1 && exists(path.join(e.dir, 'peaks.bin'))) {
      e.peaks = { status: 'done', url: `media://cache/${e.asset.fingerprint}/peaks.bin` };
      e.started.peaks = true;
    }
  }

  private previewUrl(e: Entry): string {
    return `media://asset/${e.asset.id}/preview`;
  }

  private setPreviewOriginal(e: Entry): void {
    e.preview = { source: 'original', status: 'done', progress: 1, url: this.previewUrl(e), reason: null, error: null };
    e.started.preview = true;
  }

  private ensureDerived(e: Entry): void {
    if (e.missing) { this.emit(e); return; }
    if (!e.started.preview) this.startPreview(e);
    if (!e.started.thumbs && e.asset.video) this.startThumbs(e);
    if (!e.started.peaks && e.asset.audio) this.startPeaks(e);
    this.emit(e);
  }

  private startPreview(e: Entry): void {
    e.started.preview = true;
    // Decide synchronously when possible (codec/pix_fmt/size rules); only long videos need the async GOP scan.
    if (!e.decision) {
      const quick = decidePreview(e.asset, null);
      const needsGopScan = quick.source === 'original' && e.asset.kind === 'video' && ticksToSec(e.asset.duration) > 10;
      if (!needsGopScan) e.decision = quick;
      else {
        void maxKeyframeGap(this.deps.tools().ffprobe, e.asset.path, ticksToSec(e.asset.duration))
          .then((gop) => { e.decision = decidePreview(e.asset, gop); this.applyDecision(e, e.decision); })
          .catch(() => { e.decision = quick; this.applyDecision(e, quick); });
        return;
      }
    }
    this.applyDecision(e, e.decision);
  }

  private applyDecision(e: Entry, d: PreviewDecision): void {
    if (d.source === 'original') {
      this.setPreviewOriginal(e);
      void writeFileAtomic(path.join(e.dir, 'preview.json'), JSON.stringify({ version: MEDIA_ARGS_VERSION, source: 'original', reason: null, encoder: null, done: true } satisfies PreviewMeta)).catch(() => {});
      this.emit(e);
      return;
    }
    e.preview = { source: 'transcode', status: 'queued', progress: 0, url: null, reason: d.reason, error: null };
    this.emit(e);
    const outFile = path.join(e.dir, previewFileName(e.asset));
    const job = this.deps.jobs.enqueue({
      type: 'transcode', assetId: e.asset.id, label: `Preparing ${e.asset.name}`,
      pool: e.asset.kind === 'video' ? 'gpu' : 'cpu', priority: 10,
      run: async (ctx) => {
        e.preview = { ...e.preview, status: 'running' };
        this.emit(e);
        const nvenc = await this.deps.nvencAvailable().catch(() => false);
        const encoder = await transcodePreview({
          ffmpeg: this.deps.tools().ffmpeg, asset: e.asset, outFile, hwDecode: this.deps.hwDecode(), nvencAvailable: nvenc,
          signal: ctx.signal,
          progress: (p) => { ctx.progress(p); e.preview = { ...e.preview, status: 'running', progress: p }; this.emit(e); },
        });
        e.previewFile = outFile;
        e.preview = { source: 'transcode', status: 'done', progress: 1, url: this.previewUrl(e), reason: d.reason, error: null };
        await writeFileAtomic(path.join(e.dir, 'preview.json'), JSON.stringify({ version: MEDIA_ARGS_VERSION, source: 'transcode', reason: d.reason, encoder, done: true } satisfies PreviewMeta));
        this.emit(e);
      },
    });
    job.done.catch((err: unknown) => {
      const cancelled = (err as { code?: string })?.code === 'ECANCELLED';
      e.preview = { ...e.preview, status: cancelled ? 'cancelled' : 'error', error: cancelled ? 'cancelled' : String((err as Error)?.message ?? err) };
      e.started.preview = false;
      this.emit(e);
    });
  }

  private startThumbs(e: Entry): void {
    e.started.thumbs = true;
    const ffmpeg = () => this.deps.tools().ffmpeg;
    const job = this.deps.jobs.enqueue({
      type: 'thumbs', assetId: e.asset.id, label: `Thumbnails · ${e.asset.name}`, priority: 8,
      run: async (ctx) => {
        if (e.asset.kind === 'image') {
          e.thumbs = [await imageThumb(ffmpeg(), e.asset.path, e.dir, e.asset, ctx.signal)];
        } else {
          const durSec = ticksToSec(e.asset.duration);
          try {
            const k = await keyframeThumbs(ffmpeg(), e.asset.path, e.dir, e.asset, ctx.signal);
            e.thumbs = [k];
            this.emit(e);
            ctx.progress(0.3);
          } catch (err) {
            if ((err as { code?: string })?.code === 'ECANCELLED') throw err;
          }
          const exact: StoredSheet[] = [];
          const tiers = thumbTiers(durSec);
          for (let i = 0; i < tiers.length; i++) {
            const input = e.previewFile && exists(e.previewFile) ? e.previewFile : e.asset.path;
            const hw = this.deps.hwDecode() && (e.asset.video?.codedWidth ?? 0) * (e.asset.video?.codedHeight ?? 0) > 1920 * 1080;
            exact.push(await exactThumbs(ffmpeg(), input, e.dir, e.asset, tiers[i], hw, ctx.signal));
            e.thumbs = [...exact];
            this.emit(e);
            ctx.progress(0.3 + 0.7 * ((i + 1) / tiers.length));
          }
        }
        await writeFileAtomic(path.join(e.dir, 'thumbs.json'), JSON.stringify({ version: MEDIA_ARGS_VERSION, sheets: e.thumbs } satisfies ThumbsMeta));
        this.emit(e);
      },
    });
    job.done.catch(() => { e.started.thumbs = false; });
  }

  private startPeaks(e: Entry): void {
    if (e.started.peaks || !e.asset.audio) return;
    e.started.peaks = true;
    const audio = e.asset.audio;
    e.peaks = { status: 'queued', url: null };
    const job = this.deps.jobs.enqueue({
      type: 'peaks', assetId: e.asset.id, label: `Waveform · ${e.asset.name}`, priority: 7,
      run: async (ctx) => {
        e.peaks = { status: 'running', url: null };
        this.emit(e);
        await generatePeaks(this.deps.tools().ffmpeg, e.asset.path, audio.streamIndex, e.dir, ctx.signal);
        e.peaks = { status: 'done', url: `media://cache/${e.asset.fingerprint}/peaks.bin` };
        this.emit(e);
      },
    });
    e.peaksJob = job.done.catch((err: unknown) => {
      e.peaks = { status: (err as { code?: string })?.code === 'ECANCELLED' ? 'cancelled' : 'error', url: null };
      e.started.peaks = false;
      this.emit(e);
    });
  }

  private toDerived(e: Entry): MediaDerived {
    const fp = e.asset.fingerprint;
    return {
      assetId: e.asset.id,
      fingerprint: fp,
      missing: e.missing,
      preview: { ...e.preview },
      thumbs: e.thumbs.map(({ files, ...s }) => ({ ...s, urls: files.map((f) => `media://cache/${fp}/${f}`) })),
      peaks: e.peaks ? { ...e.peaks } : null,
    };
  }

  private emit(e: Entry): void {
    try { this.deps.emitDerived(this.toDerived(e)); } catch { /* window gone */ }
  }
}
