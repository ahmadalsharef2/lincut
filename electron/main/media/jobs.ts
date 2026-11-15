// JobQueue (SPEC §10.2): pooled concurrency, priorities, SIGTERM cancel via AbortSignal, update events.
import { newId } from '../../../shared/model/ids.ts';
import type { ID } from '../../../shared/model/types.ts';
import type { JobInfo } from '../../../shared/ipc.ts';

export type JobPool = 'gpu' | 'cpu';
const POOL_LIMIT: Record<JobPool, number> = { gpu: 2, cpu: 6 };

export interface JobContext {
  signal: AbortSignal;
  progress(p: number): void;
  info: JobInfo;
}

interface Entry {
  info: JobInfo;
  pool: JobPool;
  priority: number;
  seq: number;
  run: (ctx: JobContext) => Promise<void>;
  ctrl: AbortController;
  done: Promise<void>;
  resolve: () => void;
  reject: (e: unknown) => void;
}

export interface EnqueueOptions {
  type: JobInfo['type'];
  assetId: ID | null;
  label: string;
  pool?: JobPool;
  priority?: number;
  run: (ctx: JobContext) => Promise<void>;
}

export class JobQueue {
  private entries = new Map<ID, Entry>();
  private running: Record<JobPool, number> = { gpu: 0, cpu: 0 };
  private seq = 0;
  private listeners = new Set<(j: JobInfo) => void>();
  private gpuPaused = false;

  onUpdate(cb: (j: JobInfo) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  list(): JobInfo[] {
    return [...this.entries.values()].map((e) => ({ ...e.info }));
  }

  get(id: ID): JobInfo | null {
    const e = this.entries.get(id);
    return e ? { ...e.info } : null;
  }

  /** Pause GPU jobs while an export holds NVENC sessions. */
  setGpuPaused(paused: boolean): void {
    this.gpuPaused = paused;
    if (!paused) this.pump();
  }

  enqueue(o: EnqueueOptions): { id: ID; done: Promise<void> } {
    const id = newId();
    let resolve!: () => void;
    let reject!: (e: unknown) => void;
    const done = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
    done.catch(() => { /* observed by callers that care */ });
    const e: Entry = {
      info: { id, type: o.type, assetId: o.assetId, label: o.label, status: 'queued', progress: 0, error: null },
      pool: o.pool ?? 'cpu', priority: o.priority ?? 0, seq: this.seq++, run: o.run,
      ctrl: new AbortController(), done, resolve, reject,
    };
    this.entries.set(id, e);
    this.emit(e);
    queueMicrotask(() => this.pump());
    return { id, done };
  }

  /** Report an already-satisfied result (cache hit) as an instantly done job. */
  doneInstantly(type: JobInfo['type'], assetId: ID | null, label: string): ID {
    const id = newId();
    const e: Entry = {
      info: { id, type, assetId, label, status: 'done', progress: 1, error: null },
      pool: 'cpu', priority: 0, seq: this.seq++, run: async () => {}, ctrl: new AbortController(),
      done: Promise.resolve(), resolve: () => {}, reject: () => {},
    };
    this.entries.set(id, e);
    this.emit(e);
    this.prune();
    return id;
  }

  cancel(id: ID): void {
    const e = this.entries.get(id);
    if (!e) return;
    if (e.info.status === 'queued') {
      e.info.status = 'cancelled';
      e.info.error = 'cancelled';
      this.emit(e);
      e.reject(Object.assign(new Error('cancelled'), { code: 'ECANCELLED' }));
    } else if (e.info.status === 'running') {
      e.ctrl.abort();
    }
  }

  /** App shutdown: abort running children (SIGTERM) and drop the queue. */
  cancelAll(): void {
    for (const e of this.entries.values()) if (e.info.status === 'queued' || e.info.status === 'running') this.cancel(e.info.id);
  }

  cancelForAsset(assetId: ID): void {
    for (const e of this.entries.values()) if (e.info.assetId === assetId) this.cancel(e.info.id);
  }

  private emit(e: Entry): void {
    const snapshot = { ...e.info };
    for (const l of this.listeners) {
      try { l(snapshot); } catch { /* listener errors must not break the queue */ }
    }
  }

  private pump(): void {
    for (const pool of ['gpu', 'cpu'] as JobPool[]) {
      if (pool === 'gpu' && this.gpuPaused) continue;
      while (this.running[pool] < POOL_LIMIT[pool]) {
        let next: Entry | null = null;
        for (const e of this.entries.values()) {
          if (e.pool !== pool || e.info.status !== 'queued') continue;
          if (!next || e.priority > next.priority || (e.priority === next.priority && e.seq < next.seq)) next = e;
        }
        if (!next) break;
        this.start(next);
      }
    }
  }

  private start(e: Entry): void {
    this.running[e.pool]++;
    e.info.status = 'running';
    this.emit(e);
    const ctx: JobContext = {
      signal: e.ctrl.signal,
      info: e.info,
      progress: (p) => {
        const v = Math.max(0, Math.min(1, p));
        if (Math.abs(v - e.info.progress) < 0.005 && v < 1) return;
        e.info.progress = v;
        this.emit(e);
      },
    };
    e.run(ctx).then(() => {
      e.info.status = 'done';
      e.info.progress = 1;
      this.emit(e);
      e.resolve();
    }, (err: unknown) => {
      const cancelled = e.ctrl.signal.aborted || (err as { code?: string })?.code === 'ECANCELLED';
      e.info.status = cancelled ? 'cancelled' : 'error';
      e.info.error = cancelled ? 'cancelled' : String((err as Error)?.message ?? err);
      this.emit(e);
      e.reject(err);
    }).finally(() => {
      this.running[e.pool]--;
      this.prune();
      this.pump();
    });
  }

  /** Keep finished jobs for a while so `jobs:list` can show them; drop the oldest beyond 200. */
  private prune(): void {
    const finished = [...this.entries.values()].filter((e) => e.info.status !== 'queued' && e.info.status !== 'running');
    if (finished.length <= 200) return;
    finished.sort((a, b) => a.seq - b.seq);
    for (const e of finished.slice(0, finished.length - 200)) this.entries.delete(e.info.id);
  }
}
