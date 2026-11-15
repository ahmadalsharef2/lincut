// Integration test of the main-process media pipeline against the real fixtures and system ffmpeg.
// Electron is mocked; everything else (probe, fingerprint, jobs, transcode, thumbs, peaks, media:// handler) is real.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

vi.mock('electron', () => ({
  app: { setPath: () => {}, getPath: () => os.tmpdir(), getVersion: () => '0.0.0', commandLine: { getSwitchValue: () => '', appendSwitch: () => {} } },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  BrowserWindow: class {},
  shell: {},
  dialog: {},
  ipcMain: { handle: () => {}, on: () => {} },
}));

const FIX = path.resolve(__dirname, '../../fixtures');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lincut-media-'));
process.env.LINCUT_DATA_DIR = path.join(root, 'data');
process.env.LINCUT_CACHE_DIR = path.join(root, 'cache');
process.env.LINCUT_CONFIG_DIR = path.join(root, 'config');

let hasFfmpeg = true;
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { hasFfmpeg = false; }

const { MediaService } = await import('../../../electron/main/media/service.ts');
const { JobQueue } = await import('../../../electron/main/media/jobs.ts');
const { resolveTools } = await import('../../../electron/main/media/ffmpeg.ts');
const { resolveMediaUrl, serveFile } = await import('../../../electron/main/protocols.ts');
const { ProjectRepository } = await import('../../../electron/main/projects.ts');

const jobs = new JobQueue();
const derived = new Map<string, import('../../../shared/ipc.ts').MediaDerived>();
const svc = new MediaService({
  jobs, tools: resolveTools, nvencAvailable: async () => true, hwDecode: () => false,
  projectDir: (id) => path.join(root, 'data', 'projects', id),
  emitDerived: (d) => derived.set(d.assetId, d),
});

async function idle(timeoutMs = 30_000) {
  const t0 = Date.now();
  while (jobs.list().some((j) => j.status === 'queued' || j.status === 'running')) {
    if (Date.now() - t0 > timeoutMs) throw new Error('jobs did not finish');
    await new Promise((r) => setTimeout(r, 50));
  }
}

afterAll(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe.skipIf(!hasFfmpeg)('MediaService', () => {
  let results: Awaited<ReturnType<typeof svc.import>> = [];
  beforeAll(async () => {
    results = await svc.import('p1', ['clip_1080p30.mp4', 'music.mp3', 'photo.png', 'prores.mov', 'vertical_25fps.mp4', 'noaudio.webm'].map((f) => path.join(FIX, f)));
    await idle();
  }, 60_000);

  it('probes kinds and durations', () => {
    const by = Object.fromEntries(results.map((r) => [path.basename(r.path), r]));
    for (const r of results) expect(r.error).toBeNull();
    expect(by['clip_1080p30.mp4'].asset?.kind).toBe('video');
    expect(by['clip_1080p30.mp4'].asset?.duration).toBe(6 * 705_600_000);
    expect(by['clip_1080p30.mp4'].asset?.video?.fps).toEqual({ num: 30, den: 1 });
    expect(by['music.mp3'].asset?.kind).toBe('audio');
    expect(by['photo.png'].asset?.kind).toBe('image');
    expect(by['photo.png'].asset?.duration).toBe(0);
    expect(by['photo.png'].asset?.video?.hasAlpha).toBe(true);
    expect(by['vertical_25fps.mp4'].asset?.video?.width).toBe(1080);
    expect(by['vertical_25fps.mp4'].asset?.video?.height).toBe(1920);
    expect(by['clip_1080p30.mp4'].asset?.fingerprint).toMatch(/^[0-9a-f]{40}$/);
  });

  it('decides preview mode and transcodes ProRes', () => {
    const id = (f: string) => results.find((r) => path.basename(r.path) === f)!.asset!.id;
    const clip = derived.get(id('clip_1080p30.mp4'))!;
    expect(clip.preview.source).toBe('original');
    expect(clip.preview.url).toBe(`media://asset/${id('clip_1080p30.mp4')}/preview`);
    const pr = derived.get(id('prores.mov'))!;
    expect(pr.preview.source).toBe('transcode');
    expect(pr.preview.status).toBe('done');
    expect(pr.preview.reason).toBe('prores');
    const pv = svc.previewPath(id('prores.mov'))!;
    expect(pv.endsWith('preview.mp4')).toBe(true);
    const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,pix_fmt,height', '-of', 'csv=p=0', pv]).toString().trim();
    expect(probe).toBe('h264,720,yuv420p');
  });

  it('produces thumbnails and peaks', async () => {
    const clipId = results.find((r) => path.basename(r.path) === 'clip_1080p30.mp4')!.asset!.id;
    const d = derived.get(clipId)!;
    expect(d.thumbs.length).toBeGreaterThan(0);
    expect(d.thumbs[0].approx).toBe(false);
    expect(d.thumbs[0].tileW).toBe(100);
    expect(d.thumbs[0].urls[0]).toMatch(/^media:\/\/cache\/[0-9a-f]{40}\/thumbs_1_001\.jpg$/);
    const file = resolveMediaUrl(d.thumbs[0].urls[0], { originalPath: () => null, previewPath: () => null, stretchedPath: () => null, projectDir: () => root })!;
    expect(fs.existsSync(file)).toBe(true);
    const musicId = results.find((r) => path.basename(r.path) === 'music.mp3')!.asset!.id;
    const pk = await svc.peaks(musicId);
    expect(pk.peaksPerSec).toBe(100);
    expect(pk.data.length).toBeGreaterThan(1500);
    const photo = derived.get(results.find((r) => path.basename(r.path) === 'photo.png')!.asset!.id)!;
    expect(photo.thumbs[0].count).toBe(1);
  });

  it('serves byte ranges', async () => {
    const clipId = results.find((r) => path.basename(r.path) === 'clip_1080p30.mp4')!.asset!.id;
    const f = resolveMediaUrl(`media://asset/${clipId}/original`, svc as never)!;
    const size = fs.statSync(f).size;
    const r = await serveFile(f, new Request('media://asset/x/original', { headers: { range: 'bytes=100-199' } }));
    expect(r.status).toBe(206);
    expect(r.headers.get('content-range')).toBe(`bytes 100-199/${size}`);
    expect((await r.arrayBuffer()).byteLength).toBe(100);
    const open = await serveFile(f, new Request('media://asset/x/original', { headers: { range: 'bytes=1000-' } }));
    expect(open.headers.get('content-length')).toBe(String(size - 1000));
    expect(open.headers.get('access-control-allow-origin')).toBe('*');
    const bad = await serveFile(f, new Request('media://asset/x/original', { headers: { range: `bytes=${size}-` } }));
    expect(bad.status).toBe(416);
    expect(resolveMediaUrl('media://asset/unknown/original', svc as never)).toBeNull();
    expect(resolveMediaUrl('media://cache/../../etc/passwd', svc as never)).toBeNull();
    expect(resolveMediaUrl('media://project/abc/../../x', { originalPath: () => null, previewPath: () => null, stretchedPath: () => null, projectDir: () => root })).toBeNull();
  });

  it('stretches audio on request', async () => {
    const musicId = results.find((r) => path.basename(r.path) === 'music.mp3')!.asset!.id;
    const first = await svc.stretchedAudio(musicId, 0.5);
    expect(first.url).toBeNull();
    expect(first.jobId).toBeTruthy();
    await idle();
    const second = await svc.stretchedAudio(musicId, 0.5);
    expect(second.url).toBe(`media://asset/${musicId}/stretched/0.5`);
    expect(svc.stretchedPath(musicId, '0.5')).toBeTruthy();
  });
});

describe('ProjectRepository', () => {
  const repo = new ProjectRepository();
  it('creates, saves, lists, duplicates, trashes and restores', async () => {
    const p = await repo.create({});
    expect(p.visualTrackOrder.length).toBe(1);
    const saved = await repo.save({ ...p, name: 'Alpha' });
    expect(saved.ok).toBe(true);
    const list = await repo.list();
    expect(list.map((s) => s.name)).toContain('Alpha');
    const dup = await repo.duplicate(p.id);
    expect(dup.name).toBe('Alpha (2)');
    await repo.trash(dup.id);
    expect((await repo.listTrash()).map((t) => t.id)).toContain(dup.id);
    await repo.restore(dup.id);
    expect((await repo.list()).length).toBe(2);
    await repo.rename(p.id, 'Beta');
    expect((await repo.load(p.id)).name).toBe('Beta');
    const snaps = await repo.snapshots(p.id);
    expect(snaps.length).toBeGreaterThan(0);
    await repo.setCover(p.id, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    expect((await repo.list()).find((s) => s.id === p.id)?.coverUrl).toMatch(/^media:\/\/project\//);
    // Serialized saves: the last one wins.
    await Promise.all([1, 2, 3].map((i) => repo.save({ ...p, name: `N${i}` })));
    expect((await repo.load(p.id)).name).toBe('N3');
  });
});
