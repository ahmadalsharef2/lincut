// ProjectRepository (SPEC §12): list with covers, create, load (snapshot fallback), atomic serialized save,
// rename, duplicate, trash/listTrash/restore/purge, covers and snapshots.
import fs from 'node:fs';
import path from 'node:path';
import type { ID, Project } from '../../shared/model/types.ts';
import type { CreateProjectInit, ProjectSummary, SaveResult, TrashedProject } from '../../shared/ipc.ts';
import { createProject } from '../../shared/model/defaults.ts';
import { newId } from '../../shared/model/ids.ts';
import { getPaths, isSafeId, readJson, writeFileAtomic, exists } from './paths.ts';
import { getSettings } from './settings.ts';
import { ToolError } from './media/ffmpeg.ts';

const SNAPSHOT_KEEP = 20;
const TRASH_DAYS = 30;

function check(id: unknown): asserts id is ID {
  if (!isSafeId(id)) throw new ToolError('EINVALID', 'invalid project id');
}

function looksLikeProject(p: unknown): p is Project {
  const o = p as Partial<Project> | null;
  return !!o && typeof o === 'object' && typeof o.id === 'string' && typeof o.schemaVersion === 'number'
    && !!o.canvas && !!o.tracks && !!o.clips && Array.isArray(o.visualTrackOrder);
}

function projectDuration(p: Project): number {
  let end = 0;
  for (const c of Object.values(p.clips ?? {})) end = Math.max(end, (c?.start ?? 0) + (c?.duration ?? 0));
  return end;
}

async function dirSize(dir: string, depth = 0): Promise<number> {
  let total = 0;
  try {
    for (const d of await fs.promises.readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) { if (depth < 3) total += await dirSize(p, depth + 1); }
      else { try { total += (await fs.promises.stat(p)).size; } catch { /* raced */ } }
    }
  } catch { /* missing */ }
  return total;
}

interface SaveSlot { running: Promise<void> | null; pending: { project: Project; snapshot: boolean; waiters: { res: (r: SaveResult) => void; rej: (e: unknown) => void }[] } | null }

export class ProjectRepository {
  private slots = new Map<ID, SaveSlot>();

  get root(): string { return getSettings().projectsDir; }
  get trashRoot(): string { return getPaths().trash; }

  dir(id: ID): string { return path.join(this.root, id); }
  private file(id: ID): string { return path.join(this.dir(id), 'project.json'); }

  private async summary(dir: string, p: Project): Promise<ProjectSummary> {
    const cover = path.join(dir, 'cover.jpg');
    let coverUrl: string | null = null;
    try {
      const st = await fs.promises.stat(cover);
      coverUrl = `media://project/${p.id}/cover.jpg?v=${Math.round(st.mtimeMs)}`;
    } catch { /* none yet */ }
    let missingMedia = 0;
    for (const a of Object.values(p.assets ?? {})) if (a?.path && !exists(a.path)) missingMedia++;
    return {
      id: p.id, name: p.name, createdAt: p.createdAt, modifiedAt: p.modifiedAt,
      duration: projectDuration(p),
      width: p.canvas?.width ?? 1920, height: p.canvas?.height ?? 1080, aspect: String(p.canvas?.aspect ?? '16:9'),
      coverUrl, sizeBytes: await dirSize(dir), missingMedia,
    };
  }

  private async readProjectFile(file: string): Promise<Project | null> {
    const p = await readJson<unknown>(file);
    return looksLikeProject(p) ? p : null;
  }

  async list(): Promise<ProjectSummary[]> {
    const out: ProjectSummary[] = [];
    let names: string[] = [];
    try { names = await fs.promises.readdir(this.root); } catch { return out; }
    await Promise.all(names.filter(isSafeId).map(async (n) => {
      const dir = path.join(this.root, n);
      const p = await this.readProjectFile(path.join(dir, 'project.json')) ?? await this.newestSnapshot(n);
      if (p && p.id === n) out.push(await this.summary(dir, p));
    }));
    return out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  private async names(): Promise<string[]> {
    return (await this.list()).map((s) => s.name);
  }

  async create(init: CreateProjectInit): Promise<Project> {
    const i = init && typeof init === 'object' ? init : {};
    const project = createProject({
      name: typeof i.name === 'string' ? i.name : undefined,
      aspect: typeof i.aspect === 'string' ? i.aspect : undefined,
      width: typeof i.width === 'number' ? i.width : undefined,
      height: typeof i.height === 'number' ? i.height : undefined,
      fps: i.fps && typeof i.fps.num === 'number' && typeof i.fps.den === 'number' ? i.fps : getSettings().defaultFps,
      existingNames: await this.names(),
    });
    await fs.promises.mkdir(path.join(this.dir(project.id), 'media'), { recursive: true });
    await fs.promises.mkdir(path.join(this.dir(project.id), 'snapshots'), { recursive: true });
    await writeFileAtomic(this.file(project.id), JSON.stringify(project));
    return project;
  }

  async load(id: ID): Promise<Project> {
    check(id);
    if (!exists(this.dir(id))) throw new ToolError('ENOENT', 'project not found');
    let p = await this.readProjectFile(this.file(id));
    if (!p) {
      p = await this.newestSnapshot(id);
      if (!p) throw new ToolError('EINVALID', 'project.json is unreadable and no valid snapshot exists');
    }
    // W1's migrate (v(n) → current, repair + normalize). Loaded lazily so a broken import chain cannot stop startup.
    try {
      const m = await import('../../shared/model/migrate.ts');
      if (!m.isFutureVersion(p)) p = m.migrate(p);
    } catch (e) {
      console.warn('[projects] migrate failed; opening as stored:', (e as Error)?.message ?? e);
    }
    if (p.schemaVersion <= 1) await this.snapshot(id, p).catch(() => {});
    return p;
  }

  private async newestSnapshot(id: ID): Promise<Project | null> {
    for (const s of await this.snapshots(id).catch(() => [])) {
      const p = await this.readProjectFile(path.join(this.dir(id), 'snapshots', s.file));
      if (p) return p;
    }
    return null;
  }

  /** Serialized per project; a newer save supersedes one still queued. */
  save(project: Project, opts?: { snapshot?: boolean }): Promise<SaveResult> {
    if (!looksLikeProject(project)) return Promise.reject(new ToolError('EINVALID', 'not a project'));
    check(project.id);
    if (project.schemaVersion > 1) return Promise.reject(new ToolError('EINVALID', 'project is from a newer LinCut (read-only)'));
    const slot = this.slots.get(project.id) ?? { running: null, pending: null };
    this.slots.set(project.id, slot);
    return new Promise<SaveResult>((res, rej) => {
      if (slot.pending) {
        slot.pending.project = project;
        slot.pending.snapshot = slot.pending.snapshot || !!opts?.snapshot;
        slot.pending.waiters.push({ res, rej });
      } else {
        slot.pending = { project, snapshot: !!opts?.snapshot, waiters: [{ res, rej }] };
      }
      this.drain(project.id, slot);
    });
  }

  private drain(id: ID, slot: SaveSlot): void {
    if (slot.running || !slot.pending) return;
    const job = slot.pending;
    slot.pending = null;
    slot.running = (async () => {
      try {
        const r = await this.write(job.project, job.snapshot);
        for (const w of job.waiters) w.res(r);
      } catch (e) {
        for (const w of job.waiters) w.rej(e);
      }
    })().finally(() => {
      slot.running = null;
      if (slot.pending) this.drain(id, slot);
      else this.slots.delete(id);
    });
  }

  private async write(project: Project, snapshot: boolean): Promise<SaveResult> {
    const dir = this.dir(project.id);
    if (exists(path.join(this.trashRoot, project.id)) && !exists(dir)) throw new ToolError('EINVALID', 'project is in the trash');
    await fs.promises.mkdir(dir, { recursive: true });
    const modifiedAt = new Date().toISOString();
    const data = JSON.stringify({ ...project, modifiedAt });
    const bytes = await writeFileAtomic(this.file(project.id), data);
    if (snapshot) await this.snapshot(project.id, { ...project, modifiedAt });
    return { ok: true, modifiedAt, bytes };
  }

  private async snapshot(id: ID, p: Project): Promise<void> {
    const dir = path.join(this.dir(id), 'snapshots');
    await fs.promises.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await writeFileAtomic(path.join(dir, `project-${stamp}.json`), JSON.stringify(p, null, 2));
    const all = (await fs.promises.readdir(dir)).filter((n) => /^project-.*\.json$/.test(n)).sort().reverse();
    for (const old of all.slice(SNAPSHOT_KEEP)) await fs.promises.rm(path.join(dir, old), { force: true });
  }

  async rename(id: ID, name: string): Promise<void> {
    check(id);
    const n = String(name ?? '').trim().slice(0, 200);
    if (!n) throw new ToolError('EINVALID', 'name must not be empty');
    const p = await this.load(id);
    await this.save({ ...p, name: n });
  }

  private uniqueName(base: string, taken: string[]): string {
    const set = new Set(taken);
    const stem = base.replace(/ \(\d+\)$/, '');
    for (let i = 2; ; i++) {
      const n = `${stem} (${i})`;
      if (!set.has(n)) return n;
    }
  }

  async duplicate(id: ID): Promise<ProjectSummary> {
    check(id);
    const src = await this.load(id);
    const nid = newId();
    const dst = this.dir(nid);
    await fs.promises.cp(this.dir(id), dst, {
      recursive: true,
      filter: (s) => !s.includes(`${path.sep}snapshots`) && !/\.tmp-/.test(s),
    });
    const now = new Date().toISOString();
    const copy: Project = { ...src, id: nid, name: this.uniqueName(src.name, await this.names()), createdAt: now, modifiedAt: now };
    await fs.promises.mkdir(path.join(dst, 'snapshots'), { recursive: true });
    await writeFileAtomic(path.join(dst, 'project.json'), JSON.stringify(copy));
    return this.summary(dst, copy);
  }

  async trash(id: ID): Promise<void> {
    check(id);
    if (!exists(this.dir(id))) throw new ToolError('ENOENT', 'project not found');
    const dst = path.join(this.trashRoot, id);
    await fs.promises.rm(dst, { recursive: true, force: true });
    await fs.promises.mkdir(this.trashRoot, { recursive: true });
    await this.move(this.dir(id), dst);
    await writeFileAtomic(path.join(dst, 'trash.json'), JSON.stringify({ deletedAt: new Date().toISOString() }));
  }

  private async move(from: string, to: string): Promise<void> {
    try {
      await fs.promises.rename(from, to);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
      await fs.promises.cp(from, to, { recursive: true });
      await fs.promises.rm(from, { recursive: true, force: true });
    }
  }

  async listTrash(): Promise<TrashedProject[]> {
    const out: TrashedProject[] = [];
    let names: string[] = [];
    try { names = await fs.promises.readdir(this.trashRoot); } catch { return out; }
    await Promise.all(names.filter(isSafeId).map(async (n) => {
      const dir = path.join(this.trashRoot, n);
      const p = await this.readProjectFile(path.join(dir, 'project.json'));
      if (!p) return;
      const t = await readJson<{ deletedAt?: string }>(path.join(dir, 'trash.json'));
      const s = await this.summary(dir, p);
      out.push({ ...s, coverUrl: null, deletedAt: t?.deletedAt ?? p.modifiedAt });
    }));
    return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  async restore(id: ID): Promise<void> {
    check(id);
    const src = path.join(this.trashRoot, id);
    if (!exists(src)) throw new ToolError('ENOENT', 'not in trash');
    if (exists(this.dir(id))) throw new ToolError('EBUSY', 'a project with this id already exists');
    await fs.promises.rm(path.join(src, 'trash.json'), { force: true });
    await fs.promises.mkdir(this.root, { recursive: true });
    await this.move(src, this.dir(id));
  }

  async purge(id: ID): Promise<void> {
    check(id);
    await fs.promises.rm(path.join(this.trashRoot, id), { recursive: true, force: true });
  }

  /** Startup housekeeping: purge trash entries older than 30 days. */
  async purgeExpired(now = Date.now()): Promise<void> {
    for (const t of await this.listTrash()) {
      if (now - Date.parse(t.deletedAt) > TRASH_DAYS * 86_400_000) await this.purge(t.id).catch(() => {});
    }
  }

  async setCover(id: ID, jpeg: Uint8Array): Promise<void> {
    check(id);
    if (!(jpeg instanceof Uint8Array) || jpeg.byteLength < 4 || jpeg.byteLength > 16 * 1024 * 1024) throw new ToolError('EINVALID', 'cover must be a JPEG');
    if (!exists(this.dir(id))) throw new ToolError('ENOENT', 'project not found');
    await writeFileAtomic(path.join(this.dir(id), 'cover.jpg'), jpeg);
  }

  async snapshots(id: ID): Promise<{ file: string; at: string }[]> {
    check(id);
    let names: string[] = [];
    try { names = await fs.promises.readdir(path.join(this.dir(id), 'snapshots')); } catch { return []; }
    return names.filter((n) => /^project-.*\.json$/.test(n)).sort().reverse().map((file) => {
      const m = /^project-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.json$/.exec(file);
      const at = m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z` : file;
      return { file, at };
    });
  }

  async restoreSnapshot(id: ID, file: string): Promise<Project> {
    check(id);
    if (typeof file !== 'string' || !/^project-[\w-]+\.json$/.test(file)) throw new ToolError('EINVALID', 'invalid snapshot name');
    const p = await this.readProjectFile(path.join(this.dir(id), 'snapshots', file));
    if (!p) throw new ToolError('EINVALID', 'snapshot is unreadable');
    const restored = { ...p, id };
    await this.save(restored);
    return restored;
  }
}
