# LinCut build spec (v1)

LinCut is an **original** desktop video editor for Linux in the same class as CapCut. It has a magnetic main track, overlay layers, text, stickers, filters, effects, transitions and keyframes, and exports with NVENC.

The supporting detail lives in [`RESEARCH.md`](./RESEARCH.md): exact ffmpeg commands, measured numbers, GLSL code and CapCut behaviour. Section references like "R§12.4" point there.

**Status:** frozen for implementation (revision 2, after the pre-M0 completeness and architecture review; §18 lists every change and the measurements behind them). Contracts marked **FROZEN** may change only with architect sign-off, recorded in `docs/CHANGES.md`.

**Branding rule:** never use CapCut's name, logo, icons, colours, preset names, assets, fonts or music. LinCut has its own name, palette, icons (Lucide), preset names and assets (original, CC0 or OFL only).

**Target:**

| Item | Version |
|---|---|
| OS | Zorin OS 18 (Ubuntu 24.04), Wayland, NVIDIA RTX 3060, 12 cores |
| Electron | 45.3.x (Chromium 156, Node 24) |
| Node (repo) | 22 |
| Frontend | React 19, Zustand 5, immer 11, Vite 8, TypeScript 7 |
| Media | system ffmpeg/ffprobe 6.1 (a bundled BtbN build for packaging) |

## Contents
1. [Product scope and feature tiers](#1-product-scope-and-feature-tiers)
2. [Architecture](#2-architecture)
3. [Directory layout](#3-directory-layout)
4. [Workstreams and file ownership](#4-workstreams-and-file-ownership)
5. [Canonical data model (FROZEN)](#5-canonical-data-model-frozen)
6. [Editing semantics and commands](#6-editing-semantics-and-commands)
7. [Render plan and compositor contracts (FROZEN)](#7-render-plan-and-compositor-contracts-frozen)
8. [Preview strategy](#8-preview-strategy)
9. [Export strategy](#9-export-strategy)
10. [Media pipeline and caches](#10-media-pipeline-and-caches)
11. [IPC API surface (FROZEN)](#11-ipc-api-surface-frozen)
12. [Persistence](#12-persistence)
13. [UI layout spec](#13-ui-layout-spec)
14. [Keyboard shortcut map](#14-keyboard-shortcut-map)
15. [P0 content catalog](#15-p0-content-catalog)
16. [Acceptance tests (P0)](#16-acceptance-tests-p0)
17. [Risks and mitigations](#17-risks-and-mitigations)
18. [Revision notes](#18-revision-notes)

---

## 1. Product scope and feature tiers

Everything runs **offline**. AI features are optional and detected at runtime: they turn on when a tool or model is present.

### P0: must work in v1

| ID | Feature | Notes |
|---|---|---|
| F01 | **Home screen** | "Create project" (with 16:9 / 9:16 / 1:1 quick starts); project grid/list with cover, name, duration, resolution and modified time; search; sort; open; rename; duplicate; show in folder; move to Trash (restore or purge; auto-purge after 30 days) |
| F02 | **Project save/load + autosave** | JSON project folder; autosave 2 s after the last change (and at least every 10 s during continuous edits); atomic writes; rolling snapshots; Ctrl+S; schema version + migrations; clean recovery after a crash |
| F03 | **Import** | File dialog (Ctrl+I), drag-and-drop from the file manager onto the asset panel or timeline, and folders (recursive, by extension). ffprobe metadata. Asset grid with thumbnail, duration badge and "Added" badge. Type filter. Missing-media banner and relink |
| F04 | **Edit-friendly preview copies** | Automatic background transcode for media Chromium cannot decode or seek well: HEVC, ProRes, DNxHD, MPEG-4 Part 2, VFR, >1080p, 10-bit, long GOP, interlaced, HDR, content-trimming MP4 edit lists or Matroska without Cues. Copies are video-only; audio Chromium cannot decode gets a derived WAV. The clip is usable at once: while the copy is made it previews from the original when Chromium can decode it (only long-GOP, >1080p or VFR), otherwise it shows a placeholder with a progress overlay. HDR (PQ/HLG, e.g. iPhone footage) is tone-mapped to SDR by the same filter chain in the copy and in export. Export always reads the originals |
| F05 | **Track model** | Magnetic main track; unlimited overlay video tracks; text, sticker, effect, filter and adjustment tracks; audio tracks. Tracks are created by drop and empty tracks are removed automatically. Per-track lock, hide and mute |
| F06 | **Drag-and-drop editing** | Asset → timeline (ghost preview, insert on the main track, new track above/below); "+" on an asset card adds at the playhead; move clips within and across tracks; drop an effect or filter onto a clip to apply it to that clip only |
| F07 | **Clip operations** | Split (Ctrl+B, blade tool B, split all Ctrl+Shift+B); trim by edge handles; delete; ripple delete; delete left/right of the playhead (Q/W); duplicate (Ctrl+D); copy/cut/paste |
| F08 | **Magnet, snapping, linkage** | Main-track magnet (P), auto snapping (N, 8 px; hold Alt to suspend), linkage (`) |
| F09 | **Undo/redo** | Ctrl+Z / Ctrl+Shift+Z (and Ctrl+Y); one step per gesture; 200-step history |
| F10 | **Timeline navigation** | Ruler scrub; playhead; zoom (Ctrl+wheel, Ctrl+=/−, slider, Shift+Z fit); horizontal and vertical scroll; follow the playhead during playback; filmstrips and waveforms |
| F11 | **Preview playback with A/V sync** | Play/pause (Space), frame step (←/→), jump ±5 frames (Shift+←/→), Home/End, previous/next cut (↑/↓), shuttle J/K/L, quality (Full/½/¼), full screen (Ctrl+Shift+F). The audio clock is master; drift ≤ 1 frame. A per-machine **A/V offset** setting (±500 ms) compensates Bluetooth/HDMI output latency |
| F12 | **Transform** | Position, scale (uniform plus stretch X/Y), rotation, opacity, crop (dialog with ratio presets), flip H/V, rotate 90°. On-canvas gizmo with centre and edge snap guides |
| F13 | **Keyframes** | Diamond buttons on every animatable property; prev/next keyframe; keyframe diamonds on timeline clips (click to seek, drag to retime); easing per keyframe: Linear, Ease in, Ease out, Ease in-out, Hold. Auto-key when a property already has keys |
| F14 | **Speed** | Constant 0.1×–100× with a linked duration field and "Preserve pitch" |
| F15 | **Audio basics** | Volume −60…+20 dB (keyframeable), fade in/out, clip mute, track mute, waveforms, a volume line on audio clips |
| F16 | **Text** | Add text (T, or the Text tab); edit in the inspector or inline on canvas (double-click). Font family (bundled + system, with a missing-font banner), weight, size, italic, underline, strikethrough, case, colour + opacity, letter spacing, line height, alignment, wrap width. Stroke; background box (colour, opacity, radius, padding); shadow (colour, opacity, blur, distance, angle). In/Out/Loop animations (catalog §15.4). Arabic/RTL and other complex scripts shape correctly, including inside per-unit animations |
| F17 | **Stickers (emoji)** | Emoji picker (about 300 curated emoji in 9 categories, plus search) drawn with the bundled Noto Color Emoji (COLRv1, §10.6); transform/opacity/blend/keyframes; In/Out/Loop animations |
| F18 | **Filters** | 27 original presets (§15.1). Apply per clip, or as a filter clip on a filter track (adjustment-layer scope). Intensity 0–100, keyframeable |
| F19 | **Color adjust** | Basic panel: exposure, brightness, contrast, saturation, vibrance, temperature, tint, hue, highlights, shadows, whites, blacks, fade, vignette, grain, sharpen. Per clip, or as an adjustment clip. Every slider is keyframeable |
| F20 | **Effects** | 25 shader effects (§15.2) with 0–100 parameters. Per clip (stackable, ordered) or as an effect clip (scope: everything below) |
| F21 | **Transitions** | 36 transitions (§15.3), dropped onto a cut between adjacent clips on the same video track. Duration 0.1–5 s (capped by the neighbouring clips), easing, Apply to all |
| F22 | **Masks** | Linear, mirror, circle, rectangle, heart, star. Centre, size, rotation, feather, round corners, invert. On-canvas handles; keyframeable |
| F23 | **Blend modes** | Normal, Darken, Multiply, Color burn, Linear burn, Lighten, Screen, Color dodge, Add, Overlay, Soft light, Hard light, Difference, Exclusion, each with opacity |
| F24 | **Chroma key** | Eyedropper on the preview, similarity, smoothness (edge feather) and spill suppression; keyframeable |
| F25 | **Canvas** | Aspect presets (Original, 16:9, 9:16, 1:1, 4:3, 3:4, 4:5, 21:9, 2.35:1, 2:1, 1.85:1, Custom). "Adapted" follows the first clip. Background: colour, blur (4 levels) or image, set **per main-track clip** with **Apply to all**; the project default covers clips without an override and main-track gaps |
| F26 | **Export** | MP4 or MOV; H.264 or HEVC. Resolution 480p/720p/1080p/1440p/2160p (short side, follows orientation); fps 23.976/24/25/29.97/30/50/59.94/60, defaulting to the project fps; bit rate Lower/Recommended/Higher/Custom (kbps, VBR/CBR); AAC 192k. Encoder chain NVENC → VAAPI → libx264/libx265 with automatic fallback, skipping encoders whose size limits the output exceeds (§9.3). Progress, ETA, cancel, Open folder |
| F27 | **Core shortcuts** | The set marked P0 in §14; disabled while a text field has focus |
| F28 | **App shell** | Frameless window with our own title bar; resizable panes; settings dialog (defaults, performance, cache, encoders); diagnostics page (GPU, ffmpeg capabilities) |

### P1: next, after P0 is stable

| Area | Features |
|---|---|
| Captions | Auto captions with **whisper.cpp** (`whisper-cli`) when present (GPU or CPU build); caption track and transcript list with find/replace and batch styling ("Apply to all"); SRT import/export; word-level karaoke and keyword highlight (model already in v1: `TextClip.words`, `TextClip.runs`) |
| TTS | **Piper** (binary or `python -m piper`), or **espeak-ng**, or **ffmpeg flite** (whichever is present); inserts an audio clip |
| Audio | **Remove silences** (silencedetect + margin logic, preview list, undoable); **noise reduction** (afftdn/arnndn presets); **enhance voice** (highpass + de-esser + compressor + EQ); normalize loudness (two-pass loudnorm, −14 LUFS); **voice changer** (8 presets, R§11.7); **auto ducking** (writes volume keyframes on music under voice clips); audio crossfade under transitions; voiceover recording; an **audio stream picker** for multi-track recordings (OBS). All processing is rendered by ffmpeg into derived files that preview and export both play (D20) |
| Beats | **Beat markers**: auto (web-audio-beat-detector) and manual; snapping to beats |
| Clip tools | **Freeze frame** (Shift+F, 3 s); **reverse** (Shift+R, derived reversed media); **extract audio** (Ctrl+Shift+S); replace clip; enable/disable clip (V); group/ungroup (Ctrl+G / Ctrl+Shift+G); move to main track; link/unlink; split scenes (ffmpeg `scdet`); show in media |
| Source preview | Double-click an asset to play it alone in the player; I/O mark a sub-range; dragging or "+" inserts only that range (`insertMediaClip` already takes `sourceIn/sourceOut`; `previewEngine.previewSource`) |
| Proxies | **Proxy mode** controls: force proxies for all media, proxy resolution 540/720, cache manager |
| Media | HEIC/HEIF photos through `heif-convert` (libheif) when present; animated GIF/WebP/APNG and **alpha video** (VP9 alpha, ProRes 4444, QTRLE) through a separate alpha-matte stream (`SourceTexture.alpha`, §7.3) |
| Text and stickers | Font import (TTF/OTF/WOFF2 as project assets of kind `font`); justify alignment; rich-text runs (per-word colour/weight); save a text style as a preset; a bundled original sticker pack (shapes, arrows, badges as SVG/PNG; `StickerSource.kind = 'catalog'`) |
| Export | **GIF export**; audio-only export (MP3/WAV/AAC/FLAC); in/out range export; export selected clips |
| Navigation | **Full shortcut set** with rebinding UI; markers (M…); preview axis (S); in/out points (I/O, stored in `editor.range`); click the timecode to type a time |
| Colour and animation | Video in/out/combo animations; LUT (.cube) import; HSL; curves; colour wheels; clarity; Apply to all and save-as-preset for Adjust; keyframe graph editor (Alt+K, Bézier); text glow |
| Home and projects | Drop files on Home ("Import media to new project"); restore from a snapshot; multi-select manage mode; project package export/import (`.lincut` zip with media) and opening a project folder from the command line |
| Misc | Cover editor; copy/paste attributes; render queue |

### P2: later

- Background removal: MediaPipe selfie segmentation live, plus an MODNet HQ bake (both use the alpha-matte stream of P1 alpha video).
- Stabilization (vidstab two-pass); deflicker and video denoise (hqdn3d/nlmeans), baked as derived media like reverse.
- Auto reframe (FaceDetector + One-Euro smoothing → keyframes).
- Speed curves (presets plus a custom curve).
- Smooth slow-mo (minterpolate, or the RIFE plugin).
- Compound clips; motion tracking for text and stickers; curved text; vertical text; text templates; project templates (our own).
- Body effects; retouch; vocal isolation (Demucs); enhance/upscale (Real-ESRGAN).
- Transcript-based editing (delete words to cut, filler-word removal); bilingual captions (local translation model); auto lyrics.
- AutoCut (beat-synced auto edit); long video → shorts (local LLM, optional).
- Auto adjust and colour match (histogram statistics); pen/custom masks; cutout stroke and glow.
- A bundled CC0 stock library (backgrounds, overlays, sound effects).
- OTIO export and import; HDR (HLG/PQ) export; AV1, ProRes and WebM export; plugin API; UI localization.

### Out of scope
Cloud sync or spaces, generative AI video/images/stickers, AI writer and natural-language editing (EditPilot, script to video), voice characters/cloning and speech to song, relight, licensed music or stock libraries from online services, GIPHY, copyright check, social upload, avatars, dubbing or lip sync, CapCut draft import, and Premiere/Final Cut project import (OTIO in P2 covers interchange).

---

## 2. Architecture

### 2.1 Decisions

| # | Decision | Why |
|---|---|---|
| D1 | **Preview decode uses WebCodecs via mediabunny** in a Worker, never `<video>` elements | Frame-exact `getSample(t)`, deterministic timestamps, one decoder per asset. `<video>` seeks are inexact, each element has its own drifting clock, and HEVC/ProRes fail silently with 0×0 (R§6.3, R§8) |
| D2 | **Preview files are "preview-safe" originals or edit-friendly transcodes** (H.264, 8-bit 4:2:0, CFR, short GOP, AAC) | Chromium on this machine has software decode only, no HEVC and no ProRes. Short GOP gives 3–6 ms seeks (R§6.4) |
| D3 | **One compositor (WebGL2) in shared code**, used by both preview and export | Identical pixels for effects, text and transitions. Prevents the "two engines" problem OpenCut hit (R§5.1) |
| D4 | **YUV→RGB conversion happens in our shader in both paths.** Preview copies decoded `VideoFrame` planes (I420/NV12) with `copyTo`. Export receives `yuv420p` from ffmpeg. The matrix and range come from one resolved value each: `VideoInfo.effectiveColor` for originals (resolved once at import) and `MediaDerived.preview.color` for preview copies, which the transcode converts to BT.709 limited range | Same matrix and range in both, so the golden-frame PSNR test is meaningful (R§10 Color). Nobody reads `VideoFrame.colorSpace` or re-derives "unknown" in a second place |
| D5 | **The audio clock is master**: an `AudioContext`, with `AudioBufferSourceNode`s scheduled from mediabunny `AudioBufferSink`. Media time comes from `ctx.getOutputTimestamp()`, interpolated to the rAF time; `performance.now()` is used only for that interpolation and for the degraded clock when the context is not running (§8.3) | Never two clocks (OpenCut's drift bug). `currentTime` alone advances in audio-callback steps (several ms on PipeWire), which jitters the shown frame. There is no SharedArrayBuffer/COOP in v1; an AudioWorklet mixer comes in P1 if needed |
| D6 | **Export runs in a hidden, Node-enabled `BrowserWindow`** (`export.html`). It spawns ffmpeg decoders and the encoder **directly** and renders on an `OffscreenCanvas` | Zero pixel IPC: invoke tops out at 36 fps for 1080p RGBA (R§6.5). An export crash cannot take down the editor |
| D7 | **Export readback is YUV420p packed in the final shader pass**, through triple-buffered PBOs, into ffmpeg `-f rawvideo -pix_fmt yuv420p` stdin with drain-aware writes | 2.67× less bandwidth and no swscale; NVENC encodes yuv420p at 266 fps (R§6.5) |
| D8 | **Export audio is a JS mixer** over per-clip ffmpeg `f32le` decodes, using the **same gain functions as preview**. It writes a temp `.f32` that the encoder muxes | Exact gain/fade/keyframe parity with no huge `volume=` expressions. Audio is fast, so it runs before video |
| D9 | **Text is Canvas2D**, laid out and rasterized by shared code in both windows (same Chromium, same fonts). Layout (line breaks, unit boxes) is computed once at the canvas reference scale and reused at every output scale. Rasterization uses CPU canvases (`willReadFrequently: true`, `textRendering: 'geometricPrecision'`). Bundled and imported fonts are registered under namespaced family names (§10.6) | HarfBuzz shaping, emoji, RTL (R§10 Text). Parity is **not** automatic: wrapping at a different pixel size, a GPU-vs-CPU rasterizer, or a same-named system font can each change the result |
| D10 | **Time is integer flicks** (705,600,000 ticks/s) | Exact for every fps preset and for 44.1/48 kHz (R§9) |
| D11 | **Normalized store** (Zustand + immer patches), **pure commands** in `shared/commands`, and invariants restored after every command | Testable in Node; undo by patches; parallel work against one contract |
| D12 | Build: **keep the repo's esbuild (main/preload) + Vite (renderer) setup**, adding `export.html` as a second Vite page | It already works; no migration risk (R§13.1) |
| D13 | **Editor window is sandboxed** (`sandbox: true`, `contextIsolation: true`). The preload is CJS and has no Buffer | Electron 45 security defaults (R§6.1). The repo currently has `sandbox:false`; W2 flips it |
| D14 | **Wayland native** (Electron's default). Drop `ozone-platform-hint`; offer an X11 fallback toggle | R§6.7 |
| D15 | **Erasable-syntax TS** in `shared/**` and `tests/**`: no `enum`, `namespace` or parameter properties; use `import type`; import local files with explicit `.ts` extensions (`erasableSyntaxOnly` in tsconfig) | The same files are bundled by esbuild (main), Vite (both renderer pages and the worker) and **Vitest** (`npm test` = `vitest run`, already configured in the repo), and Node scripts can type-strip them |
| D16 | **The main process event loop stays free.** It serves every `media://` byte the preview decodes, so CPU-heavy work (peaks reduction, fingerprints, project JSON) runs in a `worker_threads` worker (`electron/main/workers/cpu.ts`) or in the renderer, and projects cross IPC as JSON strings | A 30 ms stall in main delays Range responses and starves the decoders. Budget: event-loop lag p99 ≤ 10 ms (T-MAINLAG) |
| D17 | **One conform chain.** `conformFilters(asset, target)` in `shared/ffmpeg-args/media.ts` produces the deinterlace, HDR tone map and colour handling for both preview copies and export decoders, and both conform VFR to the same `conformFps` grid | Preview and export cannot drift apart filter by filter (v1 of this spec deinterlaced and tone-mapped only the preview copy) |
| D18 | **Frame choice is by conform-grid index.** `sourceFrameIndex(asset, s)` (W1) maps source time to a frame index; the render plan carries it; preview fetches the sample at the slot mid-point; export decoders run with `-copyts`, seek half a slot early and pin the `fps` grid to the stream start (§6.1, §9.4) | "Largest PTS ≤ t" plus positional counting after `-ss` is off by one frame whenever the source time falls inside a frame, and by N frames when the video stream starts after the container (measured, §18.1) |
| D19 | **Audio channel mapping is explicit** in every ffmpeg audio path (`pan` matrices equal to Web Audio's speaker up/down-mix rules, `shared/render/plan/channels.ts`) | ffmpeg's automatic mono→stereo upmix is −3 dB per channel and Web Audio's is unity (measured); the main test fixture is mono |
| D20 | **Audio processing that Web Audio cannot reproduce is rendered by ffmpeg into derived WAV files** (time stretch now; denoise, enhance, voice FX and normalize in P1), and preview and export both use them | Re-implementing ffmpeg filters in Web Audio guarantees audible differences; WAV has no codec priming to compensate |

### 2.2 Process model

```
┌───────────────────────────── main process (Node ESM, electron/main) ─────────────────────────────┐
│ app lifecycle · windows · protocols app:// media:// · IPC router (sender-validated) · settings     │
│ ProjectRepository (fs, atomic) · MediaService (JobQueue → ffprobe/ffmpeg children) · Capabilities  │
│ ExportHost (spawns hidden export window, relays progress) · fonts (fc-list)                       │
└──────────▲───────────────────────────────────────────────▲───────────────────────────────────────┘
           │ ipcRenderer.invoke / events (small JSON only)   │ ipc (job, progress) — no pixels
┌──────────┴────────── editor renderer (sandboxed) ────────┐ ┌┴──────── export renderer (hidden, Node) ─────────┐
│ preload: window.lincut (contextBridge, CJS)              │ │ export.html → ExportRunner                       │
│ React UI · Zustand store (project/editor/playhead/media) │ │  child_process: ffmpeg video decoders (yuv420p)  │
│ PreviewEngine:                                            │ │                 ffmpeg audio decoders (f32le)    │
│   decode.worker (mediabunny, VideoFrame.copyTo → planes) │ │                 ffmpeg encoder (stdin rawvideo)  │
│   Compositor (shared WebGL2) on <canvas>                  │ │  OffscreenCanvas WebGL2 Compositor (shared)     │
│   AudioEngine (AudioContext master clock)                 │ │  PBO YUV readback → encoder.stdin (drain)        │
│ media:// fetch (Range) for mediabunny UrlSource          │ │  JS audio mixer → temp .f32                       │
└───────────────────────────────────────────────────────────┘ └──────────────────────────────────────────────────┘
```

- **Editor window:** `BrowserWindow({ frame: false, titleBarStyle: 'hidden', width: 1600, height: 960, minWidth: 1100, minHeight: 680, backgroundColor: '#0F1013', webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false, webgl: true, backgroundThrottling: true } })`. It loads `http://localhost:5199/` in dev and `app://ui/index.html` in production.
  - Call `Menu.setApplicationMenu(null)` before creating any window. Electron's default menu binds Ctrl+W (close window), Ctrl+R (reload) and Ctrl+= / Ctrl+− (page zoom), which would beat Back-to-Home, the Speed tab and timeline zoom (§14). DevTools opens with F12 in dev builds only.
  - `webContents.setVisualZoomLevelLimits(1, 1)` disables pinch zoom. UI scale goes only through `settings.uiScale`.
  - `app.requestSingleInstanceLock()`: a second launch forwards its arguments to the first instance (`app:open-project`) and exits, so two processes never write the same project or cache.
- **Repo state at M0:** the scaffold has `electron/main.ts` and `electron/preload.ts` (bundled by `scripts/build-electron.mjs` to `dist-electron/main.js` and `dist-electron/preload.cjs`), `sandbox: false`, an `ozone-platform-hint` switch and `loadFile(dist/index.html)`. W2 moves them to `electron/main/index.ts` and `electron/preload/index.ts`, updates the esbuild entry points (output names unchanged, so `package.json#main` stays), and applies D13, D14 and the `app://` loader.
- **Logs:** main writes `$XDG_STATE_HOME/lincut/logs/main.log` (rotating, 5 × 2 MB). Renderers log through `app.log`. Every ffmpeg failure records its argument list and the last 64 KB of stderr. The diagnostics "Copy report" includes the log tail.
- **Export window:** `BrowserWindow({ show: false, width: 64, height: 64, webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false, backgroundThrottling: false } })`. It loads `…/export.html?job=<id>`.
  - It may only load our bundled page: `will-navigate` is blocked and window opening is denied.
  - Node modules are reached through `window.require` (`src/export-window/node.ts`) so that Vite does not try to bundle them.
- **ffmpeg binaries:** resolved in this order: setting → `LINCUT_FFMPEG`/`LINCUT_FFPROBE` env → `process.resourcesPath/ffmpeg/{ffmpeg,ffprobe}` (packaged) → `/usr/bin/{ffmpeg,ffprobe}`. The export window gets the resolved paths in its job payload.
- **Environment overrides** (used by tests):

| Variable | Effect |
|---|---|
| `LINCUT_DATA_DIR` | data directory |
| `LINCUT_CACHE_DIR` | cache directory |
| `LINCUT_CONFIG_DIR` | config directory |
| `LINCUT_STATE_DIR` | state directory (logs) |
| `LINCUT_TEST=1` | exposes `window.__lincutTest` and bypasses native dialogs through `__lincutTest.setNextDialogResult` |

  Every launcher must strip `ELECTRON_RUN_AS_NODE`.

### 2.3 Data flow summary
1. **Import:** the renderer calls `media.import(paths)`. Main runs ffprobe, fingerprints the file, registers it on the allowlist, returns a `MediaAsset`, and queues derived jobs (preview transcode if needed, thumbnails, peaks) with `media:derived` events. The renderer adds the asset to the project (an undoable command).
2. **Edit:** UI gestures call `projectStore.apply(command)`. immer patches go onto the history stack. Autosave is debounced through `projects.save`.
3. **Preview:** each rAF, the engine computes `t` from the audio clock, then `buildFramePlan(project, t, 'preview')`, then fetches the frames the plan needs from the worker, then `compositor.render(plan, previewSources)`.
4. **Export:** the renderer calls `export.start(request with a project snapshot)`. Main spawns the export window. The runner mixes audio, then for each frame n builds the plan, decodes, renders, reads back and writes. Progress events flow to main and then to the editor.

---

## 3. Directory layout

```
video-editor/
├─ docs/                     RESEARCH.md, SPEC.md, CHANGES.md
├─ electron/
│  ├─ main/
│  │  ├─ index.ts            entry: switches, scheme registration, app lifecycle         [W2]
│  │  ├─ windows.ts          editor window, frameless, bounds persistence                 [W2]
│  │  ├─ protocols.ts        app:// (static dist) + media:// (Range 206, allowlist, CORS) [W2]
│  │  ├─ ipc.ts              router + sender validation; registers every §11 handler
│  │  │                      (export:* through export/host.ts registerExportIpc)          [W2]
│  │  ├─ paths.ts            XDG data/cache/config/state paths + env overrides            [W2]
│  │  ├─ settings.ts         settings.json load/save/defaults                             [W2]
│  │  ├─ log.ts              rotating log in $XDG_STATE_HOME/lincut/logs                  [W2]
│  │  ├─ projects.ts         ProjectRepository (list/create/load/save/snapshots/trash)    [W2]
│  │  ├─ capabilities.ts     ffmpeg/encoder/hwaccel/tool probe (cached)                   [W2]
│  │  ├─ workers/cpu.ts      worker_threads: peaks reduction, fingerprints, JSON (D16)    [W2]
│  │  ├─ media/              ffmpeg.ts probe.ts scan.ts (MP4 elst/ctts, Matroska Cues, EXIF)
│  │  │                      fingerprint.ts jobs.ts transcode.ts thumbs.ts peaks.ts
│  │  │                      audio.ts (derived WAV: preview audio, stretched, processed)
│  │  │                      frames.ts fonts.ts service.ts                                [W2]
│  │  └─ export/host.ts      ExportHost: hidden window lifecycle, relay, cancel, orphans  [W6]
│  └─ preload/index.ts       contextBridge window.lincut (CJS)                             [W2]
├─ shared/
│  ├─ time.ts                ticks, fps, timecode                                          [W1]
│  ├─ ipc.ts                 LinCutApi + DTO types (FROZEN)                                [W2]
│  ├─ model/                 types.ts (FROZEN) defaults.ts ids.ts invariants.ts migrate.ts selectors.ts
│  │                         timemap.ts (§6.1) keyframes.ts easing.ts props.ts color.ts    [W1]
│  ├─ commands/              clips.ts tracks.ts trim.ts split.ts ripple.ts transitions.ts
│  │                         keyframes.ts canvas.ts assets.ts normalize.ts index.ts        [W1]
│  ├─ ffmpeg-args/
│  │  ├─ media.ts            probe/transcode/thumbs/peaks/audio/stretch/frame builders,
│  │  │                      plus the shared videoDecodeArgs / conformFilters / atempoChain /
│  │  │                      panFilter / input() helpers that export.ts imports            [W2]
│  │  └─ export.ts           export decoder + encoder arg builders, encoder chain          [W6]
│  ├─ render/
│  │  ├─ plan/               types.ts (FROZEN) build-frame.ts build-audio.ts layout.ts
│  │  │                      anim.ts gain.ts channels.ts color.ts                          [W3]
│  │  ├─ text/               layout.ts rasterize.ts fonts.ts (the one font loader)
│  │  │                      segment.ts emoji.ts                                           [W3]
│  │  └─ gl/                 compositor.ts context.ts programs.ts fbo-pool.ts readback.ts
│  │                         static-sources.ts image-decode.ts shaders/{common,yuv,transform,
│  │                         adjust,blur,blend,mask,chroma,background,yuv-out}.ts
│  │                         shaders/effects/*.ts shaders/transitions/*.ts                 [W4]
│  └─ catalog/               filters.ts effects.ts transitions.ts anims.ts emoji.ts fonts.ts [W3]
├─ src/                      editor renderer
│  ├─ main.tsx               bootstrap                                                     [W7]
│  ├─ app/                   App.tsx (home ↔ editor), EditorScreen.tsx, providers          [W7]
│  ├─ store/                 project.ts (history) editor.ts playhead.ts media.ts autosave.ts
│  │                         commands-api.ts                                               [W1]
│  ├─ actions/               registry.ts app.ts [W7] · edit.ts [W8] · transport.ts [W5] · clip.ts [W9]
│  ├─ media-cache/           thumb-sheet, peaks and ImageBitmap LRU caches (W7 and W8 use them) [W8]
│  ├─ engine/                PreviewEngine.ts decode.worker.ts DecodeClient.ts FrameStore.ts
│  │                         PreviewSources.ts AudioEngine.ts clock.ts                     [W5]
│  ├─ ui/
│  │  ├─ theme/              tokens.css global.css fonts.css                               [W7]
│  │  ├─ common/             Button IconButton Slider NumberField ColorField Select Tabs Toggle
│  │  │                      Checkbox Tooltip Modal Menu ContextMenu PropertyRow Section
│  │  │                      KeyframeButton Splitter Toast                                 [W7]
│  │  ├─ shell/              TopBar WindowControls AppMenu Layout                          [W7]
│  │  ├─ home/               HomeScreen ProjectGrid ProjectCard CreateCard TrashView       [W7]
│  │  ├─ assets/             AssetPanel + tabs Media Audio Text Stickers Effects Transitions
│  │  │                      Filters Adjustment                                            [W7]
│  │  ├─ settings/           SettingsDialog Diagnostics                                    [W7]
│  │  ├─ player/             PlayerPanel PlayerCanvas TransformGizmo MaskGizmo CropDialog
│  │  │                      RatioMenu SafeArea InlineTextEditor Eyedropper                [W5]
│  │  ├─ timeline/           Timeline Toolbar Ruler TrackHeaders TimelineCanvas draw/* interact/*
│  │  │                      Filmstrip Waveform ClipContextMenu                            [W8]
│  │  ├─ inspector/          Inspector ProjectDetails tabs/* (Video Audio Speed Animation
│  │  │                      Adjust Text Sticker Effect Filter Transition)                 [W9]
│  │  └─ export/             ExportDialog ExportProgress                                   [W6]
│  ├─ shortcuts/             keymap.ts useShortcuts.ts actions.ts                          [W7]
│  ├─ testing/hooks.ts       window.__lincutTest registry                                  [W7]
│  └─ export-window/         main.ts node.ts runner.ts video-decoders.ts audio-mix.ts
│                            encoder.ts export-sources.ts                                  [W6]
├─ assets/                   fonts/ (OFL .woff2 + licenses, incl. the COLRv1 emoji font) [W3]
│                            icons/app/, samples/ (hover-preview frames)                  [W7]
├─ index.html  export.html   [W7] [W6]
├─ scripts/                  dev.mjs build-electron.mjs                                    [W2]
├─ tests/
│  ├─ unit/<area>/*.test.ts  per owner (model, commands, plan, ffmpeg-args, text-layout…)
│  ├─ e2e/harness.mjs        launch helper (strips ELECTRON_RUN_AS_NODE, temp XDG dirs)    [W7]
│  ├─ e2e/<area>.e2e.mjs     per owner
│  ├─ fixtures/              existing media + gen.mjs (synthetic fixtures)                 [W2]
│  └─ golden/<area>/         reference PNGs per owner: gl/ [W4], text/ [W3], ui/ [W7] (git-lfs optional)
├─ package.json  tsconfig.json  vite.config.ts  vitest.config.ts  electron-builder.json    [W2]
└─ THIRD_PARTY_NOTICES.md                                                                  [W4 (gl-transitions), W2 (ffmpeg), W3 (fonts)]
```

**Shared-file rule:** a file belongs to exactly one workstream. Anyone needing a change in another stream's file opens a request (a PR comment or `docs/CHANGES.md` entry); the owner makes the change.
- `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts` and `scripts/*` belong to W2. At M0, W2 adds the `mediabunny@1.66.0` dependency, the `export.html` Vite input, `erasableSyntaxOnly` in tsconfig, and the scripts `test:e2e` (`node tests/e2e/run.mjs`) and `gen:fixtures`.
- Shared helpers have one owner and are imported, never copied: ffmpeg helpers (W2, used by W6), the font loader and text layout (W3, used by W5, W6 and W4's static sources), the image decoder (W4, used by W5 and W6), time mapping and keyframe evaluation (W1, used by W3, W5 and W6), media caches (W8, used by W7).
- `THIRD_PARTY_NOTICES.md` is sectioned, and each owner edits only its own section.

---

## 4. Workstreams and file ownership

There are nine workstreams. With eight implementers, one person takes **W3 + W4** (render plan and GL), since they share a domain.

| WS | Name | Owns | Delivers | Depends on |
|---|---|---|---|---|
| **W1** | Model & State | `shared/time.ts`, `shared/model/**`, `shared/commands/**`, `src/store/**`, `tests/unit/{model,commands}/**` | Canonical types (copied verbatim from §5 on day 0), defaults, invariants, migrations, the property registry (`props.ts`: range, default, unit and keyframeability per `AnimProp`), time mapping and frame index (`timemap.ts`, §6.1), keyframe evaluation and easing (`keyframes.ts`, `easing.ts`), colour resolution (`color.ts`), every command in §6, history/undo with coalescing, editor/playhead/media stores, autosave glue, memoized selectors and indexes (snap candidates, clips at time, project duration, per-track and per-asset indexes) | — (reads `shared/catalog` param schemas for Invariant 9) |
| **W2** | Main process & Media service | `electron/main/**` (except `export/`), `electron/preload/**`, `shared/ipc.ts`, `shared/ffmpeg-args/media.ts`, `scripts/**`, `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `electron-builder.json`, `tests/fixtures/gen.mjs`, `tests/unit/{main,media-args}/**` | Windows (menu, single instance), protocols, IPC router (§11 verbatim), settings, logging, project repository, capabilities, CPU worker (D16), MediaService (probe, container scan, fingerprint, job queue, transcode, derived audio, thumbs, peaks, frame extract, fonts), the ffmpeg helpers W6 imports (`videoDecodeArgs`, `conformFilters`, `atempoChain`, `panFilter`, `input()`), packaging | W1 types and `color.ts` |
| **W3** | Render plan, Text & Catalog | `shared/render/plan/**`, `shared/render/text/**`, `shared/catalog/**`, `assets/fonts/**`, `tests/unit/{plan,text,catalog}/**`, `tests/golden/text/**` | `buildFramePlan`, `buildAudioPlan`, layout matrices, anim presets (text/sticker; video P1), gain functions, channel matrices (D19), ColorAdjust → Uber mapping; text layout at the reference scale, grapheme/word segmentation and rasterizer; the one font loader both windows call; emoji; catalog metadata (filters with uber params, effects/transitions param schemas and default durations, anims, emoji list, bundled fonts) | W1 types, `timemap.ts`, `keyframes.ts`, `easing.ts` |
| **W4** | GL Compositor & Shaders | `shared/render/gl/**`, `tests/golden/gl/**`, `tests/e2e/gl.e2e.mjs` | `Compositor` (§7.3), FBO pool, YUV/RGBA source upload helpers, uber colour shader, 25 effects, 36 transitions, 14 blend modes, masks, chroma, background, YUV420 packing for readback, PBO ring, static sources (text/emoji/image textures), the image decoder both windows use (`image-decode.ts`) | W3 plan types, catalog ids, text rasterizer |
| **W5** | Preview engine & Player | `src/engine/**`, `src/ui/player/**`, `src/actions/transport.ts`, `tests/e2e/preview.e2e.mjs` | `PreviewEngine` (§8), decode worker, frame store, `AudioEngine` + clock, playback/shuttle/seek, quality, transport actions, hover tiles for the asset panel (`renderTile`), player panel, transform/mask gizmos, crop dialog, inline text editing, eyedropper, full screen | W1, W3, W4 |
| **W6** | Export | `electron/main/export/**`, `src/export-window/**`, `export.html`, `shared/ffmpeg-args/export.ts`, `src/ui/export/**`, `tests/e2e/export.e2e.mjs` | ExportHost (its `export:*` handlers, registered by W2's router, and orphan cleanup), ExportRunner, video decoders, encoder with fallback chain, JS audio mixer, debug stills for T-PARITY, export dialog + progress | W1, W2 (ffmpeg helpers), W3, W4 |
| **W7** | App shell, Home, Assets, Settings, Shortcuts, Common UI | `src/main.tsx`, `src/app/**`, `src/ui/{theme,common,shell,home,assets,settings}/**`, `src/shortcuts/**`, `src/actions/{registry,app}.ts`, `src/testing/**`, `index.html`, `assets/icons/**`, `assets/samples/**`, `tests/golden/ui/**`, `tests/e2e/{harness,run}.mjs`, `tests/e2e/app.e2e.mjs` | Theme tokens (§13.1), the common component kit (**day 1–2, others depend on it**), the actions registry and app actions, the drag-and-drop payload type (`src/ui/common/dnd.ts`), the modal host, title bar, pane layout, home screen, asset browser (all tabs), settings and diagnostics, shortcut dispatcher (§14), test hooks and harness | W1, W2 |
| **W8** | Timeline | `src/ui/timeline/**`, `src/actions/edit.ts`, `src/media-cache/**`, `tests/e2e/timeline.e2e.mjs` | Canvas-drawn timeline (clips, filmstrips, waveforms, keyframe diamonds, transitions chips, ruler, playhead), DOM track headers, toolbar, drag/drop/move/trim/blade/marquee, snapping guides, zoom/scroll, context menu; the **edit actions** with their target rules (split, delete, ripple delete, Q/W, duplicate, copy/paste, select all/left/right, nudge, magnet/snapping/linkage toggles; §6.3) that the toolbar, menus, context menu and shortcuts share; media caches | W1, W5 (playhead), W7 (common, actions) |
| **W9** | Inspector | `src/ui/inspector/**`, `src/actions/clip.ts`, `tests/e2e/inspector.e2e.mjs` | Context-sensitive inspector for every clip type, transition and project details. Property rows with keyframe diamonds. Canvas settings (ratio, project and per-clip background). Clip actions (crop, flip, rotate 90°, speed tab, volume ±0.1 dB) | W1, W3 catalog, W7 common |

### 4.1 Milestones
- **M0 (day 0–1), contracts:**
  - W1 lands `shared/model/types.ts` and `shared/time.ts` verbatim from §5.
  - W2 lands `shared/ipc.ts` verbatim from §11, plus a preload stub.
  - W3 lands `shared/render/plan/types.ts` verbatim from §7, plus catalog id lists.
  - W7 lands theme tokens and the empty `EditorScreen` with the 4-pane layout and named slots: `<AssetPanel/> <PlayerPanel/> <Inspector/> <Timeline/>`, plus the actions registry and the DnD payload type.
  - W1 also lands `timemap.ts`, `keyframes.ts`, `easing.ts` and `props.ts` by day 2; W3 and W5 build on them.
  - W2 moves the Electron entry files (§2.2), removes the default menu, and lands the signatures of the shared ffmpeg helpers.
  - Every stream compiles against stubs.
- **M1 (end of week 1), vertical slice:** import `clip_1080p30.mp4` → main track → play with sound → split → export H.264 with NVENC. This needs W1–W8 minimal paths.
- **M2 (week 3):** every P0 feature implemented.
- **M3 (week 4):** every P0 acceptance test (§16) green; golden-frame parity; performance budgets met.

### 4.2 Integration contracts between streams
- **Store API (W1 → everyone):** see §6.4. UI code never mutates the project directly. It calls `useProjectStore.getState().apply(cmd)`, or `begin/update/commit` for gestures.
- **Playhead (W5 ↔ W8/W9):** `playheadStore` (vanilla Zustand). W5 writes during playback; everyone else calls `engine.seek(t)`, never writes `t` directly. React components that need the playhead subscribe through `useSyncExternalStore` with throttling. The timeline canvas reads it in its own rAF loop.
- **Engine (W5 → W7/W8/W9):** `src/engine/index.ts` exports a singleton `previewEngine` (§8.6).
- **Catalog (W3 → W4/W7/W9):** ids and param schemas come from `shared/catalog`. W4 maps ids to shader programs in `shared/render/gl/shaders/registry.ts`. W4 must implement **exactly** the ids in the catalog, and a unit test checks that the two sets are equal.
- **Common UI (W7 → W8/W9/W5/W6):** components in `src/ui/common` with the props given in §13.4.
- **Test hooks (W7 harness; each stream registers):** `registerTestHook(name, fn)` in `src/testing/hooks.ts`. Required hooks: `getProject`, `apply`, `importPaths`, `seek`, `play`, `pause`, `getPlayhead`, `renderStill(t) → {width,height,rgba:Uint8Array}`, `getAvStats()`, `setNextDialogResult` (through `window.lincut.test`, §11), `startExport(req)`, `waitExport(jobId)`, `exportStill(t) → {width,height,rgba}`. `exportStill` runs an export with `request.debug.stillsAt = [t]`; the runner writes the pre-encode RGBA to `debug.outDir`, and the hook reads the file from disk (pixels never cross IPC).
- **Actions (W7 registry; owners register, §3):** every operation reachable from more than one surface (toolbar, menu, context menu, shortcut, inspector button) is an action `{id, label, shortcutHint, enabled(ctx), run(ctx)}`. Surfaces call `runAction(id)` and never re-implement target rules such as "split the selected clips under the playhead, else the top-most unlocked visual clip…".
- **Modals (W1 store field; owners render):** `editorStore.modal` opens dialogs: `{kind:'crop', clipId}` (W5), `{kind:'export'}` (W6), `{kind:'settings', tab?}` and `{kind:'shortcuts'}` (W7). Any surface can open any dialog without importing it.
- **Drag-and-drop (W7 type; W8 and W5 are drop targets):** MIME `application/x-lincut-item` carrying `{kind: 'asset'|'effect'|'filter'|'transition'|'text-preset'|'sticker'|'adjustment', id, range?: {in, out}}`. OS file drops arrive as `Files` and go through `media.import` first.
- **IPC registration:** W2's `ipc.ts` owns the router and sender validation and calls `registerExportIpc(router)` from W6's `export/host.ts`. W6 owns those handlers.
- **Window close:** W7's shell handles `win:close-requested`: it awaits `autosave.flush()` (W1), then calls `win.close()`.

---

## 5. Canonical data model (FROZEN)

### 5.1 `shared/time.ts`
```ts
// shared/time.ts — FROZEN. Owner W1.
import type { Rational, Ticks } from './model/types.ts';

/** Integer flicks per second. Exact for 23.976/24/25/29.97/30/50/59.94/60 fps and 44.1/48 kHz. */
export const TPS = 705_600_000;

export const FPS_PRESETS: readonly Rational[] = [
  { num: 24000, den: 1001 }, { num: 24, den: 1 }, { num: 25, den: 1 },
  { num: 30000, den: 1001 }, { num: 30, den: 1 }, { num: 50, den: 1 },
  { num: 60000, den: 1001 }, { num: 60, den: 1 },
];

export const ticksPerFrame = (fps: Rational): Ticks => Math.round((TPS * fps.den) / fps.num);
export const secToTicks = (s: number): Ticks => Math.round(s * TPS);
export const ticksToSec = (t: Ticks): number => t / TPS;
export const fpsToNumber = (fps: Rational): number => fps.num / fps.den;
/** Index of the frame containing t (floor). */
export const frameIndex = (t: Ticks, fps: Rational): number => Math.floor(t / ticksPerFrame(fps) + 1e-9);
export const frameFloor = (t: Ticks, fps: Rational): Ticks => frameIndex(t, fps) * ticksPerFrame(fps);
export const frameRound = (t: Ticks, fps: Rational): Ticks => Math.round(t / ticksPerFrame(fps)) * ticksPerFrame(fps);
/** Snap a measured fps (e.g. 29.97003, or a VFR average such as 59.83) to the nearest preset. VFR sources are
 *  conformed to this same rate (VideoInfo.conformFps), so the canvas grid and the conform grid coincide. */
export declare function snapFps(measured: number, isVFR: boolean): Rational;
/** "HH:MM:SS:FF" (FF = frame within second, 0-based). */
export declare function formatTimecode(t: Ticks, fps: Rational): string;
/** "MM:SS" for badges/ruler at coarse zoom. */
export declare function formatShort(t: Ticks): string;
export const dbToGain = (db: number): number => (db <= -60 ? 0 : Math.pow(10, db / 20));
```

### 5.2 `shared/model/types.ts`
```ts
// shared/model/types.ts — FROZEN. Owner W1.
// Strip-types rules: no enum / namespace / parameter properties; `import type` only.

export type ID = string;           // nanoid(12)
export type Ticks = number;        // integer flicks (TPS = 705_600_000 per second)
export interface Rational { num: number; den: number }
export type HexColor = string;     // '#RRGGBB' or '#RRGGBBAA'

export const SCHEMA_VERSION = 1;

/* ═════════════════════════════ Project ═════════════════════════════ */

export interface Project {
  schemaVersion: number;
  id: ID;
  name: string;
  createdAt: string;               // ISO 8601
  modifiedAt: string;              // ISO 8601. Autosave writes it into the serialized JSON only, never into the
                                   // store: setting it in the store would trigger another save and pollute history
  canvas: CanvasSettings;
  assets: Record<ID, MediaAsset>;
  tracks: Record<ID, Track>;
  /** Visual tracks, bottom → top (render order). Index 0 is ALWAYS the main track. */
  visualTrackOrder: ID[];
  /** Audio tracks, top → bottom as displayed under the main track. Order has no mix meaning. */
  audioTrackOrder: ID[];
  clips: Record<ID, Clip>;
  transitions: Record<ID, Transition>;
  markers: Marker[];               // sorted by time (P1 UI; model is P0)
  editor: EditorPrefs;
  cover: CoverSettings | null;     // null = frame at t=0
  mediaPolicy: 'reference' | 'copy';
}

export interface EditorPrefs {     // persisted per project; not undoable, except `magnet` (setMagnet, §6.3)
  magnet: boolean;                 // P   default true
  snapping: boolean;               // N   default true
  linkage: boolean;                // `   default true
  previewAxis: boolean;            // S   default false (P1)
  zoom: number;                    // timeline px per second, default = fit
  range: { in: Ticks; out: Ticks } | null;   // I/O marks (P1 UI); null = none
}

export type CoverSettings = { kind: 'frame'; time: Ticks } | { kind: 'image'; assetId: ID };

/* ═════════════════════════════ Canvas ═════════════════════════════ */

export type AspectPreset =
  | 'original' | '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '4:5' | '21:9' | '2.35:1' | '2:1' | '1.85:1' | 'custom';

export interface CanvasSettings {
  aspect: AspectPreset;
  /** Working resolution. Even integers; short side is 1080 for presets ("1080-normalised").
   *  Export resolution scales this. Custom allows any even WxH in [64, 8192]. */
  width: number;
  height: number;
  fps: Rational;                   // one of FPS_PRESETS
  /** true until the first video/image lands on an empty main track; then the canvas adopts
   *  that asset's aspect + fps and this flips to false ("Adapted"). */
  adapted: boolean;
  background: CanvasBackground;    // project default; main-track clips may override it (VideoClip/ImageClip.background)
  sampleRate: 48000;
  channels: 2;
}

export type CanvasBackground =
  | { kind: 'color'; color: HexColor }                 // default { color: '#000000' }
  | { kind: 'blur'; level: 1 | 2 | 3 | 4 }             // blurred cover-fit copy of the main-track frame
  | { kind: 'image'; assetId: ID };                    // cover-fit image

/* ═════════════════════════════ Tracks ═════════════════════════════ */

export type TrackKind = 'video' | 'text' | 'sticker' | 'effect' | 'filter' | 'adjustment' | 'audio';

export interface Track {
  id: ID;
  kind: TrackKind;
  isMain: boolean;                 // exactly one; kind 'video'; visualTrackOrder[0]
  name: string;                    // "Main", "Video 2", "Text 1", "Audio 1" …
  clipIds: ID[];                   // sorted by clip.start; clips never overlap
  locked: boolean;
  hidden: boolean;                 // visual kinds: not rendered
  muted: boolean;                  // video/audio: not mixed
  height: 'S' | 'M' | 'L';
}

export type ClipType = 'video' | 'image' | 'audio' | 'text' | 'sticker' | 'effect' | 'filter' | 'adjustment';

export const TRACK_ACCEPTS: Readonly<Record<TrackKind, readonly ClipType[]>> = {
  video: ['video', 'image'],
  text: ['text'],
  sticker: ['sticker'],
  effect: ['effect'],
  filter: ['filter'],
  adjustment: ['adjustment'],
  audio: ['audio'],
};

/* ═════════════════════════════ Keyframes ═════════════════════════════ */

export type Ease =
  | 'linear' | 'hold' | 'easeIn' | 'easeOut' | 'easeInOut'
  | { bezier: [number, number, number, number] };       // CSS cubic-bezier (P1 graph editor)

export interface Keyframe {
  id: ID;
  t: Ticks;                        // clip-local timeline time (0 = clip start). May lie outside [0,duration] after trims.
  v: number;                       // value in the property's model units
  ease: Ease;                      // easing of the segment from this key to the next
}
export type KeyframeTrack = Keyframe[];                // sorted by t, unique t

export type TransformProp =
  | 'transform.x' | 'transform.y' | 'transform.scale'
  | 'transform.stretchX' | 'transform.stretchY' | 'transform.rotation';
export type AdjustKey =
  | 'exposure' | 'brightness' | 'contrast' | 'saturation' | 'vibrance' | 'temperature' | 'tint'
  | 'hue' | 'highlights' | 'shadows' | 'whites' | 'blacks' | 'fade' | 'vignette' | 'grain' | 'sharpen'
  | 'clarity';                     // P1
export type MaskProp = 'mask.cx' | 'mask.cy' | 'mask.w' | 'mask.h' | 'mask.rotation' | 'mask.feather' | 'mask.roundness';
export type ChromaProp = 'chroma.similarity' | 'chroma.smoothness' | 'chroma.spill';

/** Keyframeable property paths. `effect.<instanceId>.<paramKey>` for numeric effect params;
 *  `transition` params are not keyframeable. 'volume' is in dB. */
export type AnimProp =
  | TransformProp | 'opacity' | 'volume'
  | `adjust.${AdjustKey}` | MaskProp | ChromaProp | 'filter.intensity'
  | `effect.${string}.${string}`;

export type KeyframeMap = Partial<Record<AnimProp, KeyframeTrack>>;

/* ═════════════════════════════ Clip building blocks ═════════════════════════════ */

export interface Transform {
  /** Layer-centre offset from canvas centre, in canvas widths (x) / heights (y). +x right, +y DOWN. */
  x: number;
  y: number;
  /** Uniform scale; 1 = base size (§6.2 layout rules). Range 0.01..20. */
  scale: number;
  /** Non-uniform multipliers applied after `scale`; 1 = none. */
  stretchX: number;
  stretchY: number;
  rotation: number;                // degrees, clockwise on screen, unbounded (−3600..3600)
  flipH: boolean;
  flipV: boolean;
}

export type BlendMode =
  | 'normal' | 'darken' | 'multiply' | 'colorBurn' | 'linearBurn'
  | 'lighten' | 'screen' | 'colorDodge' | 'add'
  | 'overlay' | 'softLight' | 'hardLight' | 'difference' | 'exclusion';

export interface AnimRef {
  presetId: string;                // shared/catalog/anims.ts id
  duration: Ticks;                 // in/out: default 0.5 s; loop: period hint (ignored if preset defines its own)
  speed: number;                   // loop speed multiplier 0.25..4 (in/out: 1)
}
export interface ClipAnimations {
  in: AnimRef | null;
  out: AnimRef | null;
  loop: AnimRef | null;            // text/sticker (P0); video/image (P1)
  combo: AnimRef | null;           // video/image only (P1); mutually exclusive with in/out
}

export interface Crop { l: number; t: number; r: number; b: number }  // fraction removed per side of the upright source, each 0..0.95, l+r<0.95, t+b<0.95

export type MaskShape = 'linear' | 'mirror' | 'circle' | 'rectangle' | 'heart' | 'star';
export interface Mask {
  shape: MaskShape;
  cx: number; cy: number;          // centre offset from layer centre, in layer widths/heights (+y down)
  w: number; h: number;            // full extents in layer widths/heights (linear: ignored; mirror: h = band height)
  rotation: number;                // degrees clockwise
  feather: number;                 // 0..1 → 0..50% of the layer's short side
  roundness: number;               // rectangle only, 0..1
  invert: boolean;
}

export interface ChromaKey {
  color: HexColor;                 // key colour (eyedropper)
  similarity: number;              // 0..1 (UI 0..100) → shader uSim = v*0.5
  smoothness: number;              // 0..1 → uSmooth = v*0.5   (edge feather)
  spill: number;                   // 0..1 → uSpill = v*0.5
}

/** Normalised "Adjust" values; 0 = neutral for every key. Mapping to uber-shader uniforms is in §7.4. */
export interface ColorAdjust {
  exposure: number;   brightness: number; contrast: number;  saturation: number; vibrance: number; // −1..1
  temperature: number; tint: number;      hue: number;       highlights: number; shadows: number;  // −1..1
  whites: number;     blacks: number;                                                              // −1..1
  fade: number;       vignette: number;   grain: number;     sharpen: number;                      // fade/grain/sharpen 0..1, vignette −1..1
  clarity: number;                                     // −1..1, P1 (local-contrast pre-pass)
  lut: { assetId: ID; intensity: number } | null;      // P1 (.cube asset of kind 'lut')
  hsl: HslAdjust | null;                               // P1; not keyframeable in v1
  curves: Curves | null;                               // P1; not keyframeable in v1
  wheels: ColorWheels | null;                          // P1; not keyframeable in v1
}
export type HslBand = 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'purple' | 'magenta';
export type HslAdjust = Record<HslBand, { h: number; s: number; l: number }>;     // each −1..1
export interface CurvePoint { x: number; y: number }                               // 0..1
export interface Curves { luma: CurvePoint[]; r: CurvePoint[]; g: CurvePoint[]; b: CurvePoint[] } // sorted by x
export interface ColorWheels {                                                     // RGB triples
  lift: [number, number, number]; gamma: [number, number, number];                 // neutral 0 / 1
  gain: [number, number, number]; offset: [number, number, number];                // neutral 1 / 0
}

export interface FilterRef { presetId: string; intensity: number }       // intensity 0..1, default 0.8

export type EffectParamValue = number | boolean | HexColor;
export interface EffectInstance {
  id: ID;
  type: string;                    // shared/catalog/effects.ts id
  enabled: boolean;
  params: Record<string, EffectParamValue>;  // keys per catalog schema; numbers in UI units (0..100 unless schema says otherwise)
}

export interface Speed {
  rate: number;                    // 0.1..100; source seconds per timeline second
  preservePitch: boolean;          // default true
  curve: SpeedCurve | null;        // P2; null in v1
}
export interface SpeedCurve { presetId: string | null; points: { u: number; rate: number }[] }

export interface AudioProps {
  volumeDb: number;                // −60..+20; −60 = silent
  fadeIn: Ticks;                   // 0..duration
  fadeOut: Ticks;
  muted: boolean;
  fx: AudioFx;
}
export interface AudioFx {          // all P1; defaults off. Rendered by ffmpeg into derived WAV files (D20)
  normalize: { targetLufs: number; gainDb: number /* measured when applied */ } | null;
  denoise: 'off' | 'light' | 'voice' | 'strong';
  enhanceVoice: boolean;
  voice: { presetId: string; params: Record<string, number> } | null;
}

/* ═════════════════════════════ Clips ═════════════════════════════ */

interface ClipBase {
  id: ID;
  trackId: ID;
  type: ClipType;
  name: string;
  start: Ticks;                    // timeline position, frame-aligned
  duration: Ticks;                 // timeline duration, frame-aligned, ≥ 1 frame
  enabled: boolean;                // false → not rendered/mixed (V, P1 UI)
  groupId: ID | null;              // P1
  linkId: ID | null;               // links a video clip and its extracted audio clip (P1)
  keyframes: KeyframeMap;
}

interface VisualBase {
  transform: Transform;
  opacity: number;                 // 0..1
  blend: BlendMode;
  anim: ClipAnimations;
}

interface MediaVisual extends VisualBase {
  crop: Crop;
  mask: Mask | null;
  chroma: ChromaKey | null;
  adjust: ColorAdjust;
  filter: FilterRef | null;
  effects: EffectInstance[];       // applied in array order
}

export interface VideoClip extends ClipBase, MediaVisual, AudioProps {
  type: 'video';
  assetId: ID;
  /** Source time (asset-local, startOffset-normalised) of the clip's first frame. */
  sourceIn: Ticks;
  speed: Speed;
  reversed: boolean;               // P1: plays source backwards from sourceIn
  audioDetached: boolean;          // P1: true after "extract audio" (own audio not mixed)
  audioStream: number;             // index into asset.audioStreams (0 = default); picker UI is P1
  background: CanvasBackground | null;   // main-track clips only; null = project default (§6.3)
}

export interface ImageClip extends ClipBase, MediaVisual {
  type: 'image';
  assetId: ID;
  background: CanvasBackground | null;   // main-track clips only; null = project default (§6.3)
}

export interface AudioClip extends ClipBase, AudioProps {
  type: 'audio';
  assetId: ID;
  sourceIn: Ticks;
  speed: Speed;
  audioStream: number;             // index into asset.audioStreams (0 = default)
  beats: Ticks[];                  // P1: beat marker times in SOURCE time
}

export interface TextClip extends ClipBase, VisualBase {
  type: 'text';
  text: string;                    // '\n' = line break
  style: TextStyle;
  runs: TextRun[] | null;          // P1: per-range overrides (rich text, keyword highlight); null = uniform style
  words: CaptionWord[] | null;     // P1: word timings for karaoke/highlight captions; null = none
  captionGroupId: ID | null;       // P1: auto-caption batch
}
/** A UTF-16 range [i0, i1) of `text` that never splits a grapheme cluster. */
export interface TextRun { i0: number; i1: number; color?: HexColor; fontWeight?: number; italic?: boolean; underline?: boolean; scale?: number }
export interface CaptionWord { i0: number; i1: number; t: Ticks /* clip-local start */; d: Ticks }

export type StickerSource =
  | { kind: 'emoji'; char: string }
  | { kind: 'image'; assetId: ID }
  | { kind: 'catalog'; id: string };   // P1: bundled original sticker pack (shared/catalog)
export interface StickerClip extends ClipBase, VisualBase {
  type: 'sticker';
  source: StickerSource;
}

/** Applies its effect to the composite of all visual tracks BELOW its track. */
export interface EffectClip extends ClipBase { type: 'effect'; effect: EffectInstance }
/** Applies a filter preset to the composite below (adjustment-layer scope). */
export interface FilterClip extends ClipBase { type: 'filter'; filter: FilterRef }
/** Applies colour adjustments to the composite below. */
export interface AdjustmentClip extends ClipBase { type: 'adjustment'; adjust: ColorAdjust }

export type Clip =
  | VideoClip | ImageClip | AudioClip | TextClip | StickerClip | EffectClip | FilterClip | AdjustmentClip;
export type VisualClip = VideoClip | ImageClip | TextClip | StickerClip;
export type MediaClip = VideoClip | ImageClip | AudioClip;

export interface TextStyle {
  fontFamily: string;              // display family name as listed by media.listFonts ("Inter", "DejaVu Serif")
  fontSource: 'bundled' | 'system' | 'asset';  // picks the namespaced FontFace or the fontconfig family (§10.6)
  fontAssetId: ID | null;          // fontSource 'asset' (P1 font import)
  fontWeight: number;              // 100..900
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  textCase: 'none' | 'upper' | 'lower';
  fontSize: number;                // px on a 1080-px reference short side (scaled by canvasShort/1080)
  color: HexColor;                 // fill incl. alpha
  letterSpacing: number;           // em, −0.2..1
  lineHeight: number;              // multiplier 0.8..3
  align: 'left' | 'center' | 'right' | 'justify';   // justify: P1
  maxWidth: number;                // wrap width as fraction of canvas width; 0 = no wrapping
  stroke: { enabled: boolean; color: HexColor; width: number };                 // width px @1080
  background: { enabled: boolean; color: HexColor; opacity: number; radius: number; padX: number; padY: number }; // radius 0..1 of box short side; pads px @1080
  shadow: { enabled: boolean; color: HexColor; opacity: number; blur: number; distance: number; angle: number }; // px @1080, angle deg (0 = right, 90 = down)
  glow: { enabled: boolean; color: HexColor; radius: number; intensity: number }; // P1
  curve: number;                   // P2; 0 = straight
}

/* ═════════════════════════════ Transitions & markers ═════════════════════════════ */

export interface Transition {
  id: ID;
  trackId: ID;                     // a video-kind track
  fromClipId: ID;                  // outgoing clip; from.start + from.duration === to.start
  toClipId: ID;
  type: string;                    // shared/catalog/transitions.ts id
  duration: Ticks;                 // frame-aligned; 0.1 s ≤ d ≤ min(5 s, from.duration, to.duration)
  ease: Ease;                      // applied to progress; default 'linear' (preset may define its own curve)
  params: Record<string, EffectParamValue>;
}

export type MarkerColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink';
export interface Marker { id: ID; time: Ticks; color: MarkerColor; label: string }

/* ═════════════════════════════ Media ═════════════════════════════ */

export type AssetKind = 'video' | 'audio' | 'image' | 'lut' | 'font';   // lut/font: P1 imports (video/audio null, duration 0)

export interface MediaAsset {
  id: ID;
  kind: AssetKind;
  name: string;                    // file basename
  path: string;                    // absolute path of the ORIGINAL (export source)
  origin: 'user' | 'generated';    // generated = freeze frame / TTS / extracted audio (in <project>/media)
  size: number;
  mtimeMs: number;
  /** sha1 hex of (size + first 1 MiB + last 1 MiB). Cache key and relink identity. */
  fingerprint: string;
  importedAt: string;
  /** Source-time length of the primary stream (video for video assets, audio for audio-only ones),
   *  measured from startOffset. 0 for images. */
  duration: Ticks;
  /** Absolute PTS of the primary stream's first frame/sample (ffprobe *stream* start_time, after edit lists).
   *  Source time 0 is this instant; every source time in the model is relative to it. */
  startOffset: Ticks;
  /** ffprobe *format* start_time. ffmpeg's input -ss is relative to it, so a seek to source time s is
   *  `-ss (startOffset − formatStart + s)` (§9.4). The two differ whenever the video starts after the audio. */
  formatStart: Ticks;
  container: string;               // ffprobe format_name
  video: VideoInfo | null;         // images have video info (1 frame)
  audio: AudioInfo | null;         // = audioStreams[0] ?? null, the default stream
  audioStreams: AudioInfo[];       // every audio stream, in container order
}

export interface ColorInfo {
  matrix: 'bt709' | 'bt601' | 'bt2020' | 'unknown';
  transfer: 'bt709' | 'srgb' | 'pq' | 'hlg' | 'unknown';
  primaries: 'bt709' | 'bt601' | 'bt2020' | 'unknown';
  range: 'tv' | 'pc' | 'unknown';
}

export interface VideoInfo {
  width: number; height: number;   // DISPLAY size (rotation applied, SAR applied to width; images: EXIF orientation applied)
  codedWidth: number; codedHeight: number;
  rotation: 0 | 90 | 180 | 270;    // clockwise display rotation of video streams; 0 for images (decoders apply EXIF)
  sar: Rational;
  codec: string;                   // ffprobe codec_name
  profile: string | null;
  pixFmt: string;
  bitDepth: number;
  hasAlpha: boolean;               // P0: alpha is dropped identically in both pipelines; P1: matte stream
  fps: Rational;                   // avg_frame_rate (images: 0/1)
  /** The frame grid of every pipeline (D18): avg_frame_rate for CFR; snapFps(avg) for VFR, which the preview
   *  copy and the export decoders both conform to. Images: 0/1. */
  conformFps: Rational;
  isVFR: boolean;
  interlaced: boolean;
  color: ColorInfo;                // as tagged (may be 'unknown')
  /** Matrix/range of the frames that export decoders produce (after conformFilters), resolved once at import by
   *  shared/model/color.ts: unknown matrix → bt709 if codedHeight ≥ 720 or codedWidth ≥ 1280, else bt601;
   *  unknown range → pc for yuvj* pixel formats, else tv; HDR (tone-mapped) → bt709/tv. The shaders use only this
   *  for originals (D4). */
  effectiveColor: { matrix: 'bt709' | 'bt601' | 'bt2020'; range: 'tv' | 'pc' };
  hdr: boolean;                    // transfer pq or hlg → tone-mapped to SDR in both pipelines (D17)
  frameCount: number;              // 0 if unknown
}

export interface AudioInfo {
  codec: string;
  sampleRate: number;
  channels: number;
  channelLayout: string | null;    // ffprobe channel_layout ('mono', 'stereo', '5.1(side)', …)
  ordinal: number;                 // n in `-map 0:a:n` and in mediabunny's audio track list
  streamIndex: number;             // absolute ffprobe stream index: diagnostics only, never in `-map 0:a:…`
  /** Absolute PTS of the stream's first sample (ffprobe start_time). Both pipelines play source time s from
   *  stream time s + asset.startOffset − startTime (§8.3, §9.4). */
  startTime: Ticks;
}
```

### 5.3 Defaults (`shared/model/defaults.ts`, W1)

| Thing | Default |
|---|---|
| New project | name `"MMDD"` (with `" (2)"` etc. on collision); canvas 1920×1080, `settings.defaultFps` (30/1), aspect `'16:9'`, `adapted: true`, background `{kind:'color', color:'#000000'}`; one main track; `editor: {magnet:true, snapping:true, linkage:true, previewAxis:false, zoom: 0 /* fit */, range: null}`; `mediaPolicy: 'reference'` |
| Transform | `{x:0, y:0, scale:1, stretchX:1, stretchY:1, rotation:0, flipH:false, flipV:false}` |
| Crop | all 0 |
| ColorAdjust | every number 0; `lut`, `hsl`, `curves`, `wheels` null |
| Opacity / blend | 1 / `'normal'` |
| Animations | all null |
| Audio | `volumeDb 0`, fades 0, `muted false`, `fx {normalize:null, denoise:'off', enhanceVoice:false, voice:null}`; `audioStream 0` |
| Clip background | `null` (the project default applies) |
| Speed | `{rate:1, preservePitch:true, curve:null}` |
| Durations | image 5 s; text 3 s; sticker/effect/filter/adjustment 3 s; transition 0.5 s; in/out animation 0.5 s; freeze 3 s (P1). All are settings |
| Text style | Inter (`fontSource 'bundled'`, `fontAssetId null`) 700, 80 px, `#FFFFFF`; strikethrough false; `runs null`, `words null`; letterSpacing 0, lineHeight 1.2, center, maxWidth 0.8, textCase none; stroke `#000000` width 6 (disabled); background `#000000` opacity 0.6, radius 0.2, pad 24/12 (disabled); shadow `#000000` opacity 0.5, blur 8, distance 4, angle 90 (disabled); glow disabled; curve 0. Text "Text" |
| Mask (on selection) | circle: `cx 0, cy 0, w 0.5, h 0.5` (ellipse fitted to the layer's short side), rotation 0, feather 0.05, roundness 0, invert false |
| Chroma (on enable) | eyedropper colour or `#00FF00`; similarity 0.30, smoothness 0.16, spill 0.24 (= shader 0.15 / 0.08 / 0.12, R§12.7) |
| Effect instance | params from the catalog defaults |
| Filter clip / ref | intensity 0.8 |

### 5.4 Invariants (`shared/model/invariants.ts`; checked after every command in dev and tests)
1. `visualTrackOrder[0]` exists and is the only track with `isMain`; its kind is `'video'`. Every track id appears exactly once across both order arrays, and audio tracks appear only in `audioTrackOrder`.
2. Every clip appears in exactly one `track.clipIds`, and `clip.trackId` matches. `TRACK_ACCEPTS[track.kind]` includes `clip.type`.
3. `clipIds` are sorted by `start`; for consecutive clips `a.start + a.duration ≤ b.start`.
4. `start` and `duration` are frame-aligned to `canvas.fps`; `duration ≥ ticksPerFrame`.
5. **Media bounds.** For video and audio clips, `0 ≤ sourceIn` and `sourceIn + duration*rate ≤ asset.duration + rate·tpf`, where tpf is one canvas frame: the rounding slack of a frame-aligned duration at speed `rate` (reversed: `sourceIn − duration*rate ≥ −rate·tpf`). A fixed "+1 frame" tolerance is violated by any rate above 2. Commands floor rather than round up when a duration would exceed the media (§6.1). Images, text, stickers, effects, filters and adjustments are unbounded.
6. **Magnetic main track.** When `editor.magnet` is true, main-track clips are contiguous from 0: `clips[0].start === 0` and each `b.start === a.start + a.duration`.
7. **Transitions.** Both clips exist on `trackId` and are adjacent (`from.end === to.start`). At most one transition per cut. The duration rule from §5.2 holds.
8. Empty non-main tracks do not exist (they are removed by `normalize`).
9. Keyframe tracks are sorted with unique `t`, and every `v` is within its property's range.
10. `fadeIn + fadeOut ≤ duration`; in/out animation durations sum to ≤ duration.
11. `background` is non-null only on clips of the main track; moving a clip off the main track clears it.
12. `audioStream < asset.audioStreams.length` for video and audio clips whose asset has audio.
13. Text `runs` and `words` lie within `[0, text.length]`, never split a grapheme cluster, do not overlap and are sorted; `words[].t` are sorted. Editing `text` drops runs and words that no longer fit.
14. Every referenced asset id (clips, `fontAssetId`, `lut.assetId`, image stickers, image backgrounds, cover) exists in `assets` with a compatible kind.

---

## 6. Editing semantics and commands

### 6.1 Time math (`shared/model/timemap.ts`, W1; used by W1's commands, W3, W5 and W6)
W1 owns this because the commands (split, trim, speed) are its first users and W1 has no dependencies. Keyframe evaluation (`keyframes.ts`) and easing (`easing.ts`) live beside it for the same reason: split inserts interpolated boundary keys.
- **Clip-local time:** `local = t − clip.start`.
- **Source time, constant speed:** `src = clip.sourceIn + local × rate`. When reversed (P1): `src = clip.sourceIn − local × rate`.
- **Clamping:** clamp `src` to `[0, asset.duration − 1 frame of conformFps]`. The clamp is a feature: transition handles past the media edge hold the edge frame.
- **Clip end in source:** `sourceOut = sourceIn + duration × rate`.
- **Frame choice (D18):** `sourceFrameIndex(asset, src) = floor(src · R + 1e-6)` with `R = asset.video.conformFps`, computed in exact rational arithmetic on ticks. `buildFramePlan` puts the index in the `SourceRef`.
  - Preview fetches the decoded sample with the largest timestamp ≤ `(index + 0.5) / R`, the slot mid-point. Asking for `src` itself would show the previous frame whenever a PTS lands a few µs late, which container timescale rounding does routinely.
  - Export decoders deliver frames on the same index grid (§9.4), so frame `index` is the same picture in both.
  - Images ignore it.
- **Changing speed:** keep `sourceIn` and `sourceOut` and set `duration = frameRound((sourceOut − sourceIn)/newRate)`, using `frameFloor` instead when rounding up would break Invariant 5. Ripple if the clip is on the magnetic main track. Keyframe times are scaled by `oldRate/newRate`.
- **High rates:** when one timeline frame advances the source by more than 2 s (`rate × tpf > 2 s`, i.e. above 60× at 30 fps), sequential decoding is wasteful. Preview readers switch to per-frame `getSample` seeks, and export decoders reopen with a new seek per output frame.

### 6.2 Layout rules (base size, `shared/render/plan/layout.ts`, W3)
- **Base rect of a media layer (video, image, or image sticker):** fit the upright cropped source **inside** the canvas (contain), centred. The transform then applies, in this order: flip → stretch → scale → rotate (about the layer centre) → translate (`x·W`, `y·H`).
- **Base rect of a text layer:** the text box from W3's `layoutText`, computed at the **canvas reference scale** (`fontSize × canvasShort/1080`, in canvas pixels) whatever the output size. It is the glyph block plus the background-box padding.
  - Stroke, shadow and glow overflow outside it. They are drawn from a padded raster whose overflow the texture reports (`SourceTexture.inset`, §7.3), so adding a shadow never moves the text or its gizmo.
  - Text and emoji are rasterized at the final on-canvas scale (clamped to 4096 px per side) by scaling the context over that reference layout, so they stay crisp and **line breaks never depend on the output size** (T-TEXTSCALE). Laying out again at preview size can break lines differently, because glyph advances are not linear in pixel size.
- **Base rect of an emoji sticker:** `0.25 × canvasShort` square.
- `layerMatrix(canvas, base, transform, animDelta) → Mat3` maps the unit quad (−0.5..0.5) to canvas pixels (+y down). The compositor and the gizmo both use it, so hit-testing matches rendering.

### 6.3 Behaviour rules
- **Main track:** accepts video and image clips only.
- **Magnet ON:** the main track is always gapless.
  - Inserting at time `t` places the clip at the nearest cut (the nearest clip boundary to `t`) and ripples.
  - Moving a main clip reorders it by insertion.
  - Deleting or trimming ripples.
- **Magnet OFF:** the main track behaves like an overlay track (gaps allowed, rendered with the project background).
- **Toggling the magnet** is the undoable command `setMagnet`. Turning it on compacts the main track (with linkage) in the same step, so undo restores the gaps and the flag together and Invariant 6 always holds. A non-undoable toggle would leave "magnet on, gaps present" after undoing the compaction.
- **Non-main tracks:** free placement with no overlaps.
  - If a drop or move would overlap on the target track, the clip goes to the nearest track of the same kind above with free space, or a new track is created directly above the target.
  - Text, sticker, effect, filter and adjustment drops with no target track go to the top-most track of that kind with free space, or to a new track above every visual track.
  - Audio goes below the main track: the first audio track with free space, or a new one at the bottom.
- **Linkage ON:** when main-track clips ripple (insert, delete, trim, reorder, speed), every non-main clip whose `start` lay inside a main clip's old range `[start, end)` shifts by that main clip's delta.
  - If its host clip was deleted, the attached clip keeps its absolute time.
  - Collisions are resolved by the overlap rule above.
- **Adapted canvas:** when the first video or image lands on an empty main track while `canvas.adapted`:
  - Aspect = the asset's display aspect, with the short side normalized to 1080 (the long side rounded to even).
  - `fps = snapFps(asset.fps, isVFR)`, which equals `asset.video.conformFps` for VFR sources, and `adapted` flips to false.
  - Images also adapt the aspect, but fps stays `settings.defaultFps`.
- **Changing canvas fps** (`setCanvas({fps})`) re-snaps every clip *edge* to the new grid: `start' = frameRound(start)`, `end' = frameRound(end)`, `duration' = max(1 frame, end' − start')`. Adjacent clips share an edge, so they map to the same new edge and nothing overlaps or opens a gap. Transitions are re-clamped; keyframes keep their exact times. Without this, Invariant 4 breaks for every clip.
- **Clip backgrounds:** each main-track video or image clip may override the project background (`clip.background`). The background at `t` is that of the main-track clip at `t`, else the project default. "Apply to all" (`applyBackgroundToAll`) writes the project default and clears every override.
- **Split at t** (t frame-aligned and strictly inside the clip):
  - The left half keeps `start`; the right half starts at t with `sourceIn` advanced.
  - Keyframes are partitioned, and an interpolated boundary key is inserted on each side when a track has keys on both sides.
  - Animations: `in` stays left, `out` moves right, `loop` is copied to both.
  - Fades: `fadeIn` stays left and `fadeOut` moves right.
  - Transitions: the outgoing transition moves to the right half; the incoming one stays on the left.
  - Effect instances are deep-copied with new ids, and their `effect.<id>.*` keyframe paths are remapped.
- **Split target (Ctrl+B):** the selected clips under the playhead; if none are selected, the top-most unlocked visual clip under the playhead, else the main-track clip. Ctrl+Shift+B splits every unlocked clip under the playhead.
- **Trim:**
  - The left edge moves `start` and `sourceIn` together (`sourceIn += Δ·rate`), and keys get `t −= Δ`.
  - The right edge changes `duration`.
  - Limits are media bounds (Invariant 5), plus a minimum of 1 frame.
  - On the magnetic main track the clip's position is kept, and later clips ripple.
  - Fades and animation durations are clamped.
  - Attached transitions are clamped, or removed below 0.1 s.
- **Delete:** removes the selected clips and their transitions. It ripples on the magnetic main track. **Shift+Delete** forces ripple on any track (it closes the gap and shifts later clips on that track only).
- **Delete left/right (Q/W):** targets the selected clip under the playhead, else the main-track clip under it.
  - Q: delete `[clip.start, t)`, which is a left trim to t.
  - W: delete `[t, clip.end)`, which is a right trim to t.
  - Both ripple if the clip is on the magnetic main track.
- **Duplicate (Ctrl+D):** on the main track (magnet ON) it inserts the copy right after the original. Elsewhere it places the copy right after on the same track if there is room, else on a new track above.
- **Copy/paste:** copy stores deep clones in the editor clipboard, with the assets they reference. Paste inserts at the playhead on the source tracks, using the overlap rule, and adds missing assets (`addAssets`) in the same undo step, so pasting into another project works.
- **Transitions:**
  - Added on a cut between adjacent clips on one video track, centred on the cut.
  - While rendering, the outgoing clip continues `d/2` past its end and the incoming clip starts `d/2` early, using source handles (clamped = hold frame).
  - Total length never changes. Audio hard-cuts at the cut in P0; P1 adds a crossfade.
  - "Apply to all" sets the same type and duration on every cut of that track.
- **Keyframing UX:**
  - Clicking ◇ adds a key at the playhead with the current value, or removes the key under the playhead.
  - While a property has ≥ 1 key, editing its value (slider or gizmo) writes or updates a key at the playhead (auto-key).
  - A property with no keys has its static value edited directly.
  - Keys are drawn relative to the clip.
- **Undo:**
  - Each `apply` is one step. Gestures use `begin(label)`, then `update(cmd, args)` many times, then `commit()` (or `cancel()` to roll back).
  - **Coalescing:** `apply(cmd, args, {coalesceKey})` merges into the previous step when that step has the same key and is less than 1 s old. Keyboard nudges, Ctrl+. / Ctrl+, volume steps, colour-picker drags outside a gesture and **typing in a text field** (key `text:<clipId>`, closed on blur) use it. Typing "Hello world" is one step, not eleven. A `NumberField` commits once on Enter or blur.
  - **Gestures:** `ctx.newId()` replays the same id sequence on every `update`, so ids created during a gesture (Ctrl+drag duplicates) stay stable and the selection can reference them. An `apply` that arrives while a gesture is open (a background result) is queued until `commit`/`cancel`, because re-applying from the begin snapshot would discard it. Ctrl+Z during a gesture cancels the gesture.
  - Each step records the selection before and after; undo and redo restore it. Selection changes alone never create steps.
  - Zoom, scroll and playhead are not undoable. Editor toggles other than the magnet are persisted but not undoable.
  - History lives in memory only and is cleared when the project closes.

### 6.4 Store and command API (`src/store/*`, W1)
```ts
// src/store/project.ts
export interface ProjectState {
  project: Project | null;
  dirty: boolean;
  canUndo: boolean; canRedo: boolean;
  /** Run one command as an undoable step. Commands are pure (draft, args) mutators from shared/commands. */
  apply<A>(cmd: Command<A>, args: A, opts?: { label?: string; coalesceKey?: string }): CommandResult;
  begin(label: string): void;                       // gesture transaction
  update<A>(cmd: Command<A>, args: A): CommandResult; // re-applied from the begin snapshot each time (no history growth)
  commit(): void;
  cancel(): void;
  undo(): void; redo(): void;
  load(p: Project): void; close(): void;
  setEditorPref<K extends keyof EditorPrefs>(k: K, v: EditorPrefs[K]): void; // not undoable
}
export type Command<A> = (draft: Project, args: A, ctx: CommandCtx) => void | CommandResult;
export interface CommandCtx { newId(): ID; now(): string; settings: EditDefaults }
export interface CommandResult { ok: boolean; error?: string; createdIds?: ID[] }
// The store runs a command inside its own immer recipe and captures the result in a closure. It never returns the
// result to immer: a value returned from an unmodified draft would REPLACE the project state. `ok: false` discards
// the draft (no state change, no history step).
export const useProjectStore: import('zustand').UseBoundStore<import('zustand').StoreApi<ProjectState>>;

// src/store/editor.ts  (non-persisted UI state)
export interface EditorState {
  screen: 'home' | 'editor';
  selection: { clipIds: ID[]; transitionId: ID | null; keyframe: { clipId: ID; prop: AnimProp; keyId: ID } | null };
  tool: 'select' | 'blade';
  clipboard: Clip[] | null;
  scrollX: number; scrollY: number;              // timeline px
  inspectorTab: string | null;
  previewQuality: 'full' | 'half' | 'quarter';
  fullscreenPreview: boolean;
  assetTab: AssetTab;
  modal: { kind: 'crop'; clipId: ID } | { kind: 'export' } | { kind: 'settings'; tab?: string } | { kind: 'shortcuts' } | null; // §4.2
  sourcePreview: { assetId: ID; in: Ticks | null; out: Ticks | null } | null;   // P1 source mode
}

// src/store/playhead.ts (vanilla; read in rAF loops, subscribe sparingly in React)
export interface PlayheadState { t: Ticks; playing: boolean; skimT: Ticks | null }

// src/store/media.ts  (derived media state pushed from main via media:derived)
export interface MediaState { derived: Record<ID, MediaDerived>; thumbs: Record<ID, ThumbSheet[]>; peaks: Record<ID, PeaksData> }
```

**Commands** (`shared/commands/index.ts`, each `Command<Args>`; every one ends with `normalize(draft)`):

| Command | Args | Notes |
|---|---|---|
| `addAssets` | `{assets: MediaAsset[]}` | dedupe by fingerprint+path |
| `removeAsset` | `{assetId}` | fails if used |
| `relinkAsset` | `{assetId, path, size, mtimeMs}` | |
| `insertMediaClip` | `{assetId, target: {trackId} \| 'main' \| 'auto' \| {newTrack:'above'\|'below', relativeTo: ID}, at: Ticks, sourceIn?: Ticks, sourceOut?: Ticks}` | handles adapted canvas, main-track insertion, overlap rule |
| `addTextClip` | `{at, text?, style?: Partial<TextStyle>, trackId?}` | |
| `addStickerClip` | `{at, source: StickerSource, trackId?}` | |
| `addEffectClip` | `{at, effectType, trackId?}` | |
| `addFilterClip` | `{at, presetId, trackId?}` | |
| `addAdjustmentClip` | `{at, trackId?}` | |
| `moveClips` | `{clipIds, delta: Ticks, targetTrackId?: ID, newTrack?: 'above'\|'below', insertIndex?: number /*main track*/}` | |
| `trimClip` | `{clipId, edge: 'start'\|'end', to: Ticks}` | |
| `splitClips` | `{clipIds: ID[] \| 'auto' \| 'all', at: Ticks}` | |
| `deleteClips` | `{clipIds, ripple?: boolean}` | |
| `deleteLeft` / `deleteRight` | `{at: Ticks, clipIds?: ID[]}` | |
| `duplicateClips` | `{clipIds}` | |
| `pasteClips` | `{clips: Clip[], at: Ticks}` | |
| `updateClip` | `{clipId, patch: DeepPartial<Clip>}` | typed per clip type; validates ranges |
| `setClipValue` | `{clipId, prop: AnimProp, value: number, at?: Ticks}` | static value or auto-key |
| `toggleKeyframe` | `{clipId, prop, at}` | |
| `setKeyframe` / `removeKeyframe` / `moveKeyframe` / `setKeyframeEase` | `{clipId, prop, keyId, …}` | |
| `setSpeed` | `{clipId, rate, preservePitch?}` | |
| `applyFilterToClip` | `{clipId, presetId \| null}` | |
| `addEffectToClip` / `removeEffectFromClip` / `reorderEffect` | `{clipId, effectType \| effectId, toIndex?}` | |
| `setMask` | `{clipId, mask: Mask \| null}` | |
| `setChroma` | `{clipId, chroma: ChromaKey \| null}` | |
| `addTransition` | `{trackId, fromClipId, toClipId, type, duration?}` | replaces any existing |
| `updateTransition` | `{transitionId, patch}` | |
| `removeTransition` | `{transitionId}` | |
| `applyTransitionToAll` | `{trackId, type, duration}` | |
| `setCanvas` | `{patch: Partial<CanvasSettings>}` | aspect change recomputes W/H (short side 1080) and keeps the transforms; an fps change re-snaps clip edges (§6.3) |
| `setClipBackground` | `{clipId, background: CanvasBackground \| null}` | main-track video/image clips only |
| `applyBackgroundToAll` | `{background: CanvasBackground}` | sets the project default and clears every override |
| `setMagnet` | `{on: boolean}` | undoable; turning on compacts the main track in the same step (§6.3) |
| `updateTrack` | `{trackId, locked?, hidden?, muted?, height?, name?}` | lock, hide, mute, height and rename |
| `renameProject` | `{name}` | |
| `addMarker` / `updateMarker` / `removeMarker` | — | P1 UI |
| P1 commands | `freezeFrame`, `reverseClip`, `extractAudio`, `replaceClip`, `groupClips`, `ungroupClips`, `setBeats`, `applySilenceCuts`, `addCaptions`, `setTextRuns`, `setCaptionWords`, `setAudioStream`, `moveToMainTrack`, `splitScenes`, `applyDucking`, `setRange` | |

**Selectors** (`shared/model/selectors.ts`): `projectDuration`, `clipEnd`, `clipsAt(t)`, `clipUnderPlayhead(trackId, t)`, `cutsOnTrack(trackId)`, `snapCandidates(excludeIds, playhead)` (all clip edges, the playhead, 0, markers, and beat times in timeline space), `nearestCut(mainTrack, t)`, `assetUsage(assetId)`, `trackForDrop(kind, at, dur, preferTrackId?)`, `clipsInRange(t0, t1, kinds)`.
- **Memoization:** selectors are memoized on the identity of what they read; immer's structural sharing keeps unchanged clips and tracks identical. Per-track sorted indexes, `assetUsage` and the transitions-by-clip index are cached in a `WeakMap` keyed by `project.clips` / `project.tracks`. `buildFramePlan`, the timeline and snapping use binary search over these indexes, never a scan of every clip per frame.
- **React:** no component subscribes to the whole `project`. Each selects the slice it renders (`useProjectStore(selector, shallow)`); the asset grid's "Added" badges read `assetUsage` once per grid render.

---

## 7. Render plan and compositor contracts (FROZEN)

### 7.1 `shared/render/plan/types.ts`
```ts
// shared/render/plan/types.ts — FROZEN. Owner W3. Consumed by W4 (compositor), W5 (preview), W6 (export).
import type { ID, Ticks, BlendMode, Crop, HexColor, Rational } from '../../model/types.ts';

export type Mat3 = [number, number, number, number, number, number, number, number, number]; // column-major
export type RenderMode = 'preview' | 'export';

export interface FramePlan {
  t: Ticks;
  canvas: { width: number; height: number; fps: Rational };
  background: BackgroundPlan;
  /** Bottom → top. */
  layers: LayerPlan[];
}

export type BackgroundPlan =
  | { kind: 'color'; color: HexColor }
  | { kind: 'blur'; sigmaFrac: number; source: VisualLayer | null }  // source = bottom main-track layer at t (cover-fit, no transform)
  | { kind: 'image'; source: SourceRef };

export type LayerPlan = VisualLayer | TransitionLayer | AdjustLayer;

export type SourceRef =
  | { kind: 'video'; assetId: ID; clipId: ID /* reader-affinity hint only */; variant: 'preview' | 'original' | 'reversed';
      sourceTime: Ticks /* startOffset-normalised */; frame: number /* sourceFrameIndex on asset.video.conformFps (D18) */ }
  | { kind: 'image'; assetId: ID }
  | { kind: 'text'; clipId: ID; key: string /* hash of text+style+runs+anim state; same key ⇒ same bitmap */; text: TextRasterRequest }
  | { kind: 'emoji'; char: string; px: number }
  | { kind: 'sticker'; id: string };       // P1: bundled catalog sticker

export interface TextRasterRequest {
  text: string;
  style: import('../../model/types.ts').TextStyle;
  runs: import('../../model/types.ts').TextRun[] | null;
  refScale: number;                        // canvasShort/1080: the layout scale (line breaks are computed here)
  pxScale: number;                         // refScale × output scale: the raster scale
  units: TextUnitAnim | null;              // per-unit (grapheme/word/line) animation state at t
}
export interface TextUnitAnim {
  unit: 'char' | 'word' | 'line';          // 'char' = grapheme cluster; joining scripts animate per word (§15.4)
  presetId: string;
  phase: 'in' | 'out' | 'loop';
  progress: number;                        // 0..1 (in/out), or seconds (loop)
  spread: number;
}

export interface ResolvedTransform {
  x: number; y: number; scale: number; stretchX: number; stretchY: number; rotation: number;
  flipH: boolean; flipV: boolean;
}

export interface MaskPlan {
  shape: 'linear' | 'mirror' | 'circle' | 'rectangle' | 'heart' | 'star';
  cx: number; cy: number; w: number; h: number; rotation: number; feather: number; roundness: number; invert: boolean;
}
export interface ChromaPlan { keyCbCr: [number, number]; similarity: number; smoothness: number; spill: number } // shader units (0..0.5)

/** Uniform values for the uber colour shader (R§12.2), already mapped from ColorAdjust / filter preset. */
export interface UberParams {
  exposure: number; brightness: number; contrast: number; saturation: number; vibrance: number;
  temp: number; tint: number; hueDeg: number; highlights: number; shadows: number;
  whites: number; blacks: number;          // endpoint remap after highlights/shadows (§7.4)
  lift: [number, number, number]; gamma: [number, number, number]; gain: [number, number, number];
  mono: number; sepia: number;
  splitSh: [number, number, number]; splitHi: [number, number, number]; splitAmt: number; splitBal: number;
  fade: number; vignette: number; vigSoft: number; sharpen: number; grain: number;
}
export interface ColorPass {
  kind: 'uber'; params: UberParams;
  extraEffects?: EffectPass[];             // e.g. preset bloom
  clarity?: number;                        // P1: local-contrast pre-pass, −1..1
  lut?: { assetId: ID; intensity: number };                     // P1: 3D LUT after the uber math
  hsl?: number[];                          // P1: 24 values, 8 bands × (h, s, l)
  curves?: { key: string; points: import('../../model/types.ts').Curves }; // P1: baked to a 256×4 texture, cached by key
}

export interface EffectPass {
  type: string;                            // catalog effect id
  params: Record<string, number | boolean | [number, number, number]>; // resolved (keyframes applied, colours → rgb 0..1)
  timeSec: number;                         // clip-local seconds (for animated effects)
  frameIndex: number;                      // floor(timeSec*fps) for frame-quantised noise
}

export interface VisualLayer {
  kind: 'visual';
  clipId: ID;
  source: SourceRef;
  /** Upright DISPLAY size of the source in px (asset.video width/height), whatever resolution the decoded texture has:
   *  a 4K original previews from a 1080p copy with the same layout. Text/emoji: 0 here; the reference layout supplies it.
   *  (Rotation is no longer a plan field: the plan cannot know whether the preview decodes the original or an upright
   *  copy, so the FrameSource reports it on the SourceTexture.) */
  sourceSize: { w: number; h: number };
  crop: Crop;
  fit: 'contain' | 'natural' | 'emoji' | 'cover';  // base-size rule (§6.2); 'cover' only for background
  transform: ResolvedTransform;            // keyframes + whole-layer anim deltas applied
  opacity: number;                         // 0..1, includes anim opacity
  blend: BlendMode;
  blurPx: number;                          // whole-layer anim blur (0 = none)
  chroma: ChromaPlan | null;
  colorPasses: ColorPass[];                // [filter, adjust] — empty when neutral
  effects: EffectPass[];
  mask: MaskPlan | null;
}

export interface TransitionLayer {
  kind: 'transition';
  transitionId: ID;
  type: string;
  progress: number;                        // eased, 0..1
  params: Record<string, number | boolean | [number, number, number]>;
  from: VisualLayer;                       // each rendered to its own canvas-sized FBO first
  to: VisualLayer;
  /** Main-track transitions only: each side is drawn over its own clip background inside its FBO, so the
   *  background moves with the transition (a blurred background slides with a push). Null on overlay tracks. */
  backgrounds: { from: BackgroundPlan; to: BackgroundPlan } | null;
}

export interface AdjustLayer {
  kind: 'adjust';
  clipId: ID;
  /** Operates on the accumulator (everything below). */
  op: { kind: 'effect'; pass: EffectPass } | { kind: 'color'; pass: ColorPass };
  opacity: number;                         // 1 (reserved for P1 intensity-by-opacity)
}

/* ───────── audio ───────── */
export interface AudioPlanSegment {
  clipId: ID;
  assetId: ID;
  audioStream: number;                     // index into asset.audioStreams
  timelineStart: Ticks;                    // inclusive
  timelineEnd: Ticks;                      // exclusive
  sourceStart: Ticks;                      // source time at timelineStart (startOffset-normalised)
  rate: number;
  preservePitch: boolean;
  reversed: boolean;
}
export interface AudioPlan { segments: AudioPlanSegment[] }

/* ───────── functions (implemented by W3) ───────── */
export declare function buildFramePlan(project: import('../../model/types.ts').Project, t: Ticks, mode: RenderMode): FramePlan;
export declare function buildAudioPlan(project: import('../../model/types.ts').Project, t0: Ticks, t1: Ticks): AudioPlan;
/** Linear gain of a clip at timeline time t: dbToGain(volume keyframes/static) × fade envelope × mute/track-mute/enabled. Same in preview and export. */
export declare function clipGainAt(project: import('../../model/types.ts').Project, clipId: ID, t: Ticks): number;
export declare function evalProp(clip: import('../../model/types.ts').Clip, prop: import('../../model/types.ts').AnimProp, local: Ticks, staticValue: number): number;
export declare function layerMatrix(canvas: { width: number; height: number }, base: { w: number; h: number }, tr: ResolvedTransform): Mat3;
export declare function baseRect(canvas: { width: number; height: number }, layer: VisualLayer, rasterSize?: { w: number; h: number }): { w: number; h: number };
```

The `declare function` lines above document the contract signatures. Each lives in its module (`build-frame.ts`, `build-audio.ts`, `gain.ts`, `layout.ts`) and is re-exported from `shared/render/plan/index.ts`. `evalProp` lives in W1's `shared/model/keyframes.ts` and is re-exported here, and so is `sourceFrameIndex` from `shared/model/timemap.ts`.

**Fades:** `clipGainAt`'s fade envelope is linear in amplitude (`clamp01(local/fadeIn)` and `clamp01((duration − local)/fadeOut)`). The P1 crossfade under transitions uses equal-power curves.

### 7.2 `buildFramePlan` rules (W3)
1. **Background.** The `background` of the enabled main-track clip at t, else the project default (§6.3): colour, image or blur. For blur, the source is that clip's raw source, cropped, with no colour, effects or transform, cover-fit. In a gap (no main clip at t) a blur background renders black. `sigmaFrac` is `{1: .010, 2: .020, 3: .035, 4: .050}` of the canvas height.
2. **Track walk.** Go through `visualTrackOrder` bottom to top, skipping hidden tracks, and find the clip at t on each track by binary search over the memoized per-track index (§6.4). For each enabled clip with `start ≤ t < end`:
   - **Video/image/text/sticker clip:** emit a `VisualLayer`, with keyframes evaluated at `local = t − start` and animation presets (§15.4) applied.
   - **Effect/filter/adjustment clip:** emit an `AdjustLayer`.
   - **Transition window:** if t lies within `[cut − d/2, cut + d/2)` of a transition on this track, emit a single `TransitionLayer` built from both clips (each evaluated at its own local time, which may be negative or past the duration) instead of the clips' normal layers. `progress = ease((t − (cut − d/2))/d)`.
     - The transition result is composited with **Normal** blending at opacity 1. Each side's opacity applies inside its own FBO; a non-normal blend mode on either clip is ignored for the duration of the window (a documented limitation).
     - On the main track, `backgrounds` carries each side's background.
3. **Source variant and frame.** In `'preview'` mode use `variant: 'preview'`; in `'export'` mode use `'original'` (`'reversed'` when reversed, P1). `frame = sourceFrameIndex(asset, sourceTime)` (§6.1). The plan never depends on which file the preview actually decodes (original or copy); the `FrameSource` reports the rotation and colour of what it decoded.
4. **Colour passes.**
   - The filter becomes the preset's `UberParams`, lerped from neutral by `intensity`.
   - The adjust pass comes from `ColorAdjust` through the §7.4 mapping.
   - Neutral passes are omitted.
5. **Effects.** Numeric params are resolved through `effect.<id>.<param>` keyframes. Colours become RGB 0..1. `timeSec` is clip-local seconds and `frameIndex = floor(timeSec × canvas.fps)`, using the canvas fps even when exporting at another rate, so noise patterns match the preview.
6. **Purity and speed.** No allocation-heavy work: `buildFramePlan` must run in under 0.3 ms for 20 layers. It is pure and deterministic, with no `Date.now` and no randomness. Text keys are memoized per clip object (`WeakMap`), not re-hashed every frame.

### 7.3 Compositor API (`shared/render/gl/compositor.ts`, W4)
```ts
interface SourceTextureBase {
  width: number; height: number;            // texture pixels (may be smaller than the plan's sourceSize)
  rotation: 0 | 90 | 180 | 270;             // clockwise, applied when sampling: the asset rotation for WebCodecs-decoded
                                            // originals; 0 for preview copies, ffmpeg-autorotated export frames and images
  alpha?: WebGLTexture;                     // P1: R8 matte plane (alpha video, background removal), straight alpha
}
export type SourceTexture =
  | (SourceTextureBase & { kind: 'rgba'; tex: WebGLTexture; premultiplied: boolean;
      inset?: { l: number; t: number; r: number; b: number } })  // text/sticker overflow beyond the base rect, as fractions of it
  | (SourceTextureBase & { kind: 'yuv'; format: 'I420' | 'NV12'; y: WebGLTexture; u: WebGLTexture; v: WebGLTexture | null; // NV12: u = RG8 interleaved, v = null
      matrix: 'bt709' | 'bt601' | 'bt2020'; range: 'tv' | 'pc' });  // effectiveColor (original) or MediaDerived.preview.color (copy)

/** Provided by the caller (W5 PreviewSources / W6 ExportSources). Text/emoji/image are delegated to StaticSources (W4). */
export interface FrameSource {
  /** Must return synchronously; preparation (decode) happens before render() is called. null ⇒ layer skipped this frame. */
  get(ref: import('../plan/types.ts').SourceRef): SourceTexture | null;
}

export interface CompositorOptions {
  width: number; height: number;            // output px (preview: canvas px × quality; export: export res)
  mode: 'preview' | 'export';
}

export declare class Compositor {
  constructor(gl: WebGL2RenderingContext, opts: CompositorOptions);
  resize(width: number, height: number): void;
  /** Renders the plan scaled from plan.canvas to the output size. Preview: to the default framebuffer. Export: to an internal FBO. */
  render(plan: import('../plan/types.ts').FramePlan, sources: FrameSource): void;
  /** Export only: packs the last render into yuv420p BT.709 limited range (W/4 × 1.5H RGBA8 target, top-down rows)
   *  and starts an async PBO readback. Resolves with a view into a pooled buffer valid until the next call+2. */
  readYuv420(): Promise<Uint8Array>;
  /** Tests: synchronous RGBA readback (top-down). */
  readRgba(): Uint8Array;
  readonly stats: { drawCalls: number; passes: number; fboBytes: number; lastRenderMs: number };
  dispose(): void;
}

/** W4: cache of textures for text/emoji/image sources, shared by both FrameSource implementations. */
export declare class StaticSources {
  constructor(gl: WebGL2RenderingContext, loadImageBytes: (assetId: string) => Promise<Blob>); // decoded by decodeImage
  /** Rasterizes text and loads images. LRU by key, capped at 256 MB of textures. Text drawn while one of its fonts is
   *  still loading is never cached: the key includes the font epoch (§10.6). */
  prepare(plan: import('../plan/types.ts').FramePlan): Promise<void>;
  get(ref: import('../plan/types.ts').SourceRef): SourceTexture | null;
  dispose(): void;
}

/** W4: the only image decoder. Both windows pass raw bytes (preview: fetch(media://…), export: fs.promises.readFile).
 *  = createImageBitmap(bytes, { imageOrientation: 'from-image', premultiplyAlpha: 'premultiply', colorSpaceConversion: 'default' }):
 *  EXIF orientation applied and ICC profiles (e.g. Display P3 phone photos) converted to sRGB, identically in both. */
export declare function decodeImage(bytes: Blob): Promise<ImageBitmap>;
```

**Per-layer pipeline** (W4; R§12.1 conventions):
1. The source (YUV→RGB with the texture's matrix and range; the texture's rotation applied in sampling; the P1 matte multiplied in) goes to a premultiplied RGBA layer FBO at the source's upright size, capped at 2× the output size. Crop is applied there.
2. Chroma key.
3. Colour passes (uber).
4. Effects in order (ping-pong).
5. Mask in layer space.
6. Transformed draw (`layerMatrix`, bilinear plus mipmaps when minifying more than 2×) into the canvas-sized layer target.
7. Blend into the accumulator with opacity: the fixed-function fast path for normal, add, multiply and screen; otherwise a ping-pong shader (R§12.5).
8. `blurPx` (from animations) is a Gaussian on the layer before the blend.

**Transitions:** render `from` and `to` into two canvas-sized FBOs, run the transition program, then blend normally.

**Adjust layers:** run on a copy of the accumulator.

**Final pass:** preview outputs RGB directly to the canvas (`{alpha:false}`); export packs YUV420.

**Resolution independence:**
- Per-clip effects run in layer space; their sizes are fractions of the **layer** FBO height. Adjust-layer effects and transitions use the **output** height.
- `px@1080` parameters scale by `uRes.y / 1080`. Kernels with texel offsets (Sobel in `neon-edge`, sharpen, the chroma-key edge denoise) scale their offsets by the same factor, so ½ and ¼ preview quality look like the export rather than having thinner or thicker edges.
- The compositor maps plan canvas coordinates to the output with a per-axis `uOutScale = (outW/canvasW, outH/canvasH)`. The axes differ by at most 0.5%, because export sizes round to multiples of 8 and 4 (§9.3); that sub-pixel stretch is accepted.

**Formats:** FBOs are RGBA8. Use RGBA16F, when `EXT_color_buffer_float` is present, for blur and bloom chains only.

**Contexts:** one WebGL2 context per window: the preview canvas in the editor, which also renders the asset panel's hover tiles (`renderTile`, §8.6), and one `OffscreenCanvas` in the export window. Chromium keeps about 16 live contexts per renderer and drops the oldest, so no component creates its own. The editor recreates its compositor on `webglcontextlost`; in the export window a lost context fails the job with `EGPU`, and the user retries.

### 7.4 ColorAdjust → UberParams mapping (W3, `shared/render/plan/color.ts`)

| ColorAdjust (−1..1 unless noted) | Uniform |
|---|---|
| exposure | `exposure = 2·v` (EV) |
| brightness | `brightness = 0.6·v` |
| contrast | `contrast = 0.6·v` |
| saturation | `saturation = 1 + v` (0..2) |
| vibrance | `vibrance = v` |
| temperature / tint | `temp = 0.8·v` / `tint = 0.6·v` |
| hue | `hueDeg = 180·v` |
| highlights / shadows | `highlights = v` / `shadows = v` |
| whites / blacks | `whites = v` / `blacks = v`. W4 adds them to the R§12.2 shader right after highlights/shadows as `c += 0.15·(blacks·(1−c)³ + whites·c³)`, which is monotonic for \|v\| ≤ 1 and neutral at 0 |
| clarity (P1) | `ColorPass.clarity = v`: a local-contrast pre-pass (unsharp mask with σ = 0.02·H, amount 0.5·v) before the uber math |
| fade (0..1) | `fade = 0.6·v` |
| vignette (−1..1) | `vignette = v`, `vigSoft = 0.6` |
| grain (0..1) | `grain = v` |
| sharpen (0..1) | `sharpen = v` |
| (not exposed in v1) | `lift = 0`, `gamma = 1`, `gain = 1`, `mono = 0`, `sepia = 0`, `split* = 0` (filter presets use mono, sepia and split) |

Filter preset params in `shared/catalog/filters.ts` are written directly as `Partial<UberParams>` in shader units (R§12.3). Intensity lerps each from neutral.

---

## 8. Preview strategy

### 8.1 Decision
- **Video:** mediabunny (`Input` + `UrlSource('media://asset/<id>/preview')` + `VideoSampleSink`) decodes in **one dedicated Worker**. Frames are copied out as planes (`VideoFrame.copyTo`, native I420/NV12), transferred to the main thread, uploaded to R8/RG8 textures, and converted by **our** YUV shader in the shared compositor.
- **Audio:** an `AudioContext` is the **master clock**. mediabunny `AudioBufferSink` decodes into `AudioBuffer` chunks, and `AudioBufferSourceNode`s are scheduled ahead.
- **Not used:**
  - `<video>` elements: inexact seeks, per-element clocks, silent 0×0 failures (R§6.3, R§8).
  - Chromium's internal YUV→RGB: unknown matrix and range, which would break parity with export (D4).
  - A SharedArrayBuffer ring: COOP/COEP complexity is not needed in v1.

### 8.2 Why
- WebCodecs gives frame-exact access to the frame at time t (floor PTS). OpenCut, Diffusion Studio and Remotion's new `<Video>` all converged on it (R§5).
- Chromium's own codecs on this machine are software-only and cover H.264, VP9 and AV1. Everything else gets an edit-friendly transcode (F04), which also guarantees fast seeks (`-g 12 -bf 0` gives 3–6 ms; R§6.4).
- Copying planes and converting in our shader gives preview/export colour parity, verified by the golden-frame PSNR test (§16, T-PARITY).

### 8.3 Pipeline
```
rAF tick (main thread, PreviewEngine)
  t = clock.now()                                  // audio-clock derived when playing; playhead when paused
  plan = buildFramePlan(project, t, 'preview')     // < 0.3 ms
  need = plan's video SourceRefs (assetId, clipId, frame) + lookahead (next 3–8 frames while playing)
  decodeClient.request(need)                        // postMessage, generation-tagged
  sources.updateFromWorker()                        // the decoded frame at each ref's slot mid-point (§6.1)
  await staticSources.prepare(plan)                 // text/emoji/images (cached; normally a no-op)
  compositor.render(plan, previewSources)
  playheadStore.setState({ t }) (throttled to 30 Hz for React; timeline canvas reads every frame)

every 100 ms while playing, and on seek
  upcoming = clipsInRange(project, t, t + 1.5 s, video)   // includes transition handles
  decodeClient.preroll(upcoming)                    // readers opened and decoded to their first frame before the cut
```

**Decode worker (`src/engine/decode.worker.ts`):**
- Keeps an LRU of up to 8 `Input`s, keyed by **URL**. Preview URLs are versioned (§11): when an asset's preview file changes (the copy finished, or a re-transcode), the old `Input` and its readers are dropped instead of reading the new file at stale byte offsets.
- **Readers** are pooled per asset, at most 12 open in total. A request `(assetId, frame, clipId)` goes to a reader whose next frame is at or shortly before `frame` (within 2 s) and that serves no other layer in the same tick; `clipId` only breaks ties.
  - Consecutive clips cut from one source (split, then delete a middle part) keep decoding seamlessly instead of re-seeking at every cut. Keying readers by `(assetId, clipId)` would seek at every split point during playback.
  - Two layers of one asset at different times (a transition after a split) get two readers.
- **Pre-roll:** `preroll(upcoming)` opens or reassigns readers for clips that start within the next 1.5 s and decodes them up to their first frame, so a cut never waits for a keyframe seek. Readers unused for 2 s are closed.
- **Playback:** each reader runs a forward async iterator, `sink.samples(startSec)`, keeping a queue of 4–8 decoded frames ahead of the requested time.
  - When the request jumps backwards, or forwards by more than 2 s, it restarts the iterator.
  - Otherwise it drains forward (OpenCut's video-cache pattern, R§5.1).
  - At high rates (§6.1) it uses a `getSample` per frame instead.
- **Paused / scrubbing:** it uses `sink.getSample((frame + 0.5) / R)`, the slot mid-point (§6.1).
  - A **generation counter** drops stale results.
  - While dragging the playhead, the newest request wins and intermediate ones are cancelled.
- **Per decoded sample:**
  1. `frame = sample.toVideoFrame()`.
  2. If `frame.format ∈ {I420, NV12}`, call `frame.copyTo(buf)` with the plane layout; otherwise `copyTo(buf, {format:'RGBA'})`.
  3. `frame.close()` and `sample.close()`, **always**.
  4. Transfer the `ArrayBuffer`.
  - Buffers come from a per-reader pool that the main thread returns after upload.
- **Timestamps:** subtract `await track.getFirstTimestamp()` from every sample timestamp, so source time 0 is the first frame. Export anchors its grid at `asset.startOffset`, the same frame as seen by ffmpeg (§9.4). MP4s whose edit list trims content at the start are always transcoded (§10.1), because there the two demuxers may disagree about which frame comes first.
- **Rotation:** report `track.rotation` with each frame; PreviewSources puts it on the `SourceTexture` and the compositor applies it. Transcoded previews are already upright, with rotation 0.

**PreviewSources (`src/engine/PreviewSources.ts`):**
- Holds the current uploaded `SourceTexture` per `(assetId, clipId)`, as 3 textures reused via `texSubImage2D`.
- If the needed frame is not decoded yet, it keeps the previous texture (no stall) and increments `stats.lateFrames`.
- When paused it waits up to 250 ms for an exact frame before drawing.
- Matrix and range come from `MediaDerived.preview.color` when it decodes a preview copy, and from `asset.video.effectiveColor` when it decodes the original (D4).
- While a needed copy is still being made, it decodes the original if `MediaDerived.preview.interim === 'original'`; otherwise it returns `null` and the player draws a "Preparing n%" placeholder for that layer.

**Audio engine (`src/engine/AudioEngine.ts`):**
- `ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })`.
- **Clock:**
  - **Pre-roll:** on play from `T0`, the clock starts when the first 0.5 s of audio of every active segment is decoded, or after 300 ms at most: `ctxT0 = ctx.currentTime + 0.05`.
  - Each rAF reads `ts = ctx.getOutputTimestamp()`, computes the context time audible right now as `a = ts.contextTime + (performance.now() − ts.performanceTime) / 1000`, then `now = T0 + (a − ctxT0 + settings.avOffsetMs / 1000) × shuttleRate`.
    - `getOutputTimestamp` already accounts for the output latency, so it is not subtracted again. When it is unavailable or returns zeros, fall back to `ctx.currentTime − (ctx.outputLatency || ctx.baseLatency)`.
    - `performance.now()` only interpolates between audio-clock updates; it is never a second media clock.
  - `now` is slew-limited: it never runs backwards, and corrections above 2 ms per frame are spread over 100 ms.
  - The video frame shown is the one for `now`, which therefore matches what is audible.
  - **Degraded clock:** if `ctx.state !== 'running'`, or the audible time has not advanced for 200 ms while playing (device removed, PipeWire sink switch), the engine continues on `performance.now()`, shows a "No audio output" chip, and returns to the audio clock on `statechange`. Otherwise video would freeze with the audio device. `getStats().clockMode` reports `'audio' | 'fallback'`.
- **Scheduler:** runs every 100 ms (`setInterval`, plus a check on each rAF). It covers `[now, now + 1.5 s]` using `buildAudioPlan(project, now, now + 1.5 s)`.
  - For each segment, it fetches decoded `AudioBuffer`s with `AudioBufferSink.buffers(…)` (main thread, mediabunny; audio decoding is cheap) from `MediaDerived.audio[segment.audioStream]`: the original's stream when its codec is preview-safe, else the derived WAV (§10.4). Buffers are cached in 2 s chunks per `(assetId, stream, file)`.
  - **Stream time:** source time `s` plays the sample at `firstTs + s + asset.startOffset − audio.startTime`, where `firstTs` is mediabunny's first timestamp of that track (0 for a derived WAV). The A/V offset inside a file therefore comes from ffprobe in both pipelines (export uses the same expression, §9.4), not from each demuxer's own edit-list handling. Times before the stream's first sample are silence. T-AUDIOOFFSET checks that both pipelines decode the same samples.
  - It creates `AudioBufferSourceNode → GainNode → masterGain → destination`, calling `start(when, offset, dur)`. The chunks of one segment are scheduled back to back at exact sample-frame times.
  - A node whose `when` has already passed is started as `start(ctx.currentTime, offset + lateness)`. Starting it late with its original offset would shift that whole chunk's audio against the video.
  - **Channels:** Web Audio's speaker rules upmix mono to both channels at unity and downmix 5.1 to `L + 0.7071·(C + Ls)`. Every ffmpeg audio path reproduces exactly these matrices (D19).
- **Gain:** sample `clipGainAt(project, clipId, t)` at 100 Hz into `gain.setValueCurveAtTime(curve, when, dur)`, one curve per chunk node, after `cancelScheduledValues`. This covers volume keyframes, fades (linear in amplitude), mute and track mute.
- **Speed:**
  - `preservePitch=false`: `source.playbackRate = rate`.
  - `preservePitch=true` and `rate≠1`: play the **stretched** derived file `media://asset/<id>/stretched/<stream>/<rate>?v=<version>`, a 48 kHz stereo WAV of the whole stream run through `atempoChain(rate)` in main (§10.4), at playbackRate 1. It maps `stretchedT = (s + asset.startOffset − audio.startTime) / rate`. WAV, not AAC, so there is no encoder priming to compensate. Until it is ready, play with playbackRate (pitch-shifted) and show a small "preparing audio" chip on the clip.
- **Edits during playback:** reschedule from `now`, stop any nodes not in the new plan, and keep a 30 ms de-click ramp on stop and start.
- **Shuttle:**
  - J/L step through ±1×, 2×, 4× and 8×; K stops.
  - Above 2× forward, or at any reverse rate, audio is muted.
  - Reverse shuttle steps video with `getSample` per frame, best effort.

**Preview resolution and quality:**
- The canvas backing size is the CSS size × `devicePixelRatio`, capped at the canvas resolution.
- Quality Half and Quarter divide it by 2 and 4.
- The compositor renders at that size. The plan is always in canvas coordinates.

**The preview context:** `canvas.getContext('webgl2', {alpha:false, antialias:false, premultipliedAlpha:true, preserveDrawingBuffer:false, powerPreference:'high-performance'})`. On `webglcontextlost`, recreate the compositor and re-upload.

### 8.4 Budgets (RTX 3060, 12 cores, 1080p canvas, full quality)

| Scenario | Budget |
|---|---|
| Two 1080p H.264 layers + text + 2 effects | 30 fps steady (≤ 1% late frames over 60 s) |
| Seek (paused, preview-safe file) | first exact frame within 120 ms |
| Scrub dragging | ≥ 20 updates/s |
| Main-thread `render()` | ≤ 8 ms per frame at 1080p for 4 layers |
| A/V drift (shown-frame PTS vs. the audio clock) | ≤ 1 frame |

### 8.5 Pitfalls the implementation must handle
1. **Close every `VideoFrame`/`VideoSample`.** Leaked frames stall decoders. Put an assertion counter in dev builds.
2. **Normalize the first timestamp** in preview, and anchor export at `startOffset` (the video stream's start, not the container's), or they drift apart by 1–5 frames (R§10; measured in §18.1).
3. **Rotation:** a raw VideoFrame is **not** rotated (R§8 B). Report `track.rotation` on the `SourceTexture`; the compositor applies it.
4. **High-refresh displays:** on 144 Hz+ monitors Chromium throttles VideoDecoder (R§5.4). Cap decode-ahead to what is needed and do not tie decode to rAF.
5. **`media://` CORS:** a fetch from `http://localhost:5199` or `app://` needs `Access-Control-Allow-Origin: *` and exposed range headers (R§7.1). mediabunny `UrlSource` relies on Range requests, and the handler must return correct `206` responses.
6. **Silent decode failure:** if `VideoDecoder.isConfigSupported` fails for a "preview-safe" file, mark it for transcode at once (`media.requestTranscode`).
7. **Fit plane uploads to dimensions.** Odd widths have chroma width `ceil(w/2)`. Set `UNPACK_ALIGNMENT = 1` and use the copyTo layout strides.
8. **Do not re-render React at 60 Hz.** The playhead is read outside React (§4.2).
9. **AudioContext suspended:** in Electron it should start running, but call `ctx.resume()` on the first user gesture anyway.
10. **Space after a click:** toolbar and icon buttons must not keep focus after a pointer click (`preventDefault` on `mousedown`), or Space re-activates the last clicked button instead of playing. Buttons focused by keyboard keep their native Space.
11. **Main-thread budget:** the compositor runs on the main thread in v1. During playback React re-renders only the timecode and the ◇ states (30 Hz), never the inspector body or the asset grid. Dev builds log long tasks over 16 ms. Contingency if F11d fails: move `PreviewSources` and `Compositor` into the decode worker with `transferControlToOffscreen`. Neither touches the DOM, so that move needs no API change.
12. **Caches are capped:** decoded thumbnail `ImageBitmap`s (`src/media-cache`) at 200 MB LRU, the text texture cache at 256 MB.
13. **Font readiness:** never rasterize text with a font that is still loading. Bundled and project fonts are awaited on project open, and text cache keys include the font epoch, which bumps whenever a face finishes loading (§10.6). Otherwise a fallback-font bitmap stays cached under an unchanged key.

### 8.6 PreviewEngine API (`src/engine/index.ts`, W5)
```ts
export interface PreviewEngine {
  attach(canvas: HTMLCanvasElement): void;
  detach(): void;
  play(): void; pause(): void; toggle(): void;
  readonly playing: boolean;
  seek(t: Ticks): void;                                  // frame-snapped
  step(frames: number): void;                            // ←/→, Shift ±5
  shuttle(dir: -1 | 0 | 1): void;                        // J / K / L (repeat to accelerate)
  skim(t: Ticks | null): void;                           // preview axis (P1)
  setQuality(q: 'full' | 'half' | 'quarter'): void;
  /** Canvas-px ↔ screen-px mapping for gizmos (W5 player) — includes letterbox offsets and zoom. */
  getViewport(): { scale: number; offsetX: number; offsetY: number; width: number; height: number };
  renderStill(t: Ticks, size?: { width: number; height: number }): Promise<{ width: number; height: number; rgba: Uint8Array }>;
  samplePixel(canvasX: number, canvasY: number): Promise<[number, number, number]>; // eyedropper (pre-chroma source colour of top layer)
  /** Asset-panel hover tiles (effects, transitions, filters): renders a small plan on the preview's own context into an
   *  ImageBitmap, between frames. No component creates its own WebGL context (§7.3). */
  renderTile(spec: { plan: FramePlan; width: number; height: number }): Promise<ImageBitmap>;
  /** P1 source mode: play one asset alone in the player; null returns to the timeline. */
  previewSource(src: { assetId: ID; in?: Ticks; out?: Ticks } | null): void;
  getStats(): { fps: number; lateFrames: number; decodeQueue: number; avDriftMs: number; renderMs: number;
                clockMode: 'audio' | 'fallback'; openReaders: number };
  onEnded(cb: () => void): () => void;
}
export const previewEngine: PreviewEngine;
```

---

## 9. Export strategy

### 9.1 Decision
- **Topology:** a hidden, Node-enabled **export renderer**.
- **Video:** ffmpeg decoders read the **originals** (`yuv420p` rawvideo on stdout). Frames go through the **same shared compositor** on an `OffscreenCanvas` WebGL2 context, are YUV420p-packed in the shader, read back through triple PBOs, and written to an ffmpeg encoder's stdin with drain-aware writes.
- **Audio:** mixed in JS from per-clip ffmpeg `f32le` decodes, using the same gain functions as preview, into a temp file that the encoder muxes.

### 9.2 Why
- **Zero pixel IPC.** Electron IPC costs about 1.6 ms/MB: 1080p RGBA through `invoke` measured 36.7 fps, and 4K would manage about 9 fps (R§6.5).
- **Full codec coverage** from the originals: HEVC 10-bit, ProRes, VFR (R§8 A).
- **Hardware encode** that WebCodecs on Linux cannot do: no AAC, no HEVC encode, no NVENC (R§6.3).
- **Streams to disk.** There is no OpenCut-style whole-file-in-RAM OOM (R§5.1).
- **Same compositor = same pixels.**
- **Never throttled:** `backgroundThrottling:false`, and the loop is promise-driven rather than rAF.
- **Isolation:** an export crash leaves the editor alive.

### 9.3 Export request and dialog mapping
```ts
// shared/ipc.ts (excerpt; full in §11)
export interface ExportRequest {
  project: Project;                     // snapshot at click time (autosave flushed first)
  outputPath: string;                   // absolute; extension from container
  container: 'mp4' | 'mov';
  codec: 'h264' | 'hevc';
  encoder: 'auto' | 'hardware' | 'software';
  resolution: 480 | 720 | 1080 | 1440 | 2160;   // SHORT side
  fps: Rational;
  bitrate: { mode: 'lower' | 'recommended' | 'higher' } | { mode: 'custom'; kbps: number; rc: 'vbr' | 'cbr' };
  audio: { enabled: boolean; kbps: 128 | 192 | 256 | 320 };
  range: { start: Ticks; end: Ticks } | null;   // P1
  colorSpace: 'rec709-sdr';             // shown read-only in P0; P2 adds 'rec2020-hlg' | 'rec2020-pq'
  debug?: { stillsAt: Ticks[]; outDir: string };  // LINCUT_TEST only: write pre-encode RGBA stills (T-PARITY)
}
```
The dialog's fps defaults to `project.canvas.fps`.

**Output size:**
- The short side comes from `resolution`. The long side is `round(short × aspect)`.
- **Width is rounded to a multiple of 8, and height to a multiple of 4.** This is required by the YUV packing (§9.5).
- If the long side would exceed 8192, the short side is reduced until it does not, and the dialog says so.
- **Encoder size limits:** `h264_nvenc` accepts at most 4096 px per side and `hevc_nvenc` 8192; VAAPI limits come from the trial encode. The chain skips an encoder whose limit the output exceeds (2160p 21:9 is 5040×2160, so H.264 uses `libx264`), and the dialog names the encoder that will run. Without this, the NVENC failure looks like a crash and falls back silently to a slow encoder.
- Examples:

| Canvas | Export size |
|---|---|
| 1080p 16:9 | 1920×1080 |
| 1080p 9:16 | 1080×1920 |
| 480p 16:9 | 856×480 |
| 1080p 21:9 | 2520×1080 |

**Encoder chain** (`shared/ffmpeg-args/export.ts`, W6), filtered by `capabilities.encoders[*].available` (tested by a 1-frame trial at startup):

| codec / pref | auto & hardware | software |
|---|---|---|
| h264 | `h264_nvenc` → `h264_vaapi` → `libx264` | `libx264` |
| hevc | `hevc_nvenc` → `hevc_vaapi` → `libx265` | `libx265` |

`av1_nvenc` is never offered on Ampere: the trial encode fails (R§6.8).

**Fallback rules:** an encoder is skipped, and marked failed for the session, only for an **initialisation** failure: it fails to spawn, or exits with an encoder or device error before it accepts the first frame. Output I/O errors (`ENOSPC`, `EACCES`, `EIO`) never trigger a fallback; they end the job with that code. Otherwise a full disk would blacklist NVENC and then fail again in libx264.

**Rate control:**

| Encoder | Lower | Recommended | Higher | Fixed args |
|---|---|---|---|---|
| h264_nvenc | `-cq 26` | `-cq 21` | `-cq 18` | `-preset p5 -tune hq -rc vbr -b:v 0 -profile:v high -bf 2 -spatial-aq 1` |
| hevc_nvenc | `-cq 28` | `-cq 23` | `-cq 20` | same, `-profile:v main -tag:v hvc1` |
| h264_vaapi | `-qp 26` | `-qp 22` | `-qp 19` | `-vaapi_device /dev/dri/renderD128 -vf format=nv12,hwupload` |
| hevc_vaapi | `-qp 28` | `-qp 24` | `-qp 21` | same, `-tag:v hvc1` |
| libx264 | `-crf 24` | `-crf 20` | `-crf 17` | `-preset medium -profile:v high` |
| libx265 | `-crf 28` | `-crf 24` | `-crf 21` | `-preset medium -tag:v hvc1` |
| any, custom | `-b:v {k}k -maxrate {1.5k}k -bufsize {2k}k` (VBR) or `-rc cbr` / `-x264-params nal-hrd=cbr` (CBR) | | | |

**Common arguments:**
```
-hide_banner -nostats -loglevel error -progress pipe:1 -y
-f rawvideo -pix_fmt yuv420p -s {W}x{H} -framerate {num}/{den} -i pipe:0
[-f f32le -ar 48000 -ac 2 -i file:{tmpDir}/audio.f32]
-map 0:v [-map 1:a -c:a aac -b:a {kbps}k -ar 48000]
{encoder args} -g {round(2×fps)} -pix_fmt yuv420p
-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -chroma_sample_location center
[-movflags +faststart] -f {mp4|mov} file:{dir}/{name}.part.{ext}
```
- `+faststart` applies to both mp4 and mov.
- The VAAPI path inserts its `-vf` before the encoder.
- There is **no `-shortest`**. The mixer writes exactly `round(N × tpf × 48000 / TPS)` stereo frames (silence where nothing plays), so both streams already have the right length; `-shortest` can trim the last video frames.
- Every input and output path is passed as `file:<absolute path>` by W2's `input()` helper, in every builder. Otherwise ffmpeg interprets `concat:`, `http:` or a leading `-` in a path from a crafted project file.
- The `.part` file sits next to the target as `{name}.part.{ext}`, and the muxer is named explicitly (`-f`).
- **Preflight:** before spawning anything, check that the target directory is writable and that free space (`fs.statfs`) covers 1.2 × the estimated size plus the temp audio (`duration × 384 kB/s`); otherwise fail with `ENOSPC` before any work is done.

**Size estimate in the dialog:** `bitsPerPixel × W × H × fps × duration`. bpp per preset:

| Codec | Lower | Recommended | Higher |
|---|---|---|---|
| H.264 | 0.06 | 0.10 | 0.16 |
| HEVC | 0.04 | 0.065 | 0.10 |

Add audio as `kbps × duration`, and show it as "≈ N MB".

### 9.4 Runner algorithm (`src/export-window/runner.ts`, W6)
1. **Prepare (0–2%):**
   - Receive the job.
   - Call the shared font loader (`shared/render/text/fonts.ts`, the same call the editor makes, §10.6). It registers the namespaced bundled and project faces from `ExportJob.fonts`, awaits every family and weight the text clips use, and loads the bundled emoji font. Families that resolve to a fallback are reported as progress warnings.
   - Build the frame count: `N = ceil(duration / tpf(exportFps))`.
   - Create `OffscreenCanvas(W, H)`, the `Compositor({mode:'export'})`, `StaticSources` and `ExportSources`.
2. **Audio (2–10%):**
   - `buildAudioPlan(project, 0, duration)`.
   - Process the timeline in 10 s windows. Each active segment has a streaming `PcmReader`, which is ffmpeg decoding that clip's source range from stream `n = asset.audioStreams[segment.audioStream].ordinal`:
     ```
     ffmpeg -nostdin -v error -ss {startOffset − formatStart + srcStartSec} -i file:{orig} -t {srcDurSec} -map 0:a:{n}
       -af "aresample=48000,{panFilter(layout)},{atempoChain(rate) | asetrate=48000*{rate},aresample=48000},aformat=sample_fmts=flt:channel_layouts=stereo"
       -f f32le pipe:1
     ```
     - **Seek target:** ffmpeg's input `-ss` is relative to the container start, so this decodes from absolute `startOffset + s`, the same sample the preview plays for source time `s` (§8.3). If that instant precedes `audio.startTime`, the reader emits the difference as leading silence.
     - **Resample first.** `asetrate` reinterprets the current sample rate, so on a 44.1 kHz source a bare `asetrate=48000*rate` plays 8.8% fast (measured: 1.8375 s instead of 2.000 s).
     - **Channels** (`panFilter`, matrices from `shared/render/plan/channels.ts`, D19): mono `pan=stereo|c0=c0|c1=c0`; stereo passthrough; quad `pan=stereo|c0=0.5*c0+0.5*c2|c1=0.5*c1+0.5*c3`; 5.1 `pan=stereo|c0=c0+0.7071*c2+0.7071*c4|c1=c1+0.7071*c2+0.7071*c5` (LFE dropped, as Web Audio does); other layouts use ffmpeg's default with a warning. Never leave the upmix to `aformat`: it is −3 dB for mono (measured).
     - `atempoChain(rate)` (W2) splits the rate into factors within 0.5–2.0 when `preservePitch`. Clips that preview from a stretched or processed WAV (D20) read that WAV instead, at `-ss (s + startOffset − audio.startTime)/rate`, with no further filters. The runner generates a missing WAV into its temp dir with the same W2 builder.
     - Readers run with concurrency ≤ 4 and are reused across contiguous segments of one asset and stream.
   - Mix: `mix[i] += sample × clipGainAt(project, clipId, t)`. The gain is evaluated every 10 ms and linearly interpolated, exactly like the preview curve. Clamp to [−1, 1].
   - Append to `{tmpDir}/audio.f32`, exactly `round(N × tpf × 48000 / TPS)` frames in total.
   - When `audio.enabled` is false, skip this step and the audio input. When it is true and nothing is audible, write silence of that length, so every export has an audio track of the right duration.
3. **Video (10–99%), for n = 0..N−1:**
   1. `t = n × tpf`, then `plan = buildFramePlan(project, t, 'export')`.
   2. `await exportSources.prepare(plan)`.
      - Each video `SourceRef` is served by a `VideoDecoderProc`. Decoders are pooled per asset like preview readers: a clip whose first frame continues where an open decoder of that asset stands (a split) reuses it. A new decoder opens about 1 s before the clip's first use (and before the transition window) and is killed after its last use.
      - **Recipe (D18; built by W2's `videoDecodeArgs`, which frame extraction also uses).** Let `R = asset.video.conformFps`, `s0 = round(startOffset × R)` (the stream's first slot on the file's absolute 1/R grid) and `m = max(0, firstFrame − round(R × 1 s))` (one second of pre-roll slots):
        ```
        ffmpeg -nostdin -v error [-hwaccel cuda] -copyts
          -ss {max(0, (s0 + m − 0.5)/R − formatStart)} -i file:{orig} -map 0:v:0
          -vf "fps={R}:start_time={(s0 + m)/R}{conformFilters(asset, 'export')}[,scale=w:h:flags=bicubic],format=yuv420p"
          -fps_mode passthrough -f rawvideo pipe:1
        ```
        - Output frame `j` is conform-grid frame `m + j`, for CFR and VFR sources alike; on VFR sources it matches the preview copy's conform slot for slot (verified, §18.1).
        - Seeking half a slot early keeps the frame that is on screen at the slot. Seeking to the source time itself drops it, and an unanchored grid after the seek, or ffmpeg's default output-side frame-rate sync, shifts every frame when the video stream starts after the container (all three measured).
        - The pre-roll lets `fps` and `yadif` settle, so VFR gaps or deinterlacing near the seek point never change the frames used.
      - The decoder reads frames sequentially and advances (discarding frames) to `j = ref.frame − m`. The same frame is kept when the index does not change (slow motion), and frames are skipped for fast motion. At high rates (§6.1) it reopens with a new seek per output frame.
      - `conformFilters(asset, 'export')` adds deinterlacing and the HDR tone map exactly as in the preview copy (D17). Scale down only if the source is more than 2× the needed size.
      - The 3 planes upload to R8 textures with matrix/range from `asset.video.effectiveColor` (bt709/tv after a tone map).
      - `-hwaccel cuda` is used when capabilities report it; decoding falls back to software when the process fails in its first second.
      - Images load through W4's `decodeImage(new Blob([await fs.promises.readFile(path)]))`, the same decoder and options the preview uses.
   3. `compositor.render(plan, exportSources)`.
   4. `buf = await compositor.readYuv420()` (triple-buffered: frame n renders while n−2 reads back).
   5. `await encoder.write(buf)`, which honours `drain`, and rejects on EPIPE or encoder exit.
   6. Post progress every 10 frames: `{framesDone, framesTotal, fps, etaSec}`.
4. **Finalize (99–100%):**
   - `stdin.end()`, then await exit code 0, then rename `.part.{ext}` to the final name, and delete the temp dir.
   - Probe the output with ffprobe as a sanity check: duration within 1 frame and streams present.
5. **Fallback:** if the encoder fails to initialise (spawn failure, or an encoder/device error before it accepts the first frame; §9.3), mark that encoder failed for this session, restart **step 3** with the next encoder in the chain, and report `fellBackFrom`. I/O errors end the job instead.
6. **Cancel:**
   - Main sends `exportwin:cancel`.
   - Kill all children with SIGTERM, then SIGKILL after 2 s.
   - Delete the `.part` file and the temp files, then report `cancelled`.
7. **Crash safety:** the runner reports every child PID to main as it spawns and reaps them (`exportwin:pids`). If the export renderer dies or hangs (`render-process-gone`, or `unresponsive` for 10 s), ExportHost kills those PIDs, deletes the `.part` and temp files, and reports `error` with code `ECRASH`. The OS does not kill the children of a dead renderer.

### 9.5 YUV420 packing (W4 `shaders/yuv-out.ts` + `readback.ts`)
**Target:** an RGBA8 FBO of width `W/4` and height `1.5H`. Read back top-down (the shader flips rows), it is exactly one yuv420p frame of `W·H·1.5` bytes:
- Rows `0..H−1` are Y, 4 luma samples per texel.
- Rows `H..H+H/4−1` are U: each FBO row of W bytes holds two consecutive U rows of W/2 bytes.
- Rows `H+H/4..1.5H−1` are V, packed the same way.

**Conversion** (BT.709, limited range):
- `Y = 16 + 219·(0.2126R + 0.7152G + 0.0722B)`
- `Cb = 128 + 224·(B − Y′)/1.8556`
- `Cr = 128 + 224·(R − Y′)/1.5748`

Here Y′ is the full-range luma (0..1). Chroma is the average of the 2×2 block, which is **centre** siting, not the H.264 default "left" (v1 of this spec called it left/top). The encoder is told so with `-chroma_sample_location center`; a player that ignores the flag shifts chroma by a quarter pixel, which is invisible. Values are written as `/255` normalized bytes with round-to-nearest.

**Readback:**
1. `readPixels(0, 0, W/4, 1.5H, RGBA, UNSIGNED_BYTE, 0)` into `PIXEL_PACK_BUFFER` `pbo[n%3]`.
2. `fenceSync`.
3. Poll `clientWaitSync(…, 0, 0)` on later ticks, with `await` on a `MessageChannel` microtask (not `setTimeout(0)` clamping).
4. `getBufferSubData` into a pooled `Uint8Array`.

### 9.6 Export pitfalls checklist
- The encoder must not be fed RGBA, and do not let ffmpeg auto-convert.
- Always write the bt709 tags (R§10).
- Odd source dimensions have chroma plane width `ceil(w/2)`.
- `out_time_ms` from `-progress` is in µs. Use frames written as the progress number instead (R§7.6).
- Never buffer the whole output. Write `.part` and rename on success.
- Apply `startOffset` consistently: ffmpeg's input `-ss` is relative to the **container** start (`formatStart`), not to the video stream's first frame, so every seek adds `startOffset − formatStart`, and the `fps` grid is pinned to the stream start with `-copyts` (§9.4).
- **VFR:** the preview copy and the export decoder both conform to `conformFps` on the file's absolute grid (§9.4, §10.3), so both pick identical frames. An unpinned `fps` after a mid-file seek, or `-fps_mode cfr` on the output, would not.
- **Interlaced and HDR sources** go through `conformFilters` in export too; v1 of this spec deinterlaced and tone-mapped only the preview copy, so iPhone HLG footage would have exported washed out.
- **Alpha in video sources** is dropped identically in both paths in P0 (`format=yuv420p`); the P1 matte stream restores it.
- **Audio:** resample before `asetrate`, map channels with `panFilter`, select streams with `-map 0:a:{ordinal}` (§9.4).
- **NVENC sessions:** limit to 1 export at a time, and pause NVENC preview-transcode jobs during export (JobQueue priority).
- **Fonts:** run the shared font loader before frame 0 (§10.6), or text renders in a fallback font.
- **Hidden window GPU context:** WebGL on an `OffscreenCanvas` is independent of window visibility. Verify `gl.getParameter(RENDERER)` is not SwiftShader, and report it in diagnostics.

---

## 10. Media pipeline and caches

### 10.1 Import (W2 `media/service.ts`)
1. Expand the paths. Recurse into folders by extension: video `mp4 m4v mov mkv webm avi mts m2ts 3gp`, audio `mp3 m4a aac wav flac ogg opus`, image `png jpg jpeg webp bmp gif avif`. P1 adds `heic heif` (converted to a cached PNG with `heif-convert` when present; ffmpeg 6.1 cannot read HEIF), `cube` (kind `lut`) and `ttf otf woff2` (kind `font`). GIF is treated as an image (first frame) in v1. ffprobe runs with concurrency 4.
2. **ffprobe** (R§7.2 `parseProbe`, extended to fill `MediaAsset`):
   - `rotation` comes from the Display Matrix.
   - Display size has rotation and SAR applied.
   - `fps` is `avg_frame_rate`; `conformFps` is `fps` for CFR and `snapFps(avg)` for VFR.
   - `isVFR` uses the r/avg heuristic, confirmed with `vfrdet -t 10` if the heuristic flags it.
   - `startOffset` is the primary stream's `start_time` (video, else audio); `formatStart` is `format.start_time`; each `AudioInfo.startTime` is its own stream's `start_time`. They differ whenever the video starts after the audio (B-frame delay without an edit list, camera and TS files), and §9.4 needs all three.
   - `audioStreams` lists every audio stream in container order with its `ordinal`. `-map 0:a:{ordinal}` is the only form any builder uses: the absolute stream index in `-map 0:a:N` picks the wrong stream or none (`0:a:1` fails on an ordinary MP4 whose audio is stream 1, and with `?` it silently drops the audio; measured).
   - `effectiveColor` is resolved here, once (`shared/model/color.ts`).
   - Images are classified by codec (`png, mjpeg, webp, bmp, tiff, gif`) or `format_name` containing `image2`/`_pipe`. Their display size applies the EXIF Orientation tag (orientations 5–8 swap width and height), read by `media/scan.ts`. ffprobe does not report it, while both windows' decoders apply it (`imageOrientation: 'from-image'`), so a phone photo would otherwise lay out stretched.
3. **Fingerprint:** sha1 of the 8-byte size plus the first 1 MiB plus the last 1 MiB.
4. **Register** `assetId → path` (and derived files) in the protocol allowlist.
5. **Decide preview mode:**
   - **Use the original (`source: 'original'`) only when all hold:**
     - video codec is h264, vp9 or av1, 8-bit, 4:2:0 (`yuv420p`/`yuvj420p`/`nv12`);
     - ≤ 1920×1080 (by area);
     - CFR;
     - progressive;
     - SDR (transfer not PQ/HLG);
     - GOP ≤ 2 s (from a quick keyframe scan of the first 10 s, using `-skip_frame nokey`);
     - the container is mp4/mov/m4v/webm/mkv, with no content-trimming edit list (MP4/MOV whose video `elst` starts more than half a frame after the first sample's composition time; read by `media/scan.ts`) and, for Matroska/WebM, a Cues element (without one, every seek scans the file).
   - **Otherwise transcode** (`source: 'transcode'`), recording `reason` (e.g. `"hevc"`, `"prores"`, `"vfr"`, `">1080p"`, `"long-gop"`, `"interlaced"`, `"hdr"`, `"edit-list"`, `"no-cues"`).
   - **Interim preview** while the copy is made: `interim: 'original'` when every reason is `>1080p`, `long-gop`, `vfr` or `no-cues` and the codec is h264/vp9/av1 8-bit 4:2:0 (seeks are slow, and VFR frame times differ until the copy is ready); otherwise `'placeholder'`.
   - **Audio** is judged per stream and independently of video: a stream whose codec is aac, mp3, opus, vorbis or flac previews from the original; any other (`pcm_s24le` in MOV, `ac3`, …) gets a derived `audio_<ordinal>.wav` (§10.4), and so does an audio-only file with such a codec.
   - **Images** need no preview copy.
   - The renderer double-checks with `VideoDecoder.isConfigSupported`. On failure it calls `media.requestTranscode(assetId)`.
6. **Queue jobs** (§10.2): preview transcode (if needed), derived preview audio (if needed), thumbnails (pass 1 keyframes, then pass 2 exact), and peaks (if audio).

### 10.2 JobQueue (W2 `media/jobs.ts`)

| Job type | Concurrency | Priority |
|---|---|---|
| `transcode` (NVENC) | 1 (0 while an export runs) | high for assets on the timeline |
| `transcode` (x264 fallback) | 2, `-threads 4`, `nice 10` | |
| `thumbs` | 2 | |
| `peaks` | 2 | |
| `audio` (preview WAV, stretch, P1 processed) | 2 | high for clips on the timeline |
| `frame` | 2 | |

- Every job has an id, a type, an assetId, a status (`queued | running | done | error | cancelled`), a progress 0..1 and an error.
- CPU work that is not an ffmpeg child (peaks reduction, fingerprint hashing, sheet metadata) runs in the `workers/cpu.ts` thread (D16).
- Closing a project lowers its jobs to background priority. Removing an asset that no project uses cancels its jobs.
- Updates emit `jobs:update` and `media:derived`.
- Cancelled with SIGTERM.
- Results are written atomically to the cache (tmp + rename).
- On app start, a cache hit (same fingerprint and same args version) makes a job instantly `done`.

### 10.3 Preview transcode args (`shared/ffmpeg-args/media.ts`, W2; R§7.3)
```
ffmpeg -hide_banner -nostdin -y [-hwaccel cuda] -i file:{orig} -map 0:v:0 -an
  -vf "{fps={conformFps} if VFR}{conformFilters(asset, 'copy')},scale=-2:'min(1080,ih)':flags=bicubic,format=yuv420p"
  -fps_mode passthrough
  -c:v h264_nvenc -preset p4 -tune ll -rc vbr -cq 23 -g 12 -bf 0 -forced-idr 1     (fallback: libx264 -preset veryfast -tune fastdecode -crf 20 -g 12 -bf 0)
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv
  -avoid_negative_ts make_zero -movflags +faststart
  -progress pipe:1 -nostats file:{cache}/preview.{v}.mp4
```
- **Video only.** Preview audio never comes from the copy: it is the original's stream when its codec is preview-safe, else a derived WAV (§10.1, §10.4). Re-encoding AAC into the copy adds encoder priming, and `-avoid_negative_ts make_zero` then moved the video start by 26 ms relative to the audio (measured), changing the in-file A/V offset that both pipelines take from the original's ffprobe values.
- **No output-side frame-rate sync.** Always `-fps_mode passthrough`; the `fps` filter alone conforms VFR. v1 of this spec used `-fps_mode cfr -r avg`, which padded the copy with 6 duplicates of the first frame on a file whose video starts after the container (measured), shifting every preview frame against export.
- **`conformFilters(asset, target)`** (W2, D17) returns, in this order: `yadif=mode=0` if interlaced; the HDR tone map (R§7.3, ending in BT.709 tv) if `hdr`; and, for `target = 'copy'` only, a conversion to BT.709 limited range when `effectiveColor` is not already that (`scale=in_color_matrix={m}:in_range={r}:out_color_matrix=bt709:out_range=tv`). Export calls it with `'export'`, without the matrix conversion, because its shader uses `effectiveColor`. The copy is therefore always BT.709 tv, recorded in `MediaDerived.preview.color`. Tagging a BT.601 or full-range source as BT.709 without converting it, as v1 did, shifts colours between preview and export.
- `{v}` is the cache version (fingerprint plus args version), so the preview URL changes whenever the file behind it does.
- **Height ≤ 1080.** The research suggested 540p proxies (R§7.3), but a 1080p canvas preview at full quality needs 1080. P1 proxy mode adds 540/720 choices. NVENC handles this cheaply (1.6 s for 20 s of 1080p).
- **Never retime CFR sources.** Frame `k` of the preview file is source frame `k`, because the copy starts at the stream's first frame and the preview subtracts the first timestamp.
- The tonemap chain (zscale/hable, R§7.3) runs only for HDR sources.
- Rotation is applied by ffmpeg's autorotate, so the preview is upright (rotation 0).

### 10.4 Other derived files

| File | Args | Output |
|---|---|---|
| **Thumbs**, pass 1 | `-skip_frame nokey -i {orig} -vf "fps=1,scale=-2:56,tile=10x10" -fps_mode passthrough -q:v 5 thumbs_k_%03d.jpg` | sheet metadata JSON `{tileW, tileH:56, cols:10, rows:10, every: 1 s, count}` |
| **Thumbs**, pass 2 (exact, tiers every 1 s / 5 s / 20 s) | `-i {preview or orig} -vf "fps=1/{every},scale=-2:56,tile=10x10" -q:v 5 thumbs_{every}_%03d.jpg` | Use `-hwaccel cuda` for >1080p. The renderer picks the tier closest to one tile per clip-width-of-tile |
| **Peaks** | `-i file:{orig} -map 0:a:{ordinal} -ac 1 -ar 8000 -f s16le pipe:1`, reduced in the CPU worker to Int8 min/max pairs at 100 peaks/s | `peaks_{ordinal}.bin` + `{peaksPerSec:100, length}`. The renderer builds mipmaps (25/s, 6/s) |
| **Preview audio** (stream codec not preview-safe) | `-i file:{orig} -map 0:a:{ordinal} -af "aresample=48000,{panFilter}" -c:a pcm_s16le -ar 48000 -ac 2 audio_{ordinal}.wav` | Starts at the stream's first sample; no priming. About 11 MB per minute |
| **Stretched audio** (`rate`, preservePitch preview) | `-i file:{orig} -map 0:a:{ordinal} -af "aresample=48000,{panFilter},{atempoChain(rate)}" -c:a pcm_s16le -ar 48000 -ac 2 stretched_{ordinal}_{rate}.wav` | One per (asset, stream, rate); WAV avoids AAC priming offsets; LRU-evicted at 2 GB of stretched files |
| **Processed audio** (P1: normalize, denoise, enhance voice, voice FX) | the same input, with the chain W2 builds from `AudioFx` (never a filter string sent by the renderer) → `processed_{ordinal}_{hash}.wav` | Played by the preview and read by export (D20) |
| **Frame extract** (cover; P1 freeze) | the §9.4 decoder recipe (`videoDecodeArgs`, the same W2 builder export uses) with `,scale=-2:'min(2160,ih)'`, keeping output frame `index − m` as `{out}.png` | Picks the same frame as the plan's `frame` index |

### 10.5 Cache layout (W2 `paths.ts`)

| Purpose | Default (XDG) | Env override |
|---|---|---|
| Data (projects) | `$XDG_DATA_HOME/lincut` → `~/.local/share/lincut` | `LINCUT_DATA_DIR` |
| Cache | `$XDG_CACHE_HOME/lincut` → `~/.cache/lincut` | `LINCUT_CACHE_DIR` |
| Config | `$XDG_CONFIG_HOME/lincut` → `~/.config/lincut` | `LINCUT_CONFIG_DIR` |
| State (logs) | `$XDG_STATE_HOME/lincut` → `~/.local/state/lincut` | `LINCUT_STATE_DIR` |

```
~/.local/share/lincut/projects/<projectId>/project.json, cover.jpg, media/, snapshots/
~/.local/share/lincut/projects/index.json          (summaries from each save's ProjectHeader)
~/.local/share/lincut/trash/<projectId>/           (+ trash.json with deletedAt)
~/.cache/lincut/media/<fingerprint>/preview.<v>.mp4, preview.json, thumbs_*.jpg, thumbs.json, peaks_*.bin, peaks.json,
                                    audio_*.wav, stretched_*.wav, processed_*.wav
~/.cache/lincut/export-tmp/<jobId>/
~/.config/lincut/settings.json, window-state.json (window bounds), capabilities.json
~/.local/state/lincut/logs/main.log
```
The settings dialog shows the cache size and a "Clear cache" button, which deletes `media/*` not referenced by **any project** in the projects folder; main knows their fingerprints from `index.json`. "Open project" alone would throw away every other project's copies. The cache is also LRU-limited to `settings.cacheLimitGB` (default 20), evicting unreferenced entries first. Derived files are always regenerable.

### 10.6 Fonts (W2 `media/fonts.ts` + W3 `catalog/fonts.ts` and `text/fonts.ts`)
- **System fonts:** `fc-list --format '%{family[0]}\t%{style[0]}\t%{weight}\t%{slant}\t%{fontformat}\t%{file}\n'` → `FontFamily[]`.
  - Keep only `TrueType` and `CFF`; Chromium cannot draw PCF, BDF or Type 1 fonts.
  - Group by the first family name (plain `fc-list : family` prints comma-joined localized aliases), list numeric weights, and sort.
- **Bundled fonts** (OFL, `assets/fonts/*.woff2` + `OFL.txt`): Inter, Montserrat, Poppins, Bebas Neue, Oswald, Playfair Display, Lobster, Pacifico, Permanent Marker, Bangers, Roboto Slab, Noto Sans Arabic.
- **Namespacing:** bundled fonts are registered as `FontFace("LinCut <Family>")`, P1 imported fonts as `"LinCut Asset <id>"`, and the UI chrome uses its own `"LinCut UI"` face (W7's CSS, the same Inter files). Text styles store the display name plus `fontSource`. Inter is also installed system-wide on the target machine. With a shared family name, the editor could rasterize with system Inter while its FontFace is still loading and the export window with the bundled file, and the UI's CSS `@font-face` could shadow either.
- **One loader:** `shared/render/text/fonts.ts` (W3) registers the faces and awaits `load()` for every family and weight a project uses. The editor calls it on project open and the export runner before frame 0, with the same face list (`ExportJob.fonts`). It keeps a `fontEpoch` counter that bumps whenever a face finishes loading; text cache keys include it. One helper quotes and escapes CSS family names.
- **Missing fonts:** on project open, every `system` family in use is checked against `media.listFonts()`. Missing ones show a banner ("2 fonts missing, substituted with Inter") and are marked in the text inspector's font list. `document.fonts.check()` cannot detect a missing system font, so it is not used for this.
- **Emoji:** the bundled OFL **Noto Color Emoji COLRv1** build (a few MB, registered as `"LinCut Emoji"`). It scales cleanly to any size and is identical on every machine. The system font may be absent, or may be the CBDT bitmap build that blurs above its 136 px strike. Diagnostics still report the system font.

---

## 11. IPC API surface (FROZEN)

**Conventions:**
- Channels are `namespace:method`. Request/response channels use `ipcRenderer.invoke` → `ipcMain.handle`. Events use `webContents.send` → `ipcRenderer.on`.
- Every handler checks that `event.senderFrame.url` starts with `app://ui/`, or with `http://localhost:5199/` in dev. Export-window channels (`exportwin:*`) accept only the registered export webContents.
- Payloads are structured-clone JSON plus `Uint8Array` only. There is **no Buffer** in the preload (Electron 45), and **pixels are never sent**.
- Errors reject with `{code: string, message: string}`. Codes: `ENOENT`, `EPROBE`, `EFFMPEG`, `ECANCELLED`, `EINVALID`, `EBUSY`, `ENOSPC`, `EACCES`, `EGPU` (WebGL context lost in export), `ECRASH` (export renderer died), `EUNSUPPORTED`.
- Projects cross IPC as JSON **strings** (D16): the renderer serializes and parses; main only writes and reads bytes.

```ts
// shared/ipc.ts — FROZEN. Owner W2.
import type { ID, Ticks, Rational, Project, MediaAsset } from './model/types.ts';

export type Unsub = () => void;

/* ───────── DTOs ───────── */
export interface AppInfo {
  version: string; electron: string; chrome: string; node: string;
  platform: string; ozone: 'wayland' | 'x11' | string; isPackaged: boolean; test: boolean;
  paths: { data: string; cache: string; config: string; state: string; projects: string; log: string };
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
  emojiFont: boolean;              // system Noto Color Emoji present (informational; the bundled COLRv1 font is always used)
  // Cached in capabilities.json, keyed by the ffmpeg binary's path + size + mtime and the NVIDIA driver version.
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
  avOffsetMs: number;              // −500..500, default 0; added to the audio clock (Bluetooth/HDMI latency)
  cacheLimitGB: number;            // default 20 (§10.5)
  layout: { preset: 'default' | 'large-player' | 'large-timeline'; sizes: Record<string, Record<string, number>> }; // splitter sizes per preset
}
export interface ProjectSummary {
  id: ID; name: string; createdAt: string; modifiedAt: string;
  duration: Ticks; width: number; height: number; aspect: string;
  coverUrl: string | null;         // media://project/<id>/cover.jpg?v=<mtime>
  sizeBytes: number; missingMedia: number;
}
export interface TrashedProject extends ProjectSummary { deletedAt: string }
export interface CreateProjectInit { name?: string; aspect?: string; width?: number; height?: number; fps?: Rational }
/** Sent with every save, so main maintains projects/index.json (home list, cache references) without parsing the project. */
export interface ProjectHeader {
  name: string; modifiedAt: string; duration: Ticks; width: number; height: number; aspect: string;
  assets: { path: string; fingerprint: string }[];
}
export interface SaveResult { ok: true; modifiedAt: string; bytes: number }

export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';
export interface JobInfo {
  id: ID; type: 'transcode' | 'thumbs' | 'peaks' | 'audio' | 'frame' | 'export' | 'ai';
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
             url: string | null;                 // versioned: changes whenever the file behind it changes
             interim: 'original' | 'placeholder' | null;   // what to show while a copy is made (§10.1)
             color: { matrix: 'bt709' | 'bt601' | 'bt2020'; range: 'tv' | 'pc' };  // of the file at `url`
             reason: string | null; error: string | null };
  /** One entry per asset.audioStreams element: where the preview reads that stream (§10.1). */
  audio: { ordinal: number; source: 'original' | 'derived'; status: JobStatus;
           url: string | null; track: number /* audio track inside url: ordinal for the original, 0 for a WAV */ }[];
  thumbs: ThumbSheet[];            // available tiers
  peaks: { status: JobStatus; url: string | null } | null;   // default stream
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
  colorSpace: 'rec709-sdr';             // P2 adds 'rec2020-hlg' | 'rec2020-pq'
  debug?: { stillsAt: Ticks[]; outDir: string };  // LINCUT_TEST only (T-PARITY): pre-encode RGBA stills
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
  encoderChain: EncoderId[];            // already filtered by capability and by the output size limits (§9.3)
  assets: Record<ID, { path: string; derivedReversed: string | null;
                       derivedAudio: Record<string, string> /* cache WAV paths by name (stretched_…, processed_…) */ }>;
  fonts: { family: string; url: string }[];   // namespaced faces to register (bundled + project), resolved by main
  cudaDecode: boolean }

/* ───────── API exposed as window.lincut ───────── */
export interface LinCutApi {
  app: {
    info(): Promise<AppInfo>;                                          // app:info
    capabilities(refresh?: boolean): Promise<Capabilities>;            // app:capabilities
    getSettings(): Promise<Settings>;                                  // app:get-settings
    setSettings(patch: Partial<Settings>): Promise<Settings>;          // app:set-settings
    openExternal(url: string): Promise<void>;                          // app:open-external (https only)
    showItemInFolder(path: string): Promise<void>;                     // app:show-item
    openPath(path: string): Promise<void>;                             // app:open-path (Play after export; existing files only)
    gpuInfo(): Promise<{ featureStatus: Record<string, string>; info: unknown }>; // app:gpu-info (diagnostics)
    log(level: 'debug' | 'info' | 'warn' | 'error', message: string): void; // app:log (send)
    cacheInfo(): Promise<{ bytes: number; limitBytes: number; entries: number }>; // app:cache-info
    clearCache(): Promise<{ freedBytes: number }>;                     // app:clear-cache (§10.5)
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
    load(id: ID): Promise<{ json: string; fromSnapshot: string | null }>; // projects:load: raw JSON; the renderer migrates, then calls
                                                                       // media.register. fromSnapshot names the snapshot used when project.json was unreadable
    save(id: ID, json: string, header: ProjectHeader, opts?: { snapshot?: boolean }): Promise<SaveResult>; // projects:save (atomic)
    rename(id: ID, name: string): Promise<void>;                       // projects:rename
    duplicate(id: ID): Promise<ProjectSummary>;                        // projects:duplicate
    trash(id: ID): Promise<void>;                                      // projects:trash
    listTrash(): Promise<TrashedProject[]>;                            // projects:list-trash
    restore(id: ID): Promise<void>;                                    // projects:restore
    purge(id: ID): Promise<void>;                                      // projects:purge
    setCover(id: ID, jpeg: Uint8Array): Promise<void>;                 // projects:set-cover (≤ 640 px wide JPEG)
    snapshots(id: ID): Promise<{ file: string; at: string }[]>;        // projects:snapshots
    restoreSnapshot(id: ID, file: string): Promise<{ json: string }>;  // projects:restore-snapshot
  };
  media: {
    pathForFile(file: File): string;                                   // preload-only (webUtils.getPathForFile), synchronous
    import(projectId: ID, paths: string[]): Promise<ImportResult[]>;  // media:import
    register(projectId: ID, assets: MediaAsset[]): Promise<MediaDerived[]>; // media:register (on project open)
    relink(projectId: ID, assetId: ID, newPath: string, opts?: { force?: boolean }): Promise<MediaAsset>; // media:relink (fingerprint must match unless force)
    derived(assetIds: ID[]): Promise<MediaDerived[]>;                  // media:derived
    requestTranscode(assetId: ID, reason: string): Promise<void>;      // media:request-transcode
    peaks(assetId: ID, stream?: number): Promise<PeaksData>;           // media:peaks (default stream 0)
    stretchedAudio(assetId: ID, stream: number, rate: number): Promise<{ url: string | null; jobId: ID | null }>; // media:stretched-audio
    // P1, shape reserved: processedAudio(assetId, stream, fx: AudioFx) → { url, jobId } (media:processed-audio, D20).
    // Main builds the filter chain from the structured AudioFx; it never accepts a filter string from the renderer.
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
  /** Present only when LINCUT_TEST=1. */
  test?: {
    setNextDialogResult(result: string[] | string | null): Promise<void>; // test:set-next-dialog-result
  };
}

/* ───────── export window ↔ main (export window has nodeIntegration; uses ipcRenderer directly) ───────── */
// exportwin:ready      (win→main, invoke)   → ExportJob
// exportwin:progress   (win→main, send)     ExportProgress
// exportwin:done       (win→main, send)     { jobId, outputPath }
// exportwin:error      (win→main, send)     { jobId, code, message, log }
// exportwin:cancel     (main→win, send)     { jobId }
// exportwin:pids       (win→main, send)     { jobId, pids: number[] }   on every child spawn and exit (§9.4 crash safety)

/* ───────── media:// URL scheme (main protocols.ts) ───────── */
// media://asset/<assetId>/original              original file (allowlisted)
// media://asset/<assetId>/preview?v=<version>   original if previewSafe else cache preview.<v>.mp4 (v changes with the file)
// media://asset/<assetId>/audio/<ordinal>?v=<version>             original file or derived audio_<ordinal>.wav
// media://asset/<assetId>/stretched/<ordinal>/<rate>?v=<version>  stretched WAV
// media://asset/<assetId>/font                  imported font file (P1, kind 'font')
// media://cache/<fingerprint>/<file>            thumbs/peaks (cache dir only)
// media://project/<projectId>/<relpath>         cover.jpg, media/* (project dir only)
// All responses: Accept-Ranges, correct 206/416, Access-Control-Allow-Origin: *, Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges
// The allowlist is cleared when a project closes and rebuilt by media.register when one opens.

declare global { interface Window { lincut: LinCutApi } }
```

P1 additions go in an `ai` namespace (`ai:transcribe`, `ai:tts`, `ai:silences`, `ai:beats`, `ai:denoise-preview`) and are specified when P1 starts. The shape is reserved now: every one returns `{jobId}` and reports through `jobs:update`.

---

## 12. Persistence

- **Format:** `project.json`, UTF-8, with 2-space indentation in snapshots and minified for autosave. `schemaVersion` is 1. The renderer serializes and parses; main never parses or re-serializes a project on save or load (D16).
- **Migrations:** `shared/model/migrate.ts` exports `migrate(raw): Project`, which applies `v(n) → v(n+1)` steps. Unknown future versions are opened **read-only**, with a banner.
- **Atomic save** (main):
  1. Write `project.json.tmp`.
  2. `fsync`.
  3. `rename` over `project.json`.
  4. `fsync` the directory.
  - Writes are serialized per project; a newer save supersedes a queued one.
- **Autosave** (renderer `src/store/autosave.ts`):
  - Subscribes to `project` changes and saves 2 s after the last change, and at least every 10 s while changes keep coming.
  - Also saves on: leaving the editor, `win:close-requested`, before export, and Ctrl+S (immediate, with a "Saved" toast).
  - While playing, or while a gesture is open, it waits (at most 10 s, then saves between frames) and saves on pause, so `JSON.stringify` of a large project does not land in the middle of playback.
  - It writes `modifiedAt` into the serialized copy only, never into the store, and calls `projects.save(id, json, header)`.
  - The title bar shows "Saving…" or "Saved · 12:04".
- **Snapshots:** every 5 minutes of editing, and on project open, `snapshots/project-<ISO>.json`. Keep the last 20.
- **Crash recovery:** `project.json` is always at most about 2 s old (10 s during playback). On open, if `project.json` fails to parse, offer the newest valid snapshot. Undo history is not persisted.
- **One writer:** the single-instance lock (§2.2) guarantees that only one process writes a project or the cache.
- **Media references:**
  - `mediaPolicy: 'reference'` (default) keeps absolute paths.
  - `'copy'` copies imports into `<project>/media/` (shown as a toggle in project settings).
  - On load, a missing path triggers a search, by the same basename and fingerprint, in the original folder, the project folder and the user's last import folder. If nothing is found, the asset is marked `missing` and the editor shows a relink banner.
  - Missing system fonts are reported the same way (§10.6).
- **Home list:** main keeps `projects/index.json` from the `ProjectHeader` sent with every save. A project without an index entry (copied in by hand) is read once with a streaming JSON reader in the CPU worker; entries are invalidated by mtime.
- **Cover:** generated from the frame at `cover.time` (default 0) by `previewEngine.renderStill` (640 px wide JPEG, quality 0.8). It is written via `projects.setCover` on editor close and after each export.

---

## 13. UI layout spec

The theme is **"LinCut Night"**. It is dark only in v1, dense, with 1 px separators, small radii and a single **mint** accent. That accent deliberately differs from CapCut's cyan.

> **Reconciliation with `docs/UI-REFERENCE.md`.** That file was written in parallel from CapCut tutorial screenshots, and it claims precedence on UI. Implementers apply these rules:
> - **Panel geometry and visual style** follow UI-REFERENCE.md: its panel proportions, its 6 px gutters with 8 px rounded panels, its 36 px title bar and its 28 px inspector rows.
> - **Colours.** The CSS **token names** below are the contract. Where UI-REFERENCE.md §11 defines a value, it overrides the value here; in particular its accent is violet `#7c6cff` rather than mint, and its clip colours apply too.
> - **This spec governs** the data model, architecture, IPC, tests and the **shortcut map in §14**, which is the research-verified CapCut consensus.
>
> Known conflicts, resolved in favour of §14: magnet is **P** (not Shift+M), linkage is **`** (not Ctrl+L), Shift+←/→ jumps **5 frames** (not 1 s), and **K** is shuttle-stop (keyframe-at-playhead is offered as **Alt+Shift+K**). Copy/paste attributes **Ctrl+Shift+C / Ctrl+Shift+V** comes from UI-REFERENCE.md and is adopted as P1. Mouse wheel over the timeline: the plain wheel scrolls tracks **vertically** and Shift/Alt+wheel scrolls horizontally (R§3.7 and R§4 consensus; UI-REFERENCE.md §7 says the opposite). A horizontal wheel or touchpad delta (`deltaX`) always scrolls horizontally.
>
> Any further conflict goes into `docs/CHANGES.md` for the architect to decide.

### 13.1 Design tokens (`src/ui/theme/tokens.css`, W7)
```css
:root {
  /* surfaces */
  --lc-bg-app: #0F1013;        /* window, timeline track area */
  --lc-bg-panel: #16171B;      /* asset panel, inspector, player chrome */
  --lc-bg-panel-2: #1B1C21;    /* toolbars, tab strips, track headers */
  --lc-bg-elevated: #23242A;   /* cards, dropdown menus, popovers */
  --lc-bg-input: #2A2B31;      /* fields, slider track */
  --lc-bg-hover: #2E3037;
  --lc-bg-active: #383A42;
  --lc-player-surround: #000000;
  --lc-overlay: rgba(0,0,0,0.60);
  /* lines */
  --lc-border: #26272D;        /* 1px pane separators */
  --lc-border-strong: #393B43; /* inputs, dashed import box */
  /* text */
  --lc-text-1: #ECEDF0;  --lc-text-2: #A1A3AC;  --lc-text-3: #6D6F78;  --lc-text-disabled: #4B4D55;
  /* accent: "Mint" */
  --lc-accent: #3DDC97;  --lc-accent-hover: #5CE6AA;  --lc-accent-pressed: #2BBF80;
  --lc-accent-soft: rgba(61,220,151,0.14);  --lc-on-accent: #04140C;  --lc-focus: rgba(61,220,151,0.55);
  /* status */
  --lc-danger: #F2545B;  --lc-warning: #F5B841;  --lc-info: #5AA9FF;  --lc-success: #3DDC97;
  /* timeline */
  --lc-playhead: #FFFFFF;  --lc-snap: #FFD84D;  --lc-selection: #FFFFFF;  --lc-skim: rgba(255,216,77,0.7);
  --lc-marquee-fill: rgba(61,220,151,0.14);  --lc-marquee-stroke: #3DDC97;
  --lc-clip-video: #2E3442;  --lc-clip-label-bg: linear-gradient(rgba(0,0,0,.55), rgba(0,0,0,0));
  --lc-clip-audio: #1D5C70;  --lc-wave: #74D4F0;
  --lc-clip-text: #B86B2B;   --lc-clip-sticker: #B48A2C;
  --lc-clip-effect: #6C4FC4; --lc-clip-filter: #4C59CF; --lc-clip-adjust: #7E6AA0;
  --lc-transition-chip-bg: rgba(10,10,12,0.80);  --lc-transition-chip-fg: #E8E8EA;
  --lc-keyframe: #FFFFFF;  --lc-keyframe-selected: #3DDC97;  --lc-beat: #FFD84D;
  --lc-locked-stripes: repeating-linear-gradient(135deg, rgba(255,255,255,.06) 0 6px, transparent 6px 12px);
  --lc-marker-red:#FF5A5F; --lc-marker-orange:#FF9F43; --lc-marker-yellow:#FFE14D; --lc-marker-green:#3DDC97;
  --lc-marker-blue:#4DB5FF; --lc-marker-purple:#A77DFF; --lc-marker-pink:#FF7AC6;
  /* shape */
  --lc-r-xs: 3px; --lc-r-sm: 4px; --lc-r-md: 6px; --lc-r-lg: 8px; --lc-r-xl: 10px;
  /* type */
  --lc-font: "Inter", system-ui, sans-serif;  --lc-font-mono: "JetBrains Mono", "DejaVu Sans Mono", monospace;
  --lc-fs-10: 10px; --lc-fs-11: 11px; --lc-fs-12: 12px; --lc-fs-13: 13px; --lc-fs-14: 14px; --lc-fs-16: 16px; --lc-fs-20: 20px;
  /* motion */
  --lc-ease: cubic-bezier(.2,.7,.2,1); --lc-dur: 120ms;
}
```

**Typography:**
- Body is 12 px/16 px, weight 400.
- Labels are 12 px/500. Section headers are 12 px/600. Panel titles are 13 px/600. Badges and the ruler are 10–11 px.
- Timecodes use `font-variant-numeric: tabular-nums`, in the mono font.

**Icons:** Lucide at 16 px with 1.5 stroke, inside 28×28 hit targets.
- Idle: `--lc-text-2`. Hover: `--lc-text-1` with a `--lc-bg-hover` background. Active toggle: `--lc-accent` with a `--lc-accent-soft` background.

**Focus:** a 2 px `--lc-focus` ring on every focusable control. Keyboard navigation must reach every control.

**UI scale:** `settings.uiScale` is applied through `webContents.setZoomFactor`. The default is 1.

### 13.2 Editor window
```
┌ TopBar 40px ───────────────────────────────────────────────────────────────────────────────┐
│ [◆ LinCut] [Menu ▾]        "1115"  · Saved 12:04         [⌨][▦ Layout][⚙]  [⇪ Export]  [–][□][×]│
├ AssetPanel 340px ──────┬ Player (flex) ─────────────────────────────┬ Inspector 320px ─────────┤
│ TabStrip 56px          │ Header 32px: "Player"            [⋯]       │ Tabs 36px                │
│ ┌SubNav 100┬─Grid────┐ │ ┌──────── canvas area (#000) ──────────┐  │ SubTabs 30px             │
│ │          │ cards   │ │ │         letterboxed frame             │  │ Sections / rows (32px)   │
│ │          │ 104×58  │ │ └───────────────────────────────────────┘  │                          │
│ │          │         │ │ Controls 40px: 00:00:03:12 / 00:00:45:00  │                          │
│ └──────────┴─────────┘ │            ▶            [Full▾][16:9▾][Fit▾][⛶] │                      │
├────────────────────────┴────────────────────────────────────────────┴──────────────────────────┤
│ Timeline toolbar 36px: [▸A▾][↶][↷] | [⫿][⟦][⟧][🗑] | [crop][flip][rot] ... [🧲][⇥][🔗] [−]━●━[+][⤢] │
│ ┌Headers 120┬ Ruler 28px ───────────────────────────────────────────────────────────────────┐ │
│ │ T  Text 1 │ [Text clip]                                                                    │ │
│ │ ▣  Video 2│ [overlay filmstrip]                                                            │ │
│ │ ▶ Main    │ [MAIN TRACK filmstrip ··········································]           │ │
│ │ ♪  Audio 1│ [audio waveform]                                                               │ │
│ └───────────┴────────────────────────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Window:** default 1600×960, minimum 1100×680. The whole TopBar is `-webkit-app-region: drag`, and its buttons are `no-drag`.

**Splitters:**
- Vertical: asset|player at a default width of 340 (min 260, max 560); player|inspector at 320 (min 280, max 520).
- Horizontal: upper|timeline at 58% upper (upper min 320 px, timeline min 220 px).
- Hit area is 6 px with a 1 px visible `--lc-border` line, which turns `--lc-accent` on hover and drag. Double-click resets to the default.
- Sizes persist per layout preset in `settings.layout` (through `app.setSettings`, debounced). Window bounds stay in `window-state.json`, written by main.

**Layout presets** (TopBar ▦):

| Preset | Upper | Asset | Inspector |
|---|---|---|---|
| Default | 58% | 340 | 320 |
| Large player | 70% | 280 | 300 |
| Large timeline | 45% | 340 | 320 |

**TopBar:**
- Left: a 20 px logo glyph plus "LinCut" (13 px/600), then a Menu button (File: New project, Import media…, Export…, Project settings, Settings, Back to Home, Quit · Edit: Undo, Redo, Cut, Copy, Paste, Duplicate, Delete, Select all · Help: Shortcuts, Diagnostics, About).
- Centre: the project name, editable on click (input max 320 px; Enter commits, Esc reverts), plus a save status in 11 px `--lc-text-3`.
- Right: Shortcuts (opens the cheat sheet), Layout, Settings, then **Export**: 28 px high, min 92 px wide, `--lc-accent` background, `--lc-on-accent` text 12 px/600, radius 6, `Upload` icon. It is disabled while the project is empty.
- Window controls: 46×40 each. Close turns `--lc-danger` on hover.

**Asset panel:**
- **Tab strip** (56 px): Media, Audio, Text, Stickers, Effects, Transitions, Filters, Adjustment. Each tab is 56 px wide, with an 18 px icon over an 11 px label. The active tab is `--lc-accent` with a 2 px bottom bar. A **Captions** tab is added in P1.
- **Sub-nav:** 100 px column, items 28 px tall, 12 px text; active item is `--lc-bg-active` with `--lc-text-1`.
- **Grid:** 8 px padding and 8 px gap. Cards are 104 px wide with a 104×58 thumbnail (radius 6) and an 11 px single-line label below.
  - **Media cards:** a duration badge at bottom-right (10 px, `rgba(0,0,0,.65)` background, radius 3). On hover, a 22 px accent "+" button appears at bottom-right. An "Added" badge appears at top-left when the asset is used. A "Preparing n%" overlay shows while the transcode runs. A red "Missing" overlay shows for missing media. Hovering scrubs through the thumbnail sheet.
  - **Empty Media tab:** a dashed (`--lc-border-strong`, radius 8) 100%×160 box reading "Import media · Drag files here or press Ctrl+I", with an Import button.
  - **Toolbar** (32 px): All/Video/Audio/Image filter chips, sort (Name/Date added/Duration), grid/list toggle, search field (160 px).
- **Tab contents:**

| Tab | Content |
|---|---|
| Media | Local (imported) only in v1 |
| Audio | Imported audio; P1 adds sound effects from a bundled CC0 pack |
| Text | A "Default text" card plus 8 style presets (stroke, background, shadow combos); P1 caption tools |
| Stickers | Emoji: 9 category chips plus search; 40×40 cells |
| Effects | Grouped by category (§15.2), with an animated hover preview on a 104×58 sample frame from `assets/samples/`, rendered by `previewEngine.renderTile` on the preview's own context (cards never create WebGL contexts, §7.3) |
| Transitions | Grouped (§15.3); hover plays the transition on two sample frames (`renderTile`) |
| Filters | Grouped (§15.1); the thumbnail is the preset applied to the selected clip's frame, or a sample image (`renderTile`) |
| Adjustment | A "+ Adjustment layer" card |

- **Adding:**
  - Drag any card to the timeline, or click "+" to add at the playhead.
  - Effect and filter cards can also be dropped onto a clip, which applies them to that clip.
  - A transition card can only be dropped on a cut. Hovering a valid cut highlights it, and dropping elsewhere shows a toast: "Drop transitions between two clips".

**Player:**
- **Header** (32 px): "Player" (12 px/500, `--lc-text-2`) and a ⋯ menu (Safe areas: off/action 90%/title 80%/9:16 social; Snap guides on/off; Background…).
- **Canvas area:** fills the rest, background `--lc-player-surround`. The frame is letterboxed with 12 px minimum padding.
- **Overlays** (DOM/SVG above the canvas, W5):
  - **Selection gizmo:** a 1.5 px white bounding box; 8 px square corner handles (white fill, 1 px `#000` 30% stroke); a rotate handle (a 14 px circle 24 px below the bottom centre); and edge handles for stretch (Shift = non-uniform).
  - **Snap guides:** 1 px `--lc-snap` lines at canvas centre and edges and other layers' centres and edges, within 6 screen px.
  - **Mask gizmo:** dashed outline, a centre dot, size handles, a rotation handle and a feather handle (an arrow perpendicular to the edge).
  - **Crop dialog:** opened through `editorStore.modal = {kind:'crop', clipId}` from the inspector, the toolbar or C. A modal 860×600 with the source frame, a crop rectangle, ratio chips (Free, Original, 16:9, 9:16, 1:1, 4:3, 3:4, 4:5), a rotate slider (−45..45) and Reset/Cancel/Confirm.
- **Controls** (40 px):
  - Left: timecode (13 px mono: current `--lc-text-1`, " / " and total `--lc-text-3`).
  - Centre: a play/pause 32 px circle button.
  - Right, in order: Quality (Full/½/¼), Ratio menu (rectangle glyph plus label plus hint — 16:9 "YouTube", 9:16 "Shorts · Reels · TikTok", 1:1 "Square", 4:5 "Instagram"; Custom opens a W×H popover), Zoom (Fit/50/100/200%), Full screen.
- **Full screen:** shows the canvas only, plus an auto-hiding control bar; Esc exits.

**Inspector:**
- **Tab row:** 36 px, 12 px/600 tabs with a 2 px accent underline. **Sub-tab row:** 30 px, 12 px pills (active `--lc-bg-active`).
- **Content:** 12 px padding, scrollable.
- **Sections:** 32 px header (12 px/600) with an optional enable toggle on the left, and ◇ (when the whole section keys together) and ↺ reset on the right.
- **Property row:** 32 px. Label 84 px (`--lc-text-2`), slider (4 px track `--lc-bg-input` with `--lc-accent` fill and a 12 px white thumb), value field 56 px (`--lc-bg-input`, right-aligned, supports drag-scrub and ↑/↓ steps), then ◇ 20 px and ↺ 20 px.
  - ◇ is outlined `--lc-text-3` when there are no keys, outlined white when keys exist but not at the playhead, and filled `--lc-keyframe-selected` when there is a key at the playhead.
  - ◀ ▶ (12 px) appear beside ◇ once keys exist.
- **Tabs by selection:**

| Selection | Tabs (sub-tabs) |
|---|---|
| None | **Project**: name, ratio, resolution (W×H read-only plus "Custom…"), fps, background (Color/Blur 1–4/Image), media policy, "Modify" |
| Video | **Video** (Basic: Transform with 6 align-to-canvas buttons, Blend & Opacity, Crop button, Flip/Rotate buttons · **Canvas**: this clip's background, main track only: Default/Colour/Blur 1–4/Image, plus Apply to all · Mask · Chroma key) · **Audio** · **Speed** · **Adjust** (incl. Whites/Blacks) · **Filter** · **Effects** (stack with enable, reorder, remove; params) · **Animation** (P1) |
| Image | Same as Video, minus Audio and Speed |
| Audio | **Audio**: Volume, Fade in, Fade out, Mute · **Speed** |
| Text | **Text**: content textarea (4 rows; typing coalesces into one undo step), font (missing system fonts marked), style (B/I/U/S), colour, spacing, alignment, Stroke, Background, Shadow sections, Transform, Blend & Opacity · **Animation** (In / Out / Loop grids of 64×40 preset tiles, duration slider 0.1–(clip/2) s, loop speed) |
| Sticker | **Sticker**: Transform, Blend & Opacity · **Animation** |
| Effect clip | **Effect**: type name, params |
| Filter clip | **Filter**: preset picker, intensity |
| Adjustment clip | **Adjust**: the full Adjust panel |
| Transition | **Transition**: type, duration slider 0.1–max s (max = min(5, neighbours)), easing (Linear/Ease in/Ease out/Ease in-out), params, "Apply to all" |
| Multiple clips | Only the shared sections (Transform, Opacity, Volume) editable together, plus "N clips selected" |

**Timeline:**
- **Toolbar** (36 px, `--lc-bg-panel-2`):
  - Left: tool menu (Select A / Blade B), Undo, Redo | Split, Delete left, Delete right, Delete | Crop, Flip H, Rotate 90° | (P1: Freeze, Reverse, Marker).
  - Right: Magnet (P), Snapping (N), Linkage (`), (P1 Preview axis S) | Zoom −, slider (120 px), Zoom +, Fit.
  - Every button has a tooltip "Name  Shortcut".
- **Track header column** (120 px, `--lc-bg-panel-2`):
  - A 14 px type glyph (Film / Type / Smile / Sparkles / SlidersHorizontal / Palette / Music), the 11 px name, and icon buttons (22 px): Lock, Eye (visual), Speaker (video/audio).
  - The main header also has a **Cover** tile (40×40 thumbnail with a pencil, P1 editor) and the label "Main".
  - Right-click: Height S/M/L, Delete track (non-main, removes its clips with confirmation).
- **Ruler:** 28 px. Major ticks carry labels (`00:00`, `00:05`…, or `12f` at frame zoom) in 10 px `--lc-text-3`. Minor ticks are 4 px; major ticks are 8 px. Click or drag to seek.
- **Track heights:**

| Track | S | M | L |
|---|---|---|---|
| Main | 44 | 56 | 64 (default L) |
| Overlay video | 36 | 48 (default) | 60 |
| Text / sticker / effect / filter / adjust | 24 | 32 (default) | 40 |
| Audio | 32 | 44 (default) | 56 |

  There is a 4 px gap between tracks.
- **Clips:** radius 4, 2 px inset top and bottom.
  - The label strip (16 px) shows name plus duration in 11 px white over `--lc-clip-label-bg`.
  - Video and image clips: a filmstrip from the thumb sheet fills the rest. Video with audio adds a 12 px waveform strip at the bottom when the track is L.
  - Audio clips: waveform `--lc-wave` centred, plus a volume line (1 px white at 60%; drag it to change volume, with a dB tooltip).
  - Text, sticker, effect, filter and adjust clips: a solid colour with a glyph and the name/text.
  - **Selected:** a 2 px `--lc-selection` outline plus 8 px white trim handles with a 2×12 px grip. Hover shows a 1 px white 40% outline.
  - **Locked:** the stripes overlay, and no interaction.
  - **Disabled (P1):** 40% opacity.
  - **Badges** (top-right, 10 px): speed "2.0×", muted speaker, fx count.
  - **Keyframes:** 7 px rotated squares on the bottom edge at key times (union of all properties), white, or `--lc-keyframe-selected` when selected. Click to seek; drag to retime (only when one property is shown in the inspector).
  - **Preparing:** a `--lc-accent-soft` overlay with the percentage while the preview transcode runs.
- **Transitions:** an 18×18 chip (`--lc-transition-chip-bg`, radius 4, a bow-tie glyph in `--lc-transition-chip-fg`) centred on the cut, plus a 20% white shaded band spanning the duration. Hovering any cut on a video track with no transition shows a 16 px "+" chip that inserts the default (Dissolve 0.5 s).
- **Playhead:** a 1 px `--lc-playhead` line across the tracks with an 11×14 px pentagon head on the ruler. During playback the view follows: it page-scrolls when the playhead passes 90% of the width.
- **Snapping indicator:** a 1 px `--lc-snap` vertical line across all tracks while snapped.
- **Drag ghost:** 60% opacity with a 1.5 px `--lc-accent` outline. When a new track would be created, a 2 px `--lc-accent` insertion line spans the gap between tracks.
- **Marquee:** `--lc-marquee-fill` with a 1 px `--lc-marquee-stroke`.
- **Zoom:** 2 to 2400 px per second. Ctrl+wheel zooms around the cursor; plain wheel scrolls vertically; Shift/Alt+wheel and touchpad `deltaX` scroll horizontally. Fit = project duration in 90% of the width.
- **Length and empty state:** the scrollable area always extends at least 30 s past the last clip. An empty main track shows a dashed lane with a film glyph and "Drag media here to start" (UI-REFERENCE.md §7, in our own wording).
- **Rendering:** clips, ruler, filmstrips and waveforms draw on one `<canvas>` (DPR-aware) and redraw only on change or while playing. Headers are DOM. **Budget:** 500 clips at 60 fps while scrolling.

### 13.3 Home screen
```
┌ TopBar 40 (logo, window controls) ─────────────────────────────────────────────────────────────┐
├ Sidebar 220 ──┬ Main (padding 32) ─────────────────────────────────────────────────────────────┤
│ ⌂ Home        │ ┌──────────────────────┐  [16:9 Landscape] [9:16 Vertical] [1:1 Square]       │
│ 🗑 Trash      │ │  (+)  Create project │   quick-start chips 32px                             │
│               │ └──────────────────────┘                                                      │
│               │ Projects (12)                 [Search… 240] [Sort: Last edited ▾] [▦|☰]       │
│ ─────────     │ ┌card 224┐ ┌card┐ ┌card┐ ┌card┐                                                │
│ ⚙ Settings    │ │ cover  │ …                                                                   │
│ ⓘ Diagnostics │ │name    │                                                                     │
└───────────────┴─────────────────────────────────────────────────────────────────────────────────┘
```
- **Sidebar:** `--lc-bg-panel`, items 36 px tall (16 px icon + 13 px text); the active item is `--lc-bg-active`.
- **Create card:** 280×128, `--lc-bg-elevated`, radius 10, a 44 px accent circle with a `Plus` in `--lc-on-accent`, the title "Create project" (14 px/600) and the subtitle "Start from your media" (12 px `--lc-text-2`). Hover lifts the background to `--lc-bg-hover`.
- **Quick-start chips** create a project with a fixed aspect (`adapted:false`).
- **Grid:** auto-fill with min 224 px columns and a 16 px gap.
  - **Card:** 16:9 cover (radius 8, `object-fit: cover` on `--lc-bg-elevated`), a duration badge at bottom-right, the name 13 px/600 (one line, ellipsis), and a meta line in 11 px `--lc-text-2`: `1080×1920 · 2 h ago`.
  - **Hover:** a ⋯ button (24 px, top-right) opening Open / Rename / Duplicate / Move to Trash. Double-click opens the project.
  - **List view:** rows 44 px with columns Name, Duration, Resolution, Modified and Size.
- **Empty state:** an illustration, "No projects yet", and a Create button.
- **Trash view:** the same grid plus "Restore" and "Delete forever", and the note "Items are deleted after 30 days".

### 13.4 Dialogs and common components
- **Modal:** `--lc-bg-panel`, radius 10, a 1 px `--lc-border`, shadow `0 24px 64px rgba(0,0,0,.5)`, over a `--lc-overlay` backdrop. Header 48 px (14 px/600 title, × close); footer 56 px with buttons right-aligned.
- **Buttons:** 28 px high, radius 6, 12 px/500. Primary is the accent; secondary is `--lc-bg-elevated`; danger is `--lc-danger` text on elevated.
- **Export dialog:** 760×560.
  - **Left column** (300 px): the cover preview (frame at cover time) and the summary "Duration 0:45 · ≈ 52 MB".
  - **Right form** (36 px rows, label 110 px):
    - Name.
    - Export to (path + folder button).
    - **Video** section: Resolution, Bit rate (Lower/Recommended/Higher/Custom → kbps field + VBR/CBR), Codec (H.264/HEVC), Format (MP4/MOV), Frame rate, Encoder (Auto / Hardware / Software, with the detected encoder shown as "NVENC", "VAAPI" or "x264" in `--lc-text-3`).
    - **Audio** section: toggle and bitrate.
    - (P1: GIF, Audio-only and Captions sections.)
  - **Footer:** Cancel and **Export**.
  - **Progress state:** a progress bar (6 px, accent), "Exporting… 43% · 212 fps · 0:18 left", Cancel. Then "Exported" with **Open folder**, **Play** (opens the system player via `showItemInFolder`/`openPath`) and Close.
  - **Errors:** the message, a collapsible log, and Retry with software encoding.
- **Settings dialog:** 760×560 with a left tab list (160 px):
  - **General:** projects folder, cache size + Clear, UI scale.
  - **Edit defaults:** image/text/transition/freeze durations, default fps.
  - **Performance:** preview quality default, use GPU decoding for jobs, encoder preference, display backend (Auto/X11; "restart required").
  - **Shortcuts:** read-only list in P0; rebinding in P1.
  - **About & Diagnostics:** versions, ffmpeg path and capabilities table, encoders tested ✓/✗, WebGL renderer string, WebCodecs probe results, emoji font check, a "Copy report" button.
- **Common components** (W7, with these props as the contract):
  - `<PropertyRow label prop? value min max step unit onChange onCommit keyframe?: {state:'none'|'other'|'here', onToggle, onPrev, onNext} onReset />`
    - `onChange` fires during a drag, inside a transaction (W9 calls `begin`/`update`); `onCommit` fires on release. Typing in the value field commits once, on Enter or blur.
  - `<Slider>`, `<NumberField>` (drag-scrub, wheel, arrow keys; Shift ×10, Alt ×0.1).
  - `<ColorField>`: a swatch plus popover with HSV square, hue/alpha bars, a hex input, the last 8 colours and an eyedropper button (the eyedropper is W5, injected as a prop).
  - `<Select>`, `<Tabs>`, `<Toggle>`, `<Checkbox>`, `<Tooltip>` (600 ms delay, 11 px, `--lc-bg-elevated`), `<Menu>`/`<ContextMenu>` (items 28 px, shortcut hint right-aligned in `--lc-text-3`), `<Toast>` (bottom-centre, 3 s), `<Splitter>`.

---

## 14. Keyboard shortcut map

- **Implementation:** `src/shortcuts/keymap.ts` (W7) defines `{actionId, keys: string[], scope, tier}`.
- **Matching:** keys match on `event.code` for physical keys (`Backquote`, `BracketLeft`…), with modifiers.
- **Scopes:** `global`, `editor` (editor screen, no text input focused), `timeline` (editor scope plus the pointer or focus is in the timeline), `player`, `text` (inline text editing: only Esc and Ctrl+Enter are handled).
- **Text inputs:** the editor shortcuts are suppressed while an `<input>`, `<textarea>`, contenteditable, or an element with role `slider`, `spinbutton`, `listbox`, `menu` or `combobox` has focus (those handle arrows and Space themselves), except Ctrl+S, Ctrl+Z and Ctrl+Shift+Z, which then act on the field natively.
- **Dispatch:** a key runs an action through `runAction(id)` (§4.2); the keymap never calls commands or the engine directly.

| Action | Keys | Scope | Tier |
|---|---|---|---|
| New project | Ctrl+N | global | P0 |
| Back to Home (close project) | Ctrl+W | editor | P0 |
| Import media | Ctrl+I | editor | P0 |
| Save now | Ctrl+S | editor | P0 |
| Export | Ctrl+E | editor | P0 |
| Quit | Ctrl+Q | global | P0 |
| Undo / Redo | Ctrl+Z / Ctrl+Shift+Z, Ctrl+Y | editor | P0 |
| Cut / Copy / Paste | Ctrl+X / Ctrl+C / Ctrl+V | editor | P0 |
| Duplicate | Ctrl+D | editor | P0 |
| Delete selection | Delete, Backspace | editor | P0 |
| Ripple delete selection | Shift+Delete | editor | P0 |
| Select all | Ctrl+A | timeline | P0 |
| Deselect all | Alt+X, Esc | editor | P0 |
| Play / Pause | Space | editor | P0 |
| Previous / next frame | ← / → | editor | P0 |
| Back / forward 5 frames | Shift+← / Shift+→ | editor | P0 |
| Previous / next cut point | ↑ / ↓ | editor | P0 |
| Go to start / end | Home / End | editor | P0 |
| Shuttle reverse / stop / forward | J / K / L (repeat J/L = 2×, 4×, 8×) | editor | P0 |
| Full-screen preview | Ctrl+Shift+F (Esc exits) | editor | P0 |
| Select tool / Blade tool | A / B | editor | P0 |
| Split at playhead | Ctrl+B | editor | P0 |
| Split all tracks at playhead | Ctrl+Shift+B | editor | P0 |
| Delete left of playhead / right of playhead | Q / W | editor | P0 |
| Select all left / right of playhead | [ / ] | timeline | P0 |
| Main-track magnet | P | editor | P0 |
| Auto snapping | N | editor | P0 |
| Linkage | ` (Backquote) | editor | P0 |
| Timeline zoom in / out | Ctrl+= / Ctrl+− (also Ctrl+wheel) | editor | P0 |
| Zoom to fit | Shift+Z | editor | P0 |
| Nudge selected clip 1 frame / 10 frames | Alt+← / Alt+→, Alt+Shift+← / Alt+Shift+→ | timeline | P0 |
| Add text at playhead | T | editor | P0 |
| Crop | C | editor | P0 |
| Mirror (flip horizontal) | Shift+H | editor | P0 |
| Rotate 90° clockwise | Ctrl+Shift+R | editor | P0 |
| Speed tab | Ctrl+R | editor | P0 |
| Volume +0.1 dB / −0.1 dB (selected clips) | Ctrl+. / Ctrl+, | editor | P0 |
| Suspend snapping while dragging | hold Alt | timeline | P0 |
| Duplicate while dragging | Ctrl+drag | timeline | P0 |
| Shortcut cheat sheet | Ctrl+/ | global | P0 |
| Freeze frame | Shift+F | editor | P1 |
| Reverse | Shift+R | editor | P1 |
| Extract / restore audio | Ctrl+Shift+S | editor | P1 |
| Enable / disable clip | V | editor | P1 |
| Group / Ungroup | Ctrl+G / Ctrl+Shift+G | editor | P1 |
| Add marker / with new colour | M / Alt+M | editor | P1 |
| Next / previous marker | Shift+M / Alt+Shift+M | editor | P1 |
| Preview axis (skim) | S | editor | P1 |
| Mark in / out | I / O | editor | P1 |
| Select in–out range | Shift+X | editor | P1 |
| Play from in point | Shift+Enter | editor | P1 |
| Keyframe graph panel | Alt+K | editor | P1 |
| Toggle keyframe at playhead (focused/last-edited property) | Alt+Shift+K | editor | P1 |
| Copy / paste attributes | Ctrl+Shift+C / Ctrl+Shift+V | editor | P1 |
| Move clip to track above / below | Ctrl+↑ / Ctrl+↓ | timeline | P1 |
| Curve speed | Shift+B | editor | P2 |
| Compound clip / undo compound | Alt+G / Alt+Shift+G | editor | P2 |

**Notes:**
- Alt+drag duplicates in CapCut, but on GNOME Alt+drag moves windows. LinCut therefore uses **Ctrl+drag**.
- Settings has no default key; it is reached from the Menu and the top-bar gear.
- Electron's default application menu is removed (§2.2), so Ctrl+W, Ctrl+R and Ctrl+= / Ctrl+− reach this map instead of closing the window, reloading or zooming the page (T-MENU).
- Pointer clicks on toolbar buttons do not take focus (§8.5 item 10), so Space after a click plays (T-SPACE).
- The cheat sheet (Ctrl+/) is a modal that lists this table grouped by scope.

---

## 15. P0 content catalog

All names here are LinCut's own. `shared/catalog/*.ts` (W3) is the single source of ids, names, categories and param schemas. W4 implements the shader for every id; the code references are in RESEARCH.md §12.

### 15.1 Filters (27). Params are written in uber-shader units (R§12.3).

| Category | Presets (id: name) |
|---|---|
| Featured | `vivid`: Vivid · `fresh`: Fresh · `golden-hour`: Golden Hour · `dreamy`: Dreamy · `teal-orange`: Teal & Orange |
| Portrait | `warm`: Warm · `pastel`: Pastel · `instant`: Instant · `soft-cyan`: Soft Cyan · `forest`: Forest |
| Cinematic | `film`: Film · `moody`: Moody · `bleach`: Bleach Bypass · `blue-hour`: Blue Hour · `cyber`: Neon City |
| Retro | `vintage`: Vintage · `retro`: Retro · `matte`: Matte · `toy-cam`: Toy Cam · `y2k`: Y2K · `sunset`: Sunset |
| Mono | `bw`: B&W · `noir`: Noir · `sepia`: Sepia · `warm-mono`: Warm Mono |
| Cool | `cool`: Cool · `arctic`: Arctic |

- `dreamy` and `y2k` add a `bloom` extra pass (intensity 0.3 / 0.2).
- Intensity default is 0.8.

### 15.2 Effects (25)
Numeric params are UI 0..100 unless a range is given, and every one is keyframeable.

| id | Name | Category | Params (default) | Implementation (R§12.4) |
|---|---|---|---|---|
| `blur` | Soft Blur | Blur | amount (50) → σ = amount/100·0.03·H | 2-pass Gaussian |
| `zoom-blur` | Zoom Blur | Blur | strength (50) → 0..0.6; centerX, centerY −50..50 (0) | glfx zoom blur |
| `motion-blur` | Motion Blur | Blur | length (40) → 0..0.1 uv; angle 0..360 (0) | directional loop |
| `rgb-split` | RGB Split | Glitch | offset (40) → 0..0.02; radial (0); animate bool (true) | chromatic aberration |
| `glitch` | Digital Glitch | Glitch | intensity (60); speed (50) → 5..30 fps blocks | band/block glitch |
| `vhs` | Tape | Retro | intensity (70) | VHS |
| `old-film` | Old Film | Retro | intensity (70) | old film |
| `grain` | Film Grain | Retro | amount (40); color bool (false) | grain |
| `shake` | Camera Shake | Motion | intensity (50); frequency (50) → 2..16 Hz | shake |
| `heartbeat` | Heartbeat | Motion | intensity (60); bpm 40..200 (100) | heartbeat zoom |
| `flash` | Strobe | Light | intensity (70); rate (30) → 0.5..8 Hz; decay (50) → 2..16 | flash |
| `bw-flash` | Mono Flash | Light | intensity (80); rate (30) | B&W flash |
| `light-leak` | Light Leak | Light | intensity (60); speed (30) | procedural leak |
| `bloom` | Glow | Light | intensity (40); threshold (60); radius (40) → σ 0.005..0.04·H | 3-pass bloom |
| `neon-edge` | Neon Edges | Stylize | intensity (70); threshold (30); darken (60); color (#3DDC97); cycle bool (false) | Sobel |
| `pixelate` | Pixelate | Stylize | size (30) → 4..80 px@1080 | pixelate |
| `posterize` | Posterize | Stylize | levels 2..16 (5) | posterize |
| `duotone` | Duotone | Stylize | colorA (#1B1464); colorB (#FFB347); amount (100) | duotone |
| `invert` | Invert | Stylize | amount (100) | invert |
| `mirror` | Mirror | Distort | mode 0..2 (0: horizontal, 1: vertical, 2: quad) | mirror |
| `kaleidoscope` | Kaleidoscope | Distort | segments 2..16 (6); angle 0..360 (0); spin (0) | kaleidoscope |
| `fisheye` | Fisheye | Distort | strength −100..100 (50) | fisheye/bulge |
| `swirl` | Swirl | Distort | angle −100..100 (50) → ±2π; radius (50) → 0..0.8 | swirl |
| `wave` | Wave | Distort | amplitude (30) → 0..0.03; frequency (40) → 2..10; speed (50) | wave |
| `vignette-pulse` | Pulse Vignette | Light | intensity (60); rate (30) → 0.25..4 Hz; tint (#000000) | vignette pulse |

The effects tab sub-nav is: Blur, Glitch, Retro, Motion, Light, Stylize, Distort.

### 15.3 Transitions (36)
All are centred on the cut with a default of 0.5 s. gl-transitions sources are MIT; keep their headers in the GLSL ports and credit them in THIRD_PARTY_NOTICES.

| Category | id: name (source) |
|---|---|
| Basic | `dissolve`: Dissolve · `fade-black`: Dip to Black (FadeColor, fixed smoothstep) · `fade-white`: Dip to White · `flash`: Flash |
| Slide | `slide-left/right/up/down`: Slide ← → ↑ ↓ · `push-left/right/up/down`: Push ← → ↑ ↓ (Directional) · `whip-pan`: Whip (WhipPan) |
| Wipe & Shape | `wipe-left/right/up/down`: Wipe ← → ↑ ↓ (DirectionalWipe) · `circle-open`: Iris Open · `circle-close`: Iris Close (CircleOpen, aspect-corrected) · `clock-wipe`: Clock · `heart`: Heart (HeartWipe) · `star`: Star (StarWipe) |
| Camera | `zoom-in`: Zoom In (SimpleZoom) · `zoom-out`: Zoom Out (SimpleZoomOut) · `zoom-in-out`: Zoom Through (ZoomInOut) · `pull-in`: Rush (CrossZoom) · `spin`: Spin (RotateScaleFade) |
| Blur | `blur-dissolve`: Defocus (DefocusBlur / pre-blur variant) |
| Distort | `ripple`: Ripple · `swirl`: Twist (Swirl) · `crosswarp`: Warp (CrossWarp) |
| Glitch | `glitch`: Glitch (GlitchMemories) · `pixelize`: Pixel Dissolve (Pixelize) |
| 3D & Light | `cube`: Cube (Cube) · `burn`: Burn (BurnThrough) · `film-burn`: Film Burn (FilmBurn) |

Per-transition params follow the gl-transitions `// = default` comments, exposed as 0..100 sliders where numeric.

### 15.4 Animations (text and sticker in P0; video/image in P1)
The engine is R§12.9: `unitT` with spread, plus the easing table R§12.10.
- **Whole-layer presets** (`unit: none`) write into the layer's anim deltas: opacity, dx/dy (fraction of canvas height), scale, rotation and blur px.
- **Per-unit presets** are applied by the text rasterizer.
- **Stickers** use whole-layer presets only.

| Phase | id: name (unit, spread) |
|---|---|
| **In (14)** | `fade-in`: Fade (none) · `typewriter`: Typewriter (char, —) · `slide-up`: Rise (none) · `slide-down`: Drop (none) · `slide-left`: Enter Left · `slide-right`: Enter Right · `pop`: Pop (none, outBack) · `bounce`: Bounce (none, outBounce) · `zoom-in`: Zoom (none, from 3×) · `blur-in`: Focus (none) · `spin-in`: Spin (none, outBack −90°) · `wipe-right`: Reveal (none, clip-rect) · `word-fade`: Words (word, 0.8) · `letter-rise`: Letters (char, 0.8, slideUp) |
| **Out (10)** | `fade-out` · `slide-up-out` · `slide-down-out` · `slide-left-out` · `slide-right-out` · `zoom-out` · `blur-out` · `typewriter-out` · `pop-out` · `letter-fall` (char, 0.8, reversed order). Each is the mirror (`t′ = 1 − t`) of its in preset |
| **Loop (6)** | `wave`: Wave (char, phase 0.5/char) · `pulse`: Pulse (scale 1 ± 0.06, 1.2 Hz) · `shake`: Jitter (±0.01 H, 12 Hz, frame-quantized hash) · `float`: Float (dy ± 0.02 H, 0.5 Hz) · `flicker`: Flicker (opacity 0.6..1, 8 Hz hashed) · `swing`: Swing (rot ± 6°, 1 Hz) |

**Rules:**
- In and out both default to 0.5 s, and `in + out ≤ duration` (the second is clamped).
- Loop is active between the end of the in animation and the start of the out animation, with `time` measured from the loop's start × speed.

### 15.5 Stickers
- `shared/catalog/emoji.ts` holds about 300 curated emoji in 9 categories: Smileys, Gestures, Hearts, Animals, Food, Travel, Activities, Objects, Symbols. Each has search keywords.
- They render through Canvas2D with `font: <px>px "Noto Color Emoji"`. The base is 0.25 × canvas short side, rasterized at the on-canvas size.
- Image stickers (an imported PNG/WebP with alpha, kind image) are available through **Media › drag onto the timeline with Alt** (P1 UI). The model already supports them.

---

## 16. Acceptance tests (P0)

**Test kinds:**
- **U:** unit test, run by `npm test` (`node --test --experimental-strip-types tests/`).
- **E:** e2e, run by `npm run test:e2e`: Playwright `_electron` via `tests/e2e/harness.mjs`, with `LINCUT_TEST=1` and temp `LINCUT_*_DIR`s. It drives the real UI with mouse and keyboard plus `window.__lincutTest` hooks.
- **M:** manual checklist, run before release on the target machine.

**Fixtures:** the existing `tests/fixtures/*`, plus synthetic files from `npm run gen:fixtures` (W2) in `tests/fixtures/gen/`:

| File | Content | Used for |
|---|---|---|
| `avsync_30.mp4` | 10 s, 1080p30; a white frame plus a 50 ms 1 kHz beep at every whole second | A/V sync |
| `bars709.mp4` | SMPTE HD bars, BT.709-tagged, 3 s | colour |
| `hevc_1080p.mp4` | testsrc2, libx265, 5 s | transcode |
| `vfr.mp4` | testsrc2 60 fps with frames dropped, `-fps_mode vfr`, 6 s | VFR |
| `rotated90.mp4` | 1920×1080 with display rotation 90 | rotation |
| `offset.mp4` | `-output_ts_offset 1.5` | start offset |
| `uhd_longgop.mp4` | 3840×2160, `-g 300`, 3 s | >1080p and long GOP |
| `green.mp4` | testsrc2 subject on #00FF00, 4 s | chroma key |
| `tone440.wav` | 10 s sine | audio |

### 16.1 Feature tests

| ID | Feature | Kind | Procedure | Pass criteria |
|---|---|---|---|---|
| F01 | Home screen | E | Launch with an empty data dir. Create a project via the card, go back (Ctrl+W), rename it to "Alpha", duplicate it, trash the duplicate, open Trash, restore it, then search "Alp" and sort by name | The grid shows the card with cover, name, duration and resolution. Rename persists across restart. Duplicate is named "Alpha (2)". Trash moves the folder to `trash/` and restore moves it back. Search filters live. Purge removes it from disk. A project with `deletedAt` > 30 days is purged on startup (U, with a fake clock) |
| F02a | Save/load round trip | U | Build a project with every clip type, keyframes, a transition, a mask and chroma; `JSON.stringify`, then `migrate(JSON.parse(...))` | Deep-equal to the original; invariants hold |
| F02b | Autosave and crash safety | E | Edit (add a clip), wait 3 s, `kill -9` the main process, relaunch, open the project | The clip is present. `project.json` parses. No `.tmp` remains (or it is ignored) |
| F02c | Atomic save | U | `ProjectRepository.save` with fs writes failing mid-way (mock) | The previous `project.json` is intact |
| F02d | Migration guard | U | Load `schemaVersion: 99` | The project opens read-only with an error flag; no writes happen |
| F03a | Import via dialog and probe | E | `setNextDialogResult([all fixtures])`, Ctrl+I | 6 assets appear with correct kinds and durations (6.00 s, 5.00 s, 4.00 s, 3.00 s, 8.05 s, image). The vertical clip is 1080×1920. The thumbnail shows within 2 s |
| F03b | Drag-drop from the OS | E | Dispatch a `drop` with File objects (via `DataTransfer` in Playwright) onto the asset panel and onto the timeline | Assets are imported; the timeline drop also inserts a clip at the drop time |
| F03c | Missing media | E | Import, add to the timeline, close, rename the file on disk, reopen | A "1 missing file" banner shows and the clip shows Missing. Relink to the renamed file (fingerprint match) restores it |
| F03d | Probe parsing | U | `parseProbe` on recorded ffprobe JSON for each fixture plus `rotated90`, `vfr` and `offset` | rotation 90 with display size swapped; `isVFR` true for vfr only; `startOffset` = 1.5 s for offset |
| F04 | Edit-friendly transcode | E | Import `prores.mov`, `hevc_1080p.mp4`, `vfr.mp4`, `uhd_longgop.mp4` and `clip_1080p30.mp4` | The first four get `preview.source = 'transcode'` with reasons `prores`, `hevc`, `vfr`, `>1080p`; `clip_1080p30` gets `original`. The card shows "Preparing n%". Each is ready in < 10 s. The preview file probes as H.264 yuv420p, ≤ 1080 px, g ≤ 12, bt709-tagged, with duration within 1 frame of the source. Playback shows correct frames (renderStill at 1.0 s vs. an ffmpeg-extracted original frame: PSNR ≥ 35 dB) |
| F05a | Track model | U | Commands: add text, sticker, effect, filter and adjustment clips at overlapping times; remove them all | Tracks are created per kind above the existing ones; empty tracks are removed; main is always `visualTrackOrder[0]` |
| F05b | Lock, hide, mute | E | Lock an overlay track and try to drag, trim or delete its clip; hide the track; mute the main track | Locked: no change. Hidden: the clip is absent from `renderStill`. Muted: `clipGainAt` = 0 and the playback RMS of that clip is −∞ |
| F06a | Drag asset to timeline | E | Drag a video card onto the empty main track, a second one between… (end of the first), a third onto the area above the main track, and audio below | The 1st and 2nd go to main, contiguous. The 3rd goes to a new overlay track. Audio goes to a new audio track. The canvas adapts to the first clip (16:9, 30 fps). The ghost and insertion line render during the drag |
| F06b | "+" button | E | Seek to 2 s and click "+" on the `photo.png` card | An image clip of 5 s is inserted on main at the nearest cut |
| F06c | Move across tracks | E | Drag an overlay clip by +1 s and up one track | `start` += 1 s (frame-aligned) and the trackId changes; overlap is resolved by a new track |
| F06d | Effect/filter onto a clip | E | Drop the "Tape" card onto a main clip, and "Noir" onto an overlay clip | `clip.effects[0].type === 'vhs'` and `clip.filter.presetId === 'noir'`; no new tracks |
| F07a | Split | U+E | Ctrl+B with the playhead at 2.5 s on a 6 s clip; blade-click at 4 s; Ctrl+Shift+B across 3 tracks | Pieces are 2.5/1.5/2.0 s. `sourceIn` values are 0/2.5/4.0 s. The last frame of the left piece equals the source frame at 2.5 s − 1 frame (renderStill). Keyframes are partitioned with a boundary key. Split all splits every clip under the playhead |
| F07b | Trim | U+E | Drag the right edge of a 6 s clip to 4 s, then the left edge +1 s; try to extend past the media end | Duration 3 s with `sourceIn` 1 s. Extension is clamped to the media length. With the magnet on, later main clips shift left by the trimmed amount. Image clips can be extended without limit |
| F07c | Delete and ripple | U+E | Magnet ON: delete the middle of 3 main clips. Magnet OFF: same. Overlay: Shift+Delete | ON: the gap closes. OFF: the gap remains, rendering black (or the background colour). Shift+Delete on an overlay closes the gap on that track only |
| F07d | Q/W | U | Playhead at 2 s on clip [0, 6) of the main track | Q: the clip becomes [0, 4) with `sourceIn` 2 s. W: the clip becomes [0, 2). Both ripple following clips |
| F07e | Duplicate, copy, paste | E | Ctrl+D on a main clip; Ctrl+C on text, seek, Ctrl+V | The main duplicate is inserted right after and later clips ripple. The pasted text lands at the playhead on a free text track; ids are new and effects are deep-copied |
| F08a | Magnet | E | Toggle P, move a main clip to leave a gap, toggle P on | The toolbar toggle state changes. Turning on compacts the main track |
| F08b | Snapping | E | Drag an overlay clip within 6 px of the playhead and of another clip's edge; repeat holding Alt | It snaps exactly to the frame of the target and the snap line shows. With Alt it does not snap. N toggles snapping |
| F08c | Linkage | U | Text on track T1 starts at 3 s inside main clip B [2, 5); delete main clip A [0, 2) (ripple) with linkage ON/OFF | ON: text start = 1 s. OFF: text start = 3 s |
| F09 | Undo/redo | U+E | Fuzz: 2000 random commands (seeded), each checked by invariants; undo all, then redo all. E: drag a clip (one gesture) then Ctrl+Z | Invariants hold after every step. Undo-all deep-equals the initial project and redo-all deep-equals the final one. One drag = one undo step. History is capped at 200 |
| F10 | Navigation | E | Ctrl+wheel over the timeline; Ctrl+= ×3; Shift+Z; click the ruler at x; play past the right edge | Zoom centres on the cursor. Fit shows the whole project in 90% of the width. A ruler click seeks to the frame at x. The view page-scrolls during playback. Filmstrip tiles and waveform render for each clip (non-blank pixels at the clip rect) |
| F11a | Playback and transport | E | Space, wait 2 s, Space; ←, →, Shift+→, ↓, Home, End; L L, K, J | The playhead advances about 2 s (±2 frames). Steps move 1/1/5 frames exactly. ↓ lands on the next cut. L L plays at 2×; J plays reverse; K stops |
| F11b | A/V sync (preview) | E | Put `avsync_30.mp4` on main, play 8 s, record `getAvStats()` every rAF | `|avDriftMs| ≤ 34` for 99% of samples. Late frames ≤ 1% |
| F11c | A/V sync (manual) | M | Play `avsync_30.mp4`, then the same at 2.0× speed with preserve pitch | The flash and beep are perceived together; no audible clicks |
| F11d | Preview performance | E | 2 × 1080p layers + text + `glitch` + `blur`, playing 30 s | `getStats().fps ≥ 29` and `renderMs` p95 ≤ 8 |
| F12a | Transform | E+U | Drag the gizmo centre by +100 px, drag a corner to scale 1.5×, rotate 30° with the handle; inspector X = 0.1 | Model values match (x≈Δ/W…). `renderStill` shows the layer at the expected place: the centroid of a solid-colour test image within 2 px of `layerMatrix`'s prediction (U: `layerMatrix` unit tests with exact matrices) |
| F12b | Crop / flip / rotate 90 | E | Crop 16:9 → 1:1 with Confirm; Shift+H; Ctrl+Shift+R | The crop is set with a centred square. flipH toggles (renderStill mirrored: pixel(x) = previous pixel(W−x)). Rotation += 90 |
| F12c | Opacity | U(GL)+E | Opacity 0.5 white over black | Output pixel = 128 ± 2 |
| F13a | Keyframes | U | `evalProp` with keys at 0 (v=0, linear) and 1 s (v=1), and easeIn/out/inOut/hold | Linear 0.5 at 0.5 s; easeInOut(0.5) = 0.5; hold = 0 until 1 s; values before and after the keys are held |
| F13b | Keyframe UI | E | On a video clip: playhead 0 → ◇ position; seek 2 s → drag the gizmo (auto-key); ◀ ▶; drag the timeline diamond to 1.5 s; set ease | Two keys exist; the second was moved to 1.5 s. The diamond renders on the clip. renderStill at 0.75 s shows the interpolated position. ◇ state is filled at key times |
| F13c | Split/trim keep keys | U | Keys at 1, 3, 5 s; split at 2 s; trim left 0.5 s | The left gets keys 1 s and a boundary at 2 s. The right gets a boundary at 0 and keys at 1 and 3. After the trim, keys shift −0.5 s |
| F14 | Speed | U+E | Set 2× on a 6 s clip (main, magnet) and 0.5× on another; toggle preserve pitch; play | Durations 3 s and 12 s, frame-aligned; later clips ripple. renderStill at local 1 s shows source 2 s (2×). Preview audio: 2× with preserve pitch uses the stretched file after it is ready (pitch of `tone440` stays 440 Hz ± 5 via FFT in the export test F26c) |
| F15a | Volume and fades | U | `clipGainAt` with volumeDb −6, fadeIn 1 s, fadeOut 1 s, plus volume keyframes | Values match the formula; −60 dB → 0 |
| F15b | Volume line | E | Drag the audio clip's volume line down until the tooltip says −6.0 dB | `volumeDb` = −6.0; the waveform height scales |
| F16a | Text add and edit | E | Press T; type "Hello" in the inspector; double-click on the canvas, type " world", Esc | A text clip of 3 s at the playhead reads "Hello world". It renders centred (non-transparent pixels around the canvas centre) |
| F16b | Text styling | E (golden) | Apply bold, 120 px, colour #FF0000, stroke 8 #000, background box, shadow, align left, letterSpacing 0.1, maxWidth 0.5 with a long string | Golden image `text_style.png` via renderStill: per-pixel diff ≤ 2% of pixels above 16 levels. Wrapping happens at 0.5 W |
| F16c | Fonts | E | Font list contains bundled (Inter, Montserrat…) and system families; pick "DejaVu Serif" | The rendered glyph shapes differ from Inter (pixel diff > 5%). Export (F26) uses the same font (parity test) |
| F16d | Text animations | U+E | in=`typewriter` 1 s, out=`fade-out` 0.5 s, loop=`wave` | At t = 0.5 s, half the chars are visible. During the out, opacity ramps. The loop is active between them. Out-only clips: no in |
| F17 | Emoji stickers | E | Stickers tab → Animals → click 🐱 "+"; scale 2; in=`pop` | A sticker clip is added; renderStill contains coloured pixels (not monochrome) at the centre; pop scales from 0 over 0.5 s |
| F18 | Filters | U+E | Apply `noir` at intensity 1 and 0.5 to `bars709.mp4`; a filter clip `warm` over two clips | `noir` at 1: output saturation ≈ 0 (max channel spread ≤ 3/255). At 0.5: halfway (lerp of params). The filter clip affects both clips only in its time range. Catalog ids = shader registry ids (U) |
| F19 | Color adjust | U(GL)+E | saturation −1; exposure +0.5 on a mid-grey 0.5 frame; vignette 1 | Saturation −1: grey output. Exposure: luma increases (matches the TS reference implementation within 2/255). Vignette: corners darker than centre by > 30% |
| F20 | Effects | E | Apply each of the 25 effects at defaults to `bars709.mp4` frame 1 s and render; then as an effect clip over 2 tracks | Every effect changes the image (PSNR vs. original < 40 dB) and none produce NaN/black frames (mean luma > 2). Animated effects differ between t and t+1 frame but are identical across two renders of the same t (determinism). Effect clip scope: tracks below are affected, tracks above are not |
| F21a | Transitions | U | `addTransition` between adjacent clips; durations 3 s on 2 s clips; non-adjacent clips | Duration clamped to 2 s. Non-adjacent → error. Removing or moving a neighbour drops or clamps the transition. Total project duration unchanged |
| F21b | Transition render | E | Every transition at progress 0.0, 0.5 and 1.0 (via renderStill at cut − d/2, cut, cut + d/2 − 1 frame) between a red and a blue clip | Progress 0 ≈ the red frame and 1 ≈ the blue frame (PSNR ≥ 30 dB); 0.5 differs from both. No smoothstep-undefined artifacts (golden check for `fade-black`) |
| F21c | Transition UI | E | Hover a cut, click "+"; drop "Cube" on a cut; drop it on an isolated edge; "Apply to all" | Chip and shaded band render; the inspector shows duration/ease. The isolated drop shows a toast. Apply to all sets every cut on the track |
| F22 | Masks | U(GL)+E | Each shape on a white layer over black: feather 0, then 0.2; invert; keyframe cx 0 → 0.25 over 1 s | Pixel inside = 255 and outside = 0 (feather 0). Feathered edge width ≈ feather × short side ±10%. Invert swaps them. Keyframed centre moves. The gizmo handles change the matching fields |
| F23 | Blend modes | U(GL) | For each of the 14 modes, composite fixed colours (b = 0.25, 0.5, 0.75; s = 0.2, 0.6) at opacity 1 and 0.5 | Output = W3C formula (CPU reference) within 1/255 |
| F24 | Chroma key | E | Apply to `green.mp4` with the eyedropper on the green; similarity defaults | Green-area alpha ≤ 0.02, subject alpha ≥ 0.98; spill: no green cast on the subject edge (G ≤ max(R,B) + 10/255 in a 3 px edge band). Keyframing similarity works |
| F25 | Canvas | E | Switch ratio 16:9 → 9:16 → 1:1 → custom 1000×1000; background colour #3DDC97; blur level 3; image | Canvas W×H = 1920×1080 → 1080×1920 → 1080×1080 → 1000×1000. Clip transforms are preserved (normalized). The letterbox area shows the colour, then the blurred clip (variance lower than the clip), then the image |
| F26a | Export H.264 (NVENC) | E | Export a 10 s mixed project (2 video, text, sticker, transition, filter, effect, audio) at 1080p30 Recommended, H.264, Auto | Finishes. ffprobe: h264, yuv420p, 1920×1080, 30/1, bt709 tags, AAC 48 kHz stereo, duration 10.00 s ± 1 frame. The encoder used is `h264_nvenc` (on this machine). Speed ≥ 60 fps. The file is valid with `+faststart` (moov before mdat) |
| F26b | Encoder fallback | E | Settings: ffmpeg path to a wrapper that fails `h264_nvenc`; export | It falls back to `h264_vaapi` or `libx264` automatically; `fellBackFrom = 'h264_nvenc'`; the output is valid |
| F26c | HEVC / MOV / sizes / fps | E | Export HEVC MOV at 720p 9:16 at 25 fps; 2160p; 480p | hevc with `hvc1` tag; 720×1280; 25/1; 2160p is 3840×2160; 480p is 856×480. The frame count equals ceil(dur × fps) |
| F26d | Export A/V sync | E | Export `avsync_30.mp4` on main | In the output, flash frames (`signalstats` YAVG peak) and beeps (`silencedetect` ends) align within 1 frame (≤ 33 ms) at every second |
| F26e | Cancel and errors | E | Start a 60 s export, cancel at 30% | Every ffmpeg child is gone within 3 s (`pgrep`), no `.part` or tmp files remain, and the editor is responsive |
| F26f | Preview/export parity (T-PARITY) | E | For 6 times in the mixed project: `renderStill(t)` (preview path, decode via WebCodecs) vs. the export runner's pre-encode RGBA (`exportStill` test hook) | PSNR ≥ 40 dB for every frame (text, effects, transitions included). Separately, raw decoder parity on `bars709.mp4` (no effects) gives PSNR ≥ 45 dB |
| F27 | Core shortcuts | E | Run each P0 key in §14 against a scripted state; focus the text inspector textarea and press Space, Q, Delete | Each action fires its command (observed in the store). In the textarea, keys type text and do not trigger editor actions |
| F28a | Shell | E | Window min size, maximize/restore via the title bar, double-click splitter reset, layout presets | Controls work on Wayland; sizes persist across restart |
| F28b | Diagnostics | E | Open Settings › About | Shows the Electron/Chrome versions, the ffmpeg path, encoder ✓/✗ (`av1_nvenc` absent or ✗) and the WebGL renderer containing "NVIDIA" |

### 16.2 Cross-cutting tests

| ID | Area | Kind | Pass criteria |
|---|---|---|---|
| T-INV | Invariants | U | `checkInvariants` runs after every command in all unit tests (a wrapper). The F09 fuzz covers random sequences |
| T-TIME | Time | U | `ticksPerFrame` is an integer for all FPS_PRESETS. `frameFloor`/`formatTimecode` round-trip for 1 h at 29.97. 48 kHz and 44.1 kHz samples are integral |
| T-ARGS | ffmpeg args | U | Snapshot tests for every builder in `shared/ffmpeg-args/*`. The atempo chain covers 0.1–100 with factors in [0.5, 2] whose product is within 1e-6 |
| T-OFFSET | Start offset | E | `offset.mp4`: renderStill(0) and the exported first frame both equal the ffmpeg frame 0 of the file (PSNR ≥ 40) |
| T-ROTATE | Rotation | E | `rotated90.mp4` shows upright in preview (via the transcode or original + compositor rotation) and in export; the canvas adapts to 9:16 |
| T-SEC | Security | E | `fetch('media://asset/unknown/original')` → 403. A path traversal `media://cache/../..` → 403. Navigation away from `app://` is blocked. `window.require` is undefined in the editor window |
| T-PERF | Performance | E | Timeline with 500 clips: scroll at ≥ 55 fps. Import of 50 files: UI stays responsive (no main-thread task > 100 ms) |

---

## 17. Risks and mitigations

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| 1 | **mediabunny `UrlSource` over the custom `media://` scheme**: Range, CORS or streaming quirks (R§6.2) | Medium | Preview blocked | W2 ships the 206 handler with CORS on day 1 and an e2e fetch test. Fallback: a custom mediabunny `Source` that reads through `fetch` with explicit Range, or a 127.0.0.1 HTTP server with a random token |
| 2 | **Software WebCodecs decode load**: several 1080p layers plus effects | Medium | Preview < 30 fps | Short-GOP preview files; quality ½/¼ also lowers decode via P1 proxies (540p); decode-ahead caps. Later: nvidia-vaapi-driver detection to enable `VaapiOnNvidiaGPUs` (R§6.7) |
| 3 | **`VideoFrame.copyTo` cost and format variance** (I420 vs NV12 vs RGBA) | Low–Med | CPU and colour mismatch | Support I420/NV12/RGBA in the shader; measure copy time (3 MB per 1080p frame, sub-ms); fall back to `texImage2D(VideoFrame)` with a flagged parity warning |
| 4 | **Node-enabled export window**: security surface | Low | Code execution if hostile content loaded | Loads only `app://ui/export.html`; navigation and new windows denied; no remote content; CSP `default-src 'self'`; project text is rendered only through Canvas2D, never as HTML |
| 5 | **YUV packing / PBO correctness** (alignment, flips, odd sizes) | Medium | Corrupt exports | Width multiple of 8 and height multiple of 4 enforced; U tests of the packer on a CPU reference; T-PARITY golden tests |
| 6 | **VFR / start-offset / rotation mismatches** between preview and export | Medium | Off-by-frames, rotated frames | VFR always transcoded with the same `fps=avg` conform as export; first-timestamp normalization in both; T-OFFSET and T-ROTATE tests |
| 7 | **NVENC session limits / driver issues** | Low | Export fails | Startup trial encode; automatic fallback chain; 1 export at a time and transcodes paused |
| 8 | **Fonts differ between windows** (not loaded in time) | Medium | Text mismatch | Explicit `document.fonts.load` before frame 0; T-PARITY includes text; bundled fonts preferred in presets |
| 9 | **Audio scheduling glitches** (main-thread GC/jank) with AudioBufferSourceNodes | Medium | Clicks or dropouts | 1.5 s lookahead; 30 ms ramps; buffers decoded ahead; P1 option: an AudioWorklet mixer with a SAB ring (needs COOP/COEP on `app://`) |
| 10 | **Preserve-pitch preview** needs a stretched derived file | Low | Short pitch-shifted interval | Fast atempo job (100× real time); a "preparing audio" chip; export always correct |
| 11 | **Hidden-window WebGL falls back to SwiftShader** on some systems | Low | Very slow export | Check `RENDERER` at start and warn in progress; diagnostics show it |
| 12 | **Scope creep from the CapCut catalog** (thousands of presets) | High | Schedule | Fixed P0 catalog (§15); a parametric engine; content additions are data-only PRs to `shared/catalog` plus shaders |
| 13 | **Licensing** (GPL ffmpeg bundle, gl-transitions headers, fonts, emoji) | Low | Legal | THIRD_PARTY_NOTICES sections; ffmpeg as a separate executable with a source offer; never copy OBS, Shadertoy or easings.net code; no CapCut names or assets |
| 14 | **TypeScript 7 / strip-types incompatibilities** in shared code | Low | Tests fail to run | D15 rules; a CI lint rule bans `enum`/`namespace`/parameter properties in `shared/` and `tests/` |
| 15 | **Wayland quirks** (frameless CSD, fractional scaling, no `setPosition`) | Low | Cosmetic | No features depend on window positioning; `uiScale` setting; an X11 fallback toggle |
