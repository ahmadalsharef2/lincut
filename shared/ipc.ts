// shared/ipc.ts — FROZEN. Owner W2.
import type { ID, Ticks, Rational, Project, MediaAsset } from './model/types.ts';

export type Unsub = () => void;

/* ───────── DTOs ───────── */
export interface AppInfo {
  version: string; electron: string; chrome: string; node: string;
  platform: string; ozone: 'wayland' | 'x11' | string; isPackaged: boolean; test: boolean;
  paths: { data: string; cache: string; config: string; projects: string };
}
export type EncoderId = 'h264_nvenc' | 'hevc_nvenc' | 'h264_vaapi' | 'hevc_vaapi' | 'libx264' | 'libx265';
export interface ToolInfo { path: string; version: string | null }
export interface Capabilities {
  ffmpeg: { path: string; version: string; ok: boolean; hwaccels: string[]; filters: string[] };
  ffprobe: { path: string; ok: boolean };
  encoders: Record<EncoderId, { available: boolean; reason: string | null }>; // 1-frame trial encode
  cudaDecode: boolean;
  vaapiDevice: string | null;      // e.g. /dev/dri/renderD128
  gpu: { nvidiaSmi: string | null };
  emojiFont: boolean;
  tools: { whisper: ToolInfo | null; piper: ToolInfo | null; espeak: ToolInfo | null; flite: boolean; aubio: ToolInfo | null }; // P1 consumers
}
export interface Settings {
  projectsDir: string;
  defaultImageSec: number; defaultTextSec: number; defaultTransitionSec: number; defaultFreezeSec: number;
  defaultFps: Rational;
  previewQuality: 'full' | 'half' | 'quarter';
  encoderPreference: 'auto' | 'hardware' | 'software';
  hwDecodeForJobs: boolean;        // -hwaccel cuda in transcode/export decode
  displayBackend: 'auto' | 'x11';  // restart required
  ffmpegPath: string | null; ffprobePath: string | null;
  lastExportDir: string | null;
  shortcuts: Record<string, string[]>;   // overrides by action id (P1 UI)
  uiScale: number;                 // 0.8..1.5
}
export interface ProjectSummary {
  id: ID; name: string; createdAt: string; modifiedAt: string;
  duration: Ticks; width: number; height: number; aspect: string;
  coverUrl: string | null;         // media://project/<id>/cover.jpg?v=<mtime>
  sizeBytes: number; missingMedia: number;
}
export interface TrashedProject extends ProjectSummary { deletedAt: string }
export interface CreateProjectInit { name?: string; aspect?: string; width?: number; height?: number; fps?: Rational }
export interface SaveResult { ok: true; modifiedAt: string; bytes: number }

export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';
export interface JobInfo {
  id: ID; type: 'transcode' | 'thumbs' | 'peaks' | 'stretch' | 'frame' | 'export' | 'ai';
  assetId: ID | null; label: string; status: JobStatus; progress: number; error: string | null;
}
export interface ThumbSheet {
  every: number;                   // seconds between thumbs (1 | 5 | 20); 0 = keyframe pass
  tileW: number; tileH: number; cols: number; rows: number; count: number;
  urls: string[];                  // media://cache/<fingerprint>/thumbs_…jpg
  approx: boolean;                 // true for the keyframe pass
}
export interface PeaksData { peaksPerSec: number; data: Int8Array /* min,max pairs */ }
export interface MediaDerived {
  assetId: ID; fingerprint: string;
  missing: boolean;
  preview: { source: 'original' | 'transcode'; status: JobStatus; progress: number;
             url: string | null; reason: string | null; error: string | null };
  thumbs: ThumbSheet[];            // available tiers
  peaks: { status: JobStatus; url: string | null } | null;
}
export interface ImportResult { path: string; asset: MediaAsset | null; error: { code: string; message: string } | null }
export interface FontFamily { family: string; styles: string[]; source: 'bundled' | 'system' }

export interface ExportRequest {
  project: Project;
  outputPath: string;
  container: 'mp4' | 'mov';
  codec: 'h264' | 'hevc';
  encoder: 'auto' | 'hardware' | 'software';
  resolution: 480 | 720 | 1080 | 1440 | 2160;
  fps: Rational;
  bitrate: { mode: 'lower' | 'recommended' | 'higher' } | { mode: 'custom'; kbps: number; rc: 'vbr' | 'cbr' };
  audio: { enabled: boolean; kbps: 128 | 192 | 256 | 320 };
  range: { start: Ticks; end: Ticks } | null;
}
export interface ExportProgress {
  jobId: ID;
  phase: 'preparing' | 'audio' | 'video' | 'finalizing' | 'done' | 'error' | 'cancelled';
  framesDone: number; framesTotal: number; fps: number; etaSec: number | null; progress: number; // 0..1 overall
  encoder: EncoderId | null; fellBackFrom: EncoderId | null;
  outputPath: string; width: number; height: number;
  error: { code: string; message: string; log: string } | null;
}
/** Main → export window payload. */
export interface ExportJob { jobId: ID; request: ExportRequest; ffmpeg: string; ffprobe: string; tmpDir: string;
  encoderChain: EncoderId[]; assets: Record<ID, { path: string; derivedReversed: string | null }>; cudaDecode: boolean }

/* ───────── API exposed as window.lincut ───────── */
export interface LinCutApi {
  app: {
    info(): Promise<AppInfo>;                                          // app:info
    capabilities(refresh?: boolean): Promise<Capabilities>;            // app:capabilities
    getSettings(): Promise<Settings>;                                  // app:get-settings
    setSettings(patch: Partial<Settings>): Promise<Settings>;          // app:set-settings
    openExternal(url: string): Promise<void>;                          // app:open-external (https only)
    showItemInFolder(path: string): Promise<void>;                     // app:show-item
    relaunch(): Promise<void>;                                         // app:relaunch
    quit(): void;                                                      // app:quit (send)
    onOpenProject(cb: (projectId: ID) => void): Unsub;                 // event app:open-project (file association / CLI)
  };
  win: {
    minimize(): void; toggleMaximize(): void; close(): void;           // win:minimize / win:toggle-maximize / win:close (send)
    isMaximized(): Promise<boolean>;                                   // win:is-maximized
    setFullScreen(on: boolean): void;                                  // win:set-fullscreen (send)
    setTitle(title: string): void;                                     // win:set-title (send)
    onMaximizedChange(cb: (maximized: boolean) => void): Unsub;        // event win:maximized
    onCloseRequested(cb: () => void): Unsub;                           // event win:close-requested (renderer flushes save, then calls close())
  };
  dialog: {
    openMedia(opts?: { multi?: boolean; directory?: boolean; kind?: 'any' | 'image' | 'audio' | 'video' | 'font' | 'lut' }): Promise<string[]>; // dialog:open-media
    chooseDirectory(defaultPath?: string): Promise<string | null>;    // dialog:choose-directory
    chooseExportPath(defaultName: string, ext: 'mp4' | 'mov' | 'gif' | 'mp3' | 'wav' | 'srt'): Promise<string | null>; // dialog:choose-export-path
  };
  projects: {
    list(): Promise<ProjectSummary[]>;                                 // projects:list
    create(init: CreateProjectInit): Promise<Project>;                 // projects:create
    load(id: ID): Promise<Project>;                                    // projects:load   (migrates; registers assets)
    save(project: Project, opts?: { snapshot?: boolean }): Promise<SaveResult>; // projects:save (atomic)
    rename(id: ID, name: string): Promise<void>;                       // projects:rename
    duplicate(id: ID): Promise<ProjectSummary>;                        // projects:duplicate
    trash(id: ID): Promise<void>;                                      // projects:trash
    listTrash(): Promise<TrashedProject[]>;                            // projects:list-trash
    restore(id: ID): Promise<void>;                                    // projects:restore
    purge(id: ID): Promise<void>;                                      // projects:purge
    setCover(id: ID, jpeg: Uint8Array): Promise<void>;                 // projects:set-cover (≤ 640 px wide JPEG)
    snapshots(id: ID): Promise<{ file: string; at: string }[]>;        // projects:snapshots
    restoreSnapshot(id: ID, file: string): Promise<Project>;           // projects:restore-snapshot
  };
  media: {
    pathForFile(file: File): string;                                   // preload-only (webUtils.getPathForFile), synchronous
    import(projectId: ID, paths: string[]): Promise<ImportResult[]>;  // media:import
    register(projectId: ID, assets: MediaAsset[]): Promise<MediaDerived[]>; // media:register (on project open)
    relink(projectId: ID, assetId: ID, newPath: string): Promise<MediaAsset>; // media:relink (fingerprint must match unless force)
    derived(assetIds: ID[]): Promise<MediaDerived[]>;                  // media:derived
    requestTranscode(assetId: ID, reason: string): Promise<void>;      // media:request-transcode
    peaks(assetId: ID): Promise<PeaksData>;                            // media:peaks
    stretchedAudio(assetId: ID, rate: number): Promise<{ url: string | null; jobId: ID | null }>; // media:stretched-audio
    extractFrame(projectId: ID, assetId: ID, at: Ticks): Promise<MediaAsset>; // media:extract-frame (generated image asset)
    listFonts(): Promise<FontFamily[]>;                                // media:list-fonts
    onDerived(cb: (d: MediaDerived) => void): Unsub;                   // event media:derived
  };
  jobs: {
    list(): Promise<JobInfo[]>;                                        // jobs:list
    cancel(jobId: ID): Promise<void>;                                  // jobs:cancel
    onUpdate(cb: (j: JobInfo) => void): Unsub;                         // event jobs:update
  };
  export: {
    start(req: ExportRequest): Promise<{ jobId: ID }>;                 // export:start (EBUSY if one is running)
    cancel(jobId: ID): Promise<void>;                                  // export:cancel
    onProgress(cb: (p: ExportProgress) => void): Unsub;                // event export:progress
  };
}

/* ───────── export window ↔ main (export window has nodeIntegration; uses ipcRenderer directly) ───────── */
// exportwin:ready      (win→main, invoke)   → ExportJob
// exportwin:progress   (win→main, send)     ExportProgress
// exportwin:done       (win→main, send)     { jobId, outputPath }
// exportwin:error      (win→main, send)     { jobId, code, message, log }
// exportwin:cancel     (main→win, send)     { jobId }

/* ───────── media:// URL scheme (main protocols.ts) ───────── */
// media://asset/<assetId>/original              original file (allowlisted)
// media://asset/<assetId>/preview               original if previewSafe else cache preview.mp4
// media://asset/<assetId>/stretched/<rate>      stretched audio
// media://cache/<fingerprint>/<file>            thumbs/peaks (cache dir only)
// media://project/<projectId>/<relpath>         cover.jpg, media/* (project dir only)
// All responses: Accept-Ranges, correct 206/416, Access-Control-Allow-Origin: *, Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges

declare global { interface Window { lincut: LinCutApi } }
