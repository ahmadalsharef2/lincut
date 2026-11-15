# LinCut UI reference (from the CapCut desktop beginner tutorial)

Source: https://www.capcut.com/resource/capcut-tutorial-for-beginners and its 20 screenshots of
CapCut desktop / web (Nov 2026). This file is the authority for layout and interaction; SPEC.md is the
authority for the data model and architecture. Where they disagree on UI, this file wins.

We match the *layout, workflow and interaction model*. We do **not** copy CapCut's name, logo,
icons, colours or stock assets: LinCut has its own name, logo, accent colour and bundled assets.

## 1. The beginner workflow that must work end to end

1. Home screen → **Create project** (big primary button).
2. Editor opens empty. The media panel shows a dashed drop box: **(+) Import — "Videos, audios, and images"**.
   Files can also be dragged from the file manager straight into the window.
3. Drag media from the panel onto the timeline. Empty timeline shows the placeholder
   **"Drag material here and start to create"** inside the main track lane.
4. Move the playhead, press **Split** (Ctrl+B) to cut, delete unwanted parts.
5. Add filters / effects (e.g. search "vintage" → "Old TV" effect), transitions between clips,
   text (Default text, text templates), stickers, music / sound effects.
6. **Export** (top-right primary button) → Export dialog → file written to disk.
7. Autosave runs constantly; the title bar shows "✓ Auto saved: HH:MM:SS".

## 2. Window layout (1280×810 reference, scales with window)

```
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│ [logo LinCut] [Menu ▾]  ✓ Auto saved: 10:42:31     <project name>    [▭▾][⌨ Shortcuts][Export]│ 36px title bar (frameless, draggable)
├──────────────────────────────┬─────────────────────────────┬───────────────────────────────┤
│ MEDIA PANEL (≈37% width)     │ PLAYER (≈33%)               │ INSPECTOR (≈30%)              │
│ tab strip w/ icon+label      │ "Player"              ≡     │ tabs depend on selection      │ top area ≈55% height
│ ┌──────┬──────────────────┐  │                             │                               │
│ │subnav│ search / grid    │  │      preview canvas         │                               │
│ │105px │                  │  │                             │                               │
│ └──────┴──────────────────┘  │ 00:00:09:04 00:01:00:00 ▶  [Full][⊙][Ratio][⤢]              │
├──────────────────────────────┴─────────────────────────────┴───────────────────────────────┤
│ TIMELINE TOOLBAR: [↖▾] ↶ ↷ | ][ [ ] 🗑 ⚑ ⧉ ⟲ ◭ ⟳ ⌗ …          🎙 [magnet][snap][link][axis] − ━━○━━ + │ 32px
│ ruler |00:00   |00:05   |00:10 …                                                            │
│ track headers (120px) │ lanes                                                               │ ≈45% height
│  TI 🔒 👁             │   [≡T Title]  (text clip, short bar)                                │
│  🎞 🔒 👁 🔈 … [Cover] │   [Clip name 00:00:26:02 / filmstrip / waveform]  (main track)     │
│  ♪ 🔒   🔈 …          │   [Music name  ~~~~waveform~~~~]                                    │
│ ─ horizontal scrollbar ─                                                                    │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Four panels with ~6px gutters on a near-black app background; each panel has ~8px rounded
  corners and a slightly lighter surface.
- The splitter between the top row and the timeline, and between the three top panels, is draggable.
- The layout toggle (▭▾ in the title bar) offers presets: Default, "Media left / player big",
  and "Inspector hidden".

## 3. Title bar

- Left: logo + "LinCut", **Menu ▾** dropdown (File: New project, Open, Save, Save as, Import media,
  Export, Project settings, Preferences, Exit; Edit: Undo, Redo, Cut, Copy, Paste, Delete,
  Select all; View; Help: Keyboard shortcuts, About).
- "✓ Auto saved: HH:MM:SS" status, check icon in accent colour; turns to "Saving…" while writing.
- Centre: project name, click to rename inline.
- Right: layout menu, **Shortcuts** button (opens the shortcut sheet), **Export** primary button
  (accent filled, upload icon), then minimise / maximise / close (custom, frameless window).

## 4. Media panel (top-left)

Tab strip (icon above label, active tab in accent colour; overflow scrolls with a » chevron):
**Media · Audio · Text · Stickers · Effects · Transitions · Captions · Filters · Adjustment · Templates**

Each tab = left sub-nav column (rounded pill buttons, active item accent text, "▾" for expandable
groups) + content area (optional search box "Search …", filter button "All ⇅", then sections with
small grey headings and a grid of tiles, 3 columns at default width, tile ≈ 86×86 with label below).

| Tab | Sub-nav | Content |
|---|---|---|
| Media | ▾ Device (Import, Your presets), Library (bundled sample clips/backgrounds) | "+ Import" button at top; imported media tiles: thumbnail, "Added" badge top-left once on timeline, duration top-right "00:38", truncated file name below. Empty state = dashed drop box. Double-click tile → preview in player; drag to timeline; "+" on hover = append to main track at playhead. |
| Audio | Music, Sound effects, Extract audio | Rows: 32px artwork, bold title, "artist · 01:24", star (favourite) and "+" add button. Search "Search songs or artists". Extract audio = pick a video file → its audio becomes an audio asset. |
| Text | ▾ Add text (Default, Presets), Text template, Auto captions | "Default text" tile; preset style tiles (outlined, shadowed, neon, gradient-bg, etc.). Click/drag adds a 3 s text clip at playhead on a text track. |
| Stickers | Emoji, Shapes, Arrows, Badges | Grid of emoji/SVG stickers; click/drag adds a 3 s sticker clip. |
| Effects | Video effects, Body effects (later) | Search box ("vintage" finds Old TV, Retro DV, Retro Film…). Tiles show an animated preview on hover. Drag onto the effect track or onto a clip. |
| Transitions | Trending, Basic, Camera, Blur, Light, Slide, Wipe, Glitch | Drag a transition onto the cut between two main-track clips, or click to apply at the cut nearest the playhead. |
| Captions | Auto captions, Add captions | Auto captions: "Spoken language" dropdown, checkboxes (Identify filler words), bottom row "☐ Delete current captions" + accent **Generate** button. |
| Filters | Featured, Life, Movies, Retro, Food, Night, B&W | Tiles of the current frame with the filter applied. Drag to filter track or onto a clip. |
| Adjustment | Custom (new adjustment layer), Presets | Adds an adjustment clip spanning 3 s on a filter/adjust track. |
| Templates | For You, Intro, Outro, Vlog, Business, Lyrics | Built-in templates (our own) that create a set of placeholder clips + text. Lower priority. |

Tiles show a download arrow only for assets that need fetching; all built-in LinCut assets are local.

## 5. Player (top-centre)

- Header "Player" + ≡ menu (preview quality: Full / Half / Quarter; show safe area; background).
- Canvas centred, letterboxed on a darker backdrop, aspect = project ratio.
- Selecting a visual clip shows a white bounding box with 4 corner handles (scale), edge drag
  (move) and a circular **rotate handle below the box** (⟳ icon in a circle). Drag directly in the
  preview to move/scale/rotate; snapping guides to centre lines and edges.
- Bottom bar: current timecode in **accent colour** `HH:MM:SS:FF`, total duration in grey, a
  timecode-format toggle, centred ▶/❚❚, right side: **Full** (preview resolution), ⊙ (zoom to fit),
  **Ratio** dropdown (Original, 16:9, 9:16, 1:1, 4:3, 3:4, 4:5, 21:9, 2.35:1), ⤢ fullscreen.

## 6. Inspector (top-right)

Nothing selected → **Details**: Name, Path, Aspect ratio, Resolution, Color space (Rec. 709 SDR),
Frame rate (30.00fps), Imported media (Stay in original location), Proxy (on/off), with a
**Modify** button bottom-right that opens Project settings.

Every section header row: `☑ Section ▴` (enable checkbox + collapse caret) on the left;
`↺` reset and `◇` keyframe toggle with `‹ ›` previous/next-keyframe arrows on the right.
Every numeric row: label, slider, numeric box with ▴▾ stepper, and its own `◇` keyframe toggle
(filled diamond = keyframe exists at playhead). Bottom-right footer buttons: **Save as preset**,
**Apply to all** (accent).

| Selection | Top tabs | Content |
|---|---|---|
| Video / image clip | Video · Audio · Speed · Animation · Adjustment | **Video** sub-tabs (segmented control): Basic · Remove BG · Mask · Canvas. Basic: Transform (Scale slider+%, Uniform scale toggle, Position X/Y, Rotate ° with knob, 6 align buttons + flip H/V), Blend (mode dropdown, Opacity %), Stabilize. Remove BG: Chroma key (colour picker swatch + eyedropper in player, Intensity, Shadow), Auto removal (P2). Mask: Linear, Mirror, Circle, Rectangle, Heart, Star; Feather, Invert, Size, Rotation. Canvas: background None/Blur/Colour/Image. **Audio**: Volume dB, Fade in s, Fade out s, Normalize loudness, Noise reduction, Voice changer. **Speed**: Normal (0.1×–100× slider + duration field, "Pitch" toggle) / Curve (presets: Montage, Hero, Bullet, Jump cut, Flash in, Flash out, Custom). **Animation**: In · Out · Combo tabs, tile grid + Duration slider. **Adjustment**: Basic (LUT dropdown + intensity, Temperature, Tint, Saturation, Brightness, Contrast, Highlights, Shadows, Whites, Blacks, Light sensing/Exposure, Sharpen, Clarity, Fade, Vignette, Grain), HSL (8 colour chips × Hue/Sat/Lum), Curves (RGB/R/G/B). |
| Audio clip | Basic · Voice changer · Speed | Volume (dB, "0.0dB"), Fade in, Fade out, Normalize loudness, Noise reduction (enhance voice), Beats (auto mark). Voice changer tiles (Chipmunk, Deep, Robot, Echo, Telephone, Megaphone, Vibrato…). |
| Text clip | Text · Animation · Text to speech | Text sub-tabs Basic · Templates · Effects. Basic: textarea with content, Font dropdown (system fonts via fontconfig + bundled), Font size slider, Pattern **B U I**, Case **TT tt Tt**, Color swatch ◇, Character spacing, Line spacing, Alignment, Stroke (colour, width), Background (colour, opacity, roundness, padding), Shadow (colour, opacity, blur, distance, angle), then Transform block like video. Animation In/Out/Loop. TTS: voice cards grid (2 columns: avatar, name, language/style), "☐ Update speech according to script", **Generate speech** button. |
| Sticker clip | Sticker · Animation | Transform + Opacity + animation. |
| Effect clip | Special effects | Name, effect parameters (e.g. Speed 0-100, Intensity) each with slider + numeric + ◇. |
| Filter clip | Filter | Filter name + Intensity 0-100. |
| Transition | Transition | Name, Duration slider (0.1–max s), "Apply to all". |

## 7. Timeline (bottom)

**Toolbar left**: selection tool ↖ with ▾ (Select A / Split-blade B), undo, redo │ Split `][`,
Delete left `[` (Q), Delete right `]` (W), Delete 🗑 │ Marker ⚑, Freeze frame, Reverse ⟲,
Mirror ◭, Rotate ⟳, Crop ⌗ (enabled only when a visual clip is selected; disabled = 35% opacity).
**Toolbar right**: 🎙 Record voiceover │ toggles (accent tinted when ON): **Main track magnet**,
**Auto snapping**, **Linkage** (link audio to video), **Preview axis** (scrub preview follows
mouse) │ zoom: `−` slider `+`, "Zoom to fit" (Shift+Z).

**Ruler**: `|00:00  |00:05  |00:10` labels with minor ticks; label spacing adapts to zoom
(frames → seconds → minutes). Click/drag on ruler moves the playhead.

**Playhead**: white 1px line full height with a small white rounded "shield" handle in the ruler.

**Track headers** (≈120px): type icon (🎞 video, TI text, ☆ effect, ◐ filter, ♪ audio),
🔒 lock, 👁 hide, 🔈 mute (audio-capable tracks), … more (delete track, rename). The **main track**
header has a **Cover** button (pencil + "Cover") to choose the project thumbnail frame.

**Track order** (top → bottom): effect/filter tracks, text/sticker tracks, overlay video tracks,
**main track** (magnetic), audio tracks. Tracks are created automatically when a clip is dropped
above/below existing lanes and removed automatically when they become empty.

**Clip look**:
- Main/overlay video: ~64px tall; top strip with clip name + duration `00:00:26:02`; filmstrip
  thumbnails; thin waveform at the bottom if the clip has audio. Selected = 2px white outline with
  trim handles (left/right edge grips). Speed ≠ 1 shows a badge "2.0x"; keyframes show as small
  diamonds along the bottom of the clip; transitions show as a small bow-tie icon on the cut.
- Text: short ~20px bar, warm terracotta, "≡T" icon + text content.
- Sticker: same height as text, yellow-ish.
- Effect: ~20px purple bar with ☆ icon + effect name.
- Filter / adjustment: ~20px bar, purple-blue with ◐ icon.
- Audio: ~40px tall dark-blue bar with name and light-blue waveform; music beat markers are small
  yellow dots under the clip.
- Main track empty: dashed lane with "🎞 Drag material here and start to create".

**Behaviours**:
- Main track is **magnetic** when the magnet is on: no gaps; dragging reorders; deleting ripples.
- Snapping to playhead, clip edges, markers and beat markers (with a thin accent snap line).
- Drag a clip vertically to move it between tracks; drag above the top track creates a new track.
- Edge drag = trim (cannot exceed source length for video/audio; images and text are unlimited).
- Click empty area = deselect; drag on empty area = marquee multi-select; Ctrl/Shift click adds.
- Ctrl+wheel = zoom around the mouse; wheel = horizontal scroll; Shift+wheel = vertical scroll.
- Right-click on a clip opens the context menu (see §8).
- Horizontal scrollbar at the bottom; the timeline always extends ≥ 30 s past the last clip.

## 8. Clip context menu (right-click)

Copy `Ctrl C` · Cut `Ctrl X` · Paste `Ctrl V` · Copy attributes `Ctrl Shift C` · Paste attributes
`Ctrl Shift V` · Delete · Duplicate · Split `Ctrl B` · Split scenes (auto scene detection, ffmpeg
`scdet`) · Freeze frame · Reverse · Separate audio · Extract audio · Replace clip… · Deactivate
clip `V` · Group / Ungroup · Export selected clips · Range ▸ (Set in, Set out, Clear).

## 9. Export dialog (modal ≈ 600×560)

Title "Export". Left: cover preview with "✎ Edit cover" chip. Right column:
- **Name** field (defaults to project name), **Export to** path field + 📁 folder picker.
- `☑ Video ▴`: Resolution (480p, 720p, 1080p, 2K, 4K), Bit rate (Lower, Recommended, Higher,
  Custom → Kbps field + CBR/VBR radios), Codec (H.264, HEVC, AV1*, plus "Hardware (NVENC/VAAPI)
  if available"), Format (mp4, mov, webm*, gif*), Frame rate (24, 25, 30, 50, 60 fps),
  "Color space: Rec. 709 SDR".
- `☐ Audio ▴`: export audio only, Format (MP3, WAV, AAC, FLAC).
- Footer: 🎞 "Duration: 18s | Size: about 18 MB" (estimated from bitrate × duration),
  **Export** (accent) and **Cancel** buttons.
- During export the dialog shows the cover, a progress bar with %, elapsed/remaining time and
  Cancel; when done: "Exported ✓", **Open folder**, **Play**, **Close**.

## 10. Home screen

- Left sidebar: logo, big accent **+ Create project** button, Home, Templates, Recent projects,
  Settings.
- Main area: hero strip with **Create project** and "Import media to new project", then
  "Projects" grid: 16:9 thumbnail cards (cover frame), name, duration, last-modified, size;
  hover shows ⋯ menu (Rename, Duplicate, Delete, Show in folder). Search box and sort
  (Last modified / Name). Drop files onto the home screen to create a new project with them.

## 11. Visual style (LinCut's own palette — not CapCut's)

| Token | Value | Use |
|---|---|---|
| `--bg-app` | `#0c0d10` | window background / gutters |
| `--bg-panel` | `#18191d` | panels |
| `--bg-raised` | `#222329` | inputs, sub-nav pills, tiles |
| `--bg-hover` | `#2b2d34` | hover |
| `--border` | `#2f3139` | 1px separators |
| `--text` | `#e8e9ee` | primary text |
| `--text-dim` | `#9a9caa` | labels, secondary |
| `--text-faint` | `#5f6270` | disabled |
| `--accent` | `#7c6cff` | LinCut violet: active tabs, primary buttons, timecode, toggles |
| `--accent-2` | `#22d3b8` | secondary highlight (snap line, success) |
| `--danger` | `#ff5d6c` | delete, errors |
| clip video | `#1f6f78` header / `#123c42` body | |
| clip audio | `#1d3f73` / waveform `#6fa8ff` | |
| clip text | `#b5533c` | |
| clip sticker | `#b58a2a` | |
| clip effect | `#7a4fc9` | |
| clip filter/adjust | `#4a55c9` | |

Font: Inter (installed) → system-ui fallback; 12px base UI size, 11px labels, 13px panel titles.
Radius 8px panels, 6px controls, 4px clips. Icons: lucide-react, 16px, stroke 1.75.
Density: compact (row height 28px in inspector, 32px toolbar buttons).

## 12. Keyboard shortcuts (shown by the Shortcuts button)

| Action | Keys |
|---|---|
| Play / pause | Space |
| Split at playhead | Ctrl+B |
| Select tool / Blade tool | A / B (blade: click on a clip splits it there) |
| Delete left of playhead / right of playhead | Q / W |
| Delete (ripple on main track) | Delete / Backspace |
| Undo / Redo | Ctrl+Z / Ctrl+Shift+Z (and Ctrl+Y) |
| Copy / Cut / Paste / Duplicate | Ctrl+C / Ctrl+X / Ctrl+V / Ctrl+D |
| Copy / paste attributes | Ctrl+Shift+C / Ctrl+Shift+V |
| Select all | Ctrl+A |
| Previous / next frame | ← / → |
| Jump back / forward 1 s | Shift+← / Shift+→ |
| Previous / next edit point | ↑ / ↓ |
| Go to start / end | Home / End |
| Zoom in / out timeline | Ctrl+= / Ctrl+- (and Ctrl+wheel) |
| Zoom to fit | Shift+Z |
| Add marker | M |
| Freeze frame | Shift+F |
| Toggle main track magnet | Shift+M |
| Toggle snapping | N |
| Toggle linkage | Ctrl+L |
| Deactivate / reactivate clip | V |
| Import media | Ctrl+I |
| Export | Ctrl+E |
| Save | Ctrl+S |
| Fullscreen preview | Ctrl+Shift+F |
| Keyframe at playhead for focused property | K |
