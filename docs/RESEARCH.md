# LinCut research notes (merged)

These notes merge six research passes. They feed the build spec in [`SPEC.md`](./SPEC.md). Read SPEC.md first when you implement something. Come back here for the details: exact ffmpeg commands, measured numbers, GLSL code, CapCut behaviour and sources.

LinCut is an **original** video editor for Linux in the same class as CapCut. We copy feature *mechanics* only. Do **not** use CapCut's name, logo, icons, asset thumbnails, preset names, effect, filter or sticker assets, fonts or music. Many CapCut filter names reference real brands and films (Fuji, Hasselblad, Wong Kar-wai, Kendall…). Never reuse them.

**Target machine:** Zorin OS 18 (Ubuntu 24.04 base), Wayland session, NVIDIA RTX 3060 12 GB (driver 595.99), 12 cores, Node 22 (Electron's internal Node is 24.22), Electron 45.3.x (Chromium 156.0.8078.100, V8 15.6), Vite 8, system ffmpeg/ffprobe 6.1.1-3ubuntu5.

## Contents

1. [Reliability legend](#1-reliability-legend)
2. [CapCut Desktop feature inventory](#2-capcut-desktop-feature-inventory-2025-2026)
3. [CapCut Desktop UI/UX reference](#3-capcut-desktop-uiux-reference)
4. [Keyboard shortcuts (consensus)](#4-keyboard-shortcuts-consensus)
5. [Open-source NLEs and lessons](#5-open-source-nles-and-architecture-lessons)
6. [Platform facts: Electron 45 / Chromium 156 on this Linux machine](#6-platform-facts-electron-45--chromium-156-on-this-linux-machine)
7. [ffmpeg recipes (probe, proxies, thumbnails, peaks, export)](#7-ffmpeg-recipes)
8. [Preview and export options evaluated](#8-preview-and-export-options-evaluated)
9. [Data model proposal from research](#9-data-model-proposal-from-research)
10. [Implementation pitfalls and fixes](#10-implementation-pitfalls-and-fixes)
11. [Local / offline AI and smart features](#11-local--offline-ai-and-smart-features)
12. [WebGL2 effects catalog (GLSL ES 3.00)](#12-webgl2-effects-catalog-glsl-es-300)
13. [Build tooling and packaging](#13-build-tooling-and-packaging)
14. [Licensing summary](#14-licensing-summary)
15. [Sources](#15-sources)

---

## 1. Reliability legend

- **[V] Verified.** The fact comes from a source: CapCut help or resource pages, the LitCommerce cheat sheet PDF, two or more agreeing tutorials, or the reverse-engineered **pyCapCut** metadata (GitHub GuanYixuan/pyCapCut, `pycapcut/metadata/*.py`). pyCapCut is the most exact source. It lists the resource IDs CapCut really writes to `draft_content.json` for masks, blend modes, transitions, animations, effects, filters, fonts, voice effects and keyframe types.
- **[K] / [KB] Prior knowledge.** Detailed knowledge of current CapCut desktop builds (4.x–6.x). It matches tutorials, but no text source was found this session. The structure is accurate. Treat labels, pixel sizes and hex values as approximate.
- **[LinCut]** A recommendation for our implementation.
- **[M] Measured.** Checked on the target machine this session. The scratch scripts are in `/tmp/claude-1000/-home-ahmad-Downloads-projects-video-editor/0220bc51-0ad0-4fa5-99d4-c46584624763/scratchpad/` (`bench/pipe.mjs`, `js/pipe.mjs`, `etest/main*.cjs`).
- **Feasibility tags**:
  - **OFFLINE-EASY**: ffmpeg filters or WebGL shaders are enough.
  - **OFFLINE-ML**: needs a local model; an RTX 3060 can run it.
  - **CLOUD-ONLY / CONTENT**: needs server-side generation, or an asset library we must make or source ourselves.

---

## 2. CapCut Desktop feature inventory (2025-2026)

### 2.0 Scale of CapCut's content catalog [V, pyCapCut metadata counts; VIP = Pro-only]

| Catalog | Total | VIP |
|---|---|---|
| Transitions | 1137 | 985 |
| Video scene effects | 1583 | 1269 |
| Body ("character") effects | 254 | 131 |
| Filters | 454 | 342 |
| Video in / out / combo animations | 251 / 219 / 108 | — |
| Text in / out / loop animations | 182 / 100 / 81 | — |
| Audio voice/scene effects | 213 | 175 |
| Fonts | 348 | 188 |

**What this means for us:** much of CapCut's value is its preset catalog. LinCut needs a parametric engine plus about **30–80 well-made presets per category** to feel complete.

CapCut's asset library (effects, filters, stickers, music, templates) is proprietary content downloaded from ByteDance servers. LinCut ships only its own original or CC0/OFL/MIT assets.

### 2.1 Import and media management
- **Import [V]:** an Import button, or drag-and-drop from the file manager. Folders and many formats are supported.
- **Auto project settings [V]:** the project takes its aspect ratio from the first clip ("Original/Adapted").
- **Stock library [V]:** Media › Library, with categories AI materials, Trending, Green screen, Life, Scenery and Intro. **CONTENT.**
- **Spaces [V]:** cloud project and media storage, and "Sync exported videos to Space". **CLOUD.** Skip it, or offer a local folder sync.
- **Proxy mode [V]:** edit with low-resolution copies and export from the originals. It lives in Settings › Performance › Proxy, or in Project settings, depending on the build.
- **Performance and preview [V]:** a hardware-acceleration toggle (Performance tab), and a preview-resolution control in the player.
- **Media panel [KB]:** filter by type, sort, list/grid view, hover-scrub preview, a used-in-timeline ("Added") badge, a missing-media/relink prompt, and placeholder clips.
- **Other imports [V]:** Premiere project import (help article "Export a Premiere Pro Project to CapCut"), and SRT import (Captions › Add captions › Import file).
- **Templates [V]:** a Templates tab exists; template search on desktop is limited. **CONTENT.**
- **Linux plan:** ffprobe metadata; ffmpeg thumbnail strips and waveforms; NVENC/VAAPI proxies (540p H.264, or MJPEG/DNxHR LB for scrubbing speed); relink by path, size and hash. **OFFLINE-EASY.**

### 2.2 Basic editing

| Feature | CapCut behaviour | Linux |
|---|---|---|
| Split / Split all [V] | Cut at the playhead; Split all cuts every track | OFFLINE-EASY |
| Trim [V] | Drag clip edges; with the main-track magnet on, gaps close (ripple) | OFFLINE-EASY |
| Delete left/right of playhead [V] | Q / W, ripple-style | OFFLINE-EASY |
| Delete [V] | Removes the clip | OFFLINE-EASY |
| Duplicate [KB] | Ctrl+C/V, or right-click › Copy | OFFLINE-EASY |
| Freeze [V] | Inserts a still frame at the playhead (default 3 s) and splits the clip around it | OFFLINE-EASY: ffmpeg frame extract → image clip |
| Reverse [V] | Processes with a progress bar, then swaps in the reversed media | OFFLINE-EASY: ffmpeg `reverse`/`areverse` in chunks, or a reversed proxy |
| Mirror [V] | Horizontal flip | Shader |
| Rotate [V] | 90° steps on the toolbar; any angle in Basic › Rotate | Shader |
| Crop / Resize [V] | Dialog with free or preset ratios (16:9, 9:16, 1:1…), rotate and reset | Shader |
| Replace clip [KB] | Right-click › Replace; keeps duration, effects and keyframes | OFFLINE-EASY |
| Markers, groups, compound clips, activate/deactivate, extract audio [V] | See the shortcuts | OFFLINE-EASY |

**Speed › Normal [V]**
- Range is 0.1x–100x. A Duration field is linked to it.
- "Pitch" checkbox: when it is off, pitch changes with speed.
- "Smooth slow-mo" has two modes: Frame blending (fast) and Optical flow (better, slower). One page says Optical flow outputs 30/50/60 fps and only activates when the clip is slowed.
- Linux: atempo or rubberband for pitch-preserving speed; ffmpeg `minterpolate` (mi_mode=blend / mci); RIFE (rife-ncnn-vulkan) for best quality (OFFLINE-ML).

**Speed › Curve [V]**
- Range 0.1x–10x.
- Presets: Montage, Hero (Hero time), Bullet, Jump cut, Flash in, Flash out, and Custom. Custom is a curve editor where you add, delete and drag points ("beats").
- Applying a preset replaces any earlier velocity edit.
- Linux: model it as a piecewise speed(t). Integrate it to map timeline time to source time, sample frames, and render audio through rubberband with a time map. **OFFLINE-EASY/MEDIUM.**

### 2.3 Canvas, aspect ratio and background
- **Player ratio dropdown [KB]:** Original, 16:9, 4:3, 2.35:1, 2:1, 1.85:1, 9:16, 3:4, 5.8", 1:1, Custom. Sources confirm only that "preset canvases" exist.
- **Background [V]** (Video › Basic › Canvas):
  - **Blur**, with 4 intensity levels: a blurred, cover-scaled copy of the clip fills the empty area.
  - **Color**: a palette plus a picker.
  - **Image**: presets plus upload.
  - "Apply to all" [KB].
- Linux: a two-pass Gaussian blur shader on a cover-scaled copy. **OFFLINE-EASY.**

### 2.4 Multi-track, overlay and picture-in-picture
- Unlimited overlay video tracks, plus text, sticker, effect, filter and adjustment tracks [V/KB].
- Each overlay has its own transform (X/Y, uniform or non-uniform scale, rotation, opacity), blend mode and mask.
- Right-click options include "Move to main track" [KB] and Linkage of attached clips.
- Layer order follows track order. **OFFLINE-EASY** (WebGL2 compositor).

### 2.5 Keyframes
- **Keyframeable properties [V, pyCapCut `KeyframeProperty`]:**
  - KFTypePositionX/Y, in units of half the canvas width or height, with up as positive.
  - KFTypeRotation, in degrees clockwise.
  - KFTypeScaleX/ScaleY, or UNIFORM_SCALE (the two modes are mutually exclusive).
  - KFTypeAlpha.
  - KFTypeSaturation, KFTypeContrast and KFTypeBrightness, each −1..1.
  - KFTypeVolume.
- The UI also keyframes mask parameters, adjustment sliders, filter intensity, chroma key, text properties, sticker transforms and effect intensity [V general / KB].
- **Easing [V, capcut-cli draft schema]:** curveType is `Line`, `EaseIn`, `EaseOut` or `FreeCurveInOut`, plus `keyframe_graph_list` presets (e.g. "Cubic Out").
- Once a property has two or more keyframes, a keyframe graph panel (Alt+K) offers presets (linear, ease in/out/in-out…) and draggable Bézier handles [V/KB].
- Keyframe diamonds appear on the clip in the timeline and can be dragged to retime.
- Linux: per-property keyframe channels with cubic-Bézier easing. **OFFLINE-EASY.**

### 2.6 Masks [V, pyCapCut `MaskType`]
- **Types:**
  - Linear (`line`): hides the lower part by default.
  - Mirror (`mirror`): keeps the band between two lines.
  - Circle.
  - Rectangle.
  - Heart and Star (`geometric_shape`, aspect ratios 1.115 and 1.05).
- **Controls [V/KB]:** position, rotation, size (width/height), feather, round corners (rectangle only) and Invert. All are keyframeable and have on-canvas handles.
- Some builds also have a pen/custom mask [KB, unverified].
- Linux: SDF shapes in a fragment shader, with smoothstep feathering. **OFFLINE-EASY.**

### 2.7 Blend modes [V, pyCapCut `MixModeType`]
- Normal, Darken, Screen, Overlay, Multiply, Lighten, Hard light, Soft light, Linear burn, Color burn and Color dodge: 11 modes counting Normal.
- They live in Video › Basic › Blend, with an opacity slider. **OFFLINE-EASY** (shader).

### 2.8 Chroma key and background removal
- **Chroma key [V]:** Video › Remove BG/Cutout › Chroma key.
  - Color picker (with an eyedropper on the preview), Strength/Intensity, Shadow and Edge feathering.
  - Linux: a YUV-distance key shader plus spill suppression, or ffmpeg `chromakey`/`despill` at export. **OFFLINE-EASY.**
- **Auto removal [V]:** one-click AI person segmentation with a progress bar. Linux: RobustVideoMatting, MODNet, BiRefNet or MediaPipe selfie segmentation via onnxruntime-gpu. Cache alpha mattes as ProRes 4444, PNG sequences or a separate mask video. **OFFLINE-ML.**
- **Custom removal [V]:** Smart brush, Smart eraser and Simple eraser, painted on one frame and propagated across the clip. Linux: SAM2 video propagation. **OFFLINE-ML, heavier.**
- **Cutout stroke/glow outline [KB]:** OFFLINE-EASY once a matte exists.

### 2.9 Stabilization and video fixes
- **Stabilize [V]:** Video › Basic › Stabilize, with Level = Recommended / Minimum cut ("Minimal cropping") / Most stable. Linux: ffmpeg `vidstabdetect` + `vidstabtransform`, or `deshake` as a fallback. **OFFLINE-EASY.**
- **Remove flickers [V, Pro]:** a checkbox in Video › Basic. Linux: ffmpeg `deflicker`.
- **Reduce image noise [V]:** Linux: `hqdn3d`, `nlmeans` or `nlmeans_vulkan`.
- **Relight [V]:** facial, ambient or creative light, with a direction. Linux: depth/normal estimation plus a shading shader. **OFFLINE-ML, hard.**
- **Enhance / upscale [V]:** Linux: Real-ESRGAN ncnn-vulkan. **OFFLINE-ML.**

### 2.10 Color adjustment (Adjustment tab)
- **Basic** ([V] for exposure, contrast, saturation, temperature and auto adjust; [KB] for the rest):
  - Auto adjust (toggle plus strength).
  - Color: Temperature, Tint, Saturation.
  - Lightness: Exposure, Brightness, Contrast, Highlight, Shadow, Whites, Blacks, Brilliance.
  - Effects: Sharpen, Clarity, Particles (grain), Fade, Vignette.
- **HSL [V]:** colour swatches, each with Hue, Saturation and Lightness. Sources say 7 colours; CapCut shows red, orange, yellow, green, cyan, blue, purple and magenta [KB].
- **Curves [V]:** Luma, Red, Green and Blue point curves.
- **Color wheels [V]:** a Primary wheel (Lift/Gamma/Gain/Offset [KB]) and a Log wheel (Shadow/Midtone/Highlight/Offset).
- **LUT [V]:** CapCut PC imports `.cube` LUTs, with an intensity control.
- **AI color correction, and Color match to a reference clip [V].** Save as preset; Apply to all [KB].
- **Adjustment layer [V/KB]:** an adjustment clip on its own track affects everything beneath it for its duration.
- Linux: shader math throughout (3D LUT textures for `.cube`; ffmpeg `lut3d` or the same shaders at export). **OFFLINE-EASY.** Auto adjust and color match can use histogram statistics.

### 2.11 Filters
- **Categories [V, one resource]:** Mono, Retro, Style, Food, Night scene. Other builds add Featured, Life, Scenery, Movies and Texture [KB].
- **Examples [V, pyCapCut]:** BW 2/3, VHS I–III, Soft Grain, Lover Blue, Cinematic Dusk, Blue Hour, Cool CCD, Flash CCD, Gritty Noir, Lo-Fi, Vivid, Sunlight, Dune 1/2, Wong Kar-wai, Throwback Vintage, Moody Fall, Cyberpunk, Kendall, Humble, Hollywood, Fuji film, Hasselblad, 4K/8K quality. **Do NOT copy these names.**
- **Behaviour:** applied to one clip, or as a filter clip on its own track over a time range, with Intensity 0–100.
- Linux: LUT plus optional grain and vignette. We must author our own looks (section 12.3 has 27).

### 2.12 Effects (Video effects / Body effects)
- **Video effect categories [V, one resource]:** Trending, Nature, Spark, Love, Lens, Retro, Distortion. Other builds list Basic, Party, Light, Comic, Bling, Atmosphere and Split screen [KB].
- **Body effect categories:** Axis rotation, Lighting, Love-struck.
- **Scene effect examples [V, pyCapCut]:** Shaky Dolly, Camera Beats, Dolly Back, Close Up, Free Focus, Spinning Focus, Glitch Intro, Pixel Glitch, RGB Shake, VCR, DVD, CCD, 70s, 90s, 1998, Old Footage, Step Printing, Flash, Neon Flash, Lightflow Scan, Night Snow, Floating Hearts, Butterfly, Sunshine, Thunderbolt, HDR, Ghosting, Curvy Blur, Fisheye Shine, Waterfall, Whiplash, Take Selfie, Tracking Shot 2.
- **Effect parameter schema [V]**, most common first: speed, intensity, size, filter, color, background_animation, luminance, blur, range, vertical/horizontal shift, texture, number, distortion, rotate, horizontal/vertical chromatic, noise, sharpen, soft. **LinCut effects should expose the same style of 0–100 sliders.**
- **Body effects [V, pyCapCut `video_character_effect`]** track the person:
  - Clones: Clone I–III, Shadow clone.
  - Outlines and fire: glow outline, neon/electric stroke, fire stroke, flame wings.
  - Costume: angel wings, devil horns/wings/tail, halo.
  - Eyes: laser eyes, fire eyes, heart eyes.
  - Distortion: big head, big mouth.
  - Censoring: face mosaic, eye block.
  - Others: pixel mask, thermal, scan, afterimage/trail, background rotation/drag, glitch outline, Pop-Out, CRASH!, BOOM!
- **Behaviour:** an effect clip on the effect track applies to everything below it, or to "Main track / Selected clip / Global" through an Apply-to dropdown [KB]. You can also drag an effect straight onto one clip.
- Linux: scene effects are GLSL shaders (OFFLINE-EASY). Body effects need a person matte or pose/face landmarks (MediaPipe Selfie Segmentation, Pose or FaceMesh via onnxruntime; OFFLINE-ML) and then shaders.

### 2.13 Transitions
- **Categories [V, CapCut help]:** Trending, Basic, Camera, Overlay, Light Effect, Split, Distortion, Glitch, Blur, Social Media, Slide, MG and Mask. Some builds add Pro and Hit.
- **Names [V, pyCapCut]:**
  - Basic: Mix (dissolve), Black fade, White flash, Pull in, Pull out, Left/Right/Up/Down, Wipe left/right/up/down, Slide, Rotate CW/CCW, Blinds, Shutter.
  - Blur and glitch: Blur, Horizontal/Vertical blur, Glitch, Signal Glitch 2, TV Flickers.
  - Lens and distortion: Fisheye I–III, Kaleidoscope, Swirl, Whirl, Zoom Shake 2, Snap Zoom.
  - Light: Flash, Lumin Flash, Light Leaks, Film Burn, Neon.
  - 3D and paper: Cube Rotate, Cubic Flip, Fold Over, Paper Flip, Flip Page, Whip Tear, Wide Ripple, Rainbow Twist.
  - Other: Thermal Imaging, Split I–IV, Heart I/II, Star, Clouds, Ink, Mosaic, Snapshot, Cutout Flip, Horizontal Triptych, 2-Screen Swipe, Corner Slide, Turn Table, a Kurzgesagt-style liquid.
- **Duration rules [V, pyCapCut and the draft schema]:**
  - Defaults are 0.4–1.0 s, mostly 0.5 s (White Flash 0.4, Cutout Flip 0.8, Fold Over 1.0).
  - Most transitions overlap (`is_overlap`): the two clips overlap by the transition duration, half on each side of the cut.
  - The duration slider is capped by the neighbouring clips' lengths [KB].
  - "Apply to all" puts it on every cut in the track [KB].
  - You drag a transition onto a cut on the main track, and it shows as an icon on the cut.
- Linux: two-texture GLSL transitions (gl-transitions, MIT, adaptable), and ffmpeg `xfade` for simple ones. **OFFLINE-EASY.**

### 2.14 Text
- **Add text [V]:** Text › Add text › Default text, or from presets, text effects or templates. You type in the right panel or directly on the canvas.
- **Basic panel [V/KB]:**
  - Font: a large catalog, plus "Import font" for TTF/OTF [KB].
  - Size; style Bold/Italic/Underline (strikethrough is mentioned) [V]; letter case [unverified].
  - Color and opacity.
  - Character spacing and line spacing [V]; alignment L/C/R/justify; vertical text [KB].
  - **Stroke**: color and width.
  - **Background**: color, opacity, roundness, and width/height padding.
  - **Shadow**: color, opacity, blur, distance and angle.
  - **Glow** [V: Brand colours, Stroke, Glow, Background, Shadow and Curve are listed].
  - **Curve** [V]: a toggle plus Strength. Text can bend into a full circle, and negative values bend the other way [KB].
  - Transform: position, scale and rotation, all keyframeable.
- **Effects** (word-art presets) and **Bubble** (speech-bubble frames) [KB]. **CONTENT.**
- **Text templates [V]:** multi-layer animated titles with editable text. **CONTENT.**
- **Text animations [V, pyCapCut]:**
  - **In (182):** Fade in, Typewriter I/II/III, Typing cursor, Pop in, Spring, Bounce, Slide up/down/left/right, Wipe left/right/up, Feathered wipe, Blur, Zoom in, Spin in, Flip, Wave, Glitch, Karaoke, Word by word, Bumper Car, Golden Dust, Slanted Expand.
  - **Out (100):** Fade out, Wiping Out, Slide, Wipe, Blur, Typewriter, Explode, Dissolve, Spin out, Shrink.
  - **Loop (81):** Wave I–III, Heartbeat, Flicker, Swing, Shake/Tremble I–III, Float, Bounce, Glitch, Rainbow/color switch, Pulse, Scroll, Fisheye float.
  - Popular [V cheat sheet]: Bounce Left, Typewriter, Wave In, Blur Right, Showing Up, Dissolve Down.
  - Rules [V pyCapCut]: at most one In, one Out and one Loop per clip. In and Out default to 0.5 s and have a duration slider. Loop has a speed slider [KB]. They are stored as `sticker_animation` of type in/out/loop.
- **Tracking [V]:** text and stickers can follow a tracked object.
- **Text-to-speech [V]:** select a text clip, then right panel › "Text to speech": choose a voice and click "Generate speech". The result is an audio clip. CapCut claims 1000+ voices, plus cloud voice cloning.
- **AI writer [V]:** CLOUD, or a local LLM.
- **Linux:**
  - Rendering: Canvas2D/OffscreenCanvas into a texture, or SDF fonts.
  - Fonts: fontconfig for system fonts; OFL fonts (Google Fonts/Noto) bundled.
  - Animations: per-glyph timeline functions (OFFLINE-EASY).
  - TTS: Piper or Kokoro (OFFLINE-ML, light).

### 2.15 Stickers
- **Stickers tab [V]:**
  - A collection with categories: Trending, Emoji, Love, Holiday, Social, Arrows, Labels… [KB].
  - GIPHY integration [V].
  - An "AI generated" tab (describe a subject and style) [V].
- **Behaviour:** animated stickers with In/Out/Loop animations, plus tracking [V], transform and blend.
- **Linux:**
  - Rendering APNG/WebP/Lottie/GIF is OFFLINE-EASY.
  - The library itself is CONTENT: OpenMoji (CC-BY-SA), Twemoji (CC-BY), and our own Lottie files.
  - The system **Noto Color Emoji** font (OFL, present on this machine) can be drawn with Canvas2D.
  - AI stickers need SDXL plus background removal (OFFLINE-ML).

### 2.16 Audio
- **Library [V]:** Audio › Music (licensed library with categories and favorites, plus TikTok sounds), Sound effects, Extract audio, and Record voiceover (built-in recorder). "Copyright check" scans before posting. **CONTENT/CLOUD**. Voiceover recording is OFFLINE-EASY.
- **Basic tab:**
  - Volume in dB, up to about +20 dB [KB]. Shortcuts change it by ±0.1 dB [V], and it is keyframeable [V].
  - Fade in / Fade out [V].
  - Normalize loudness [V].
  - Enhance voice (Pro), which removes pops, echo and mouth clicks [V].
  - Reduce noise [V].
  - Vocal isolation: Remove vocals / Isolate vocals [V].
- **Voice changer [V]:**
  - Voice filters: Echo, Deep, Tremble, Synth, Micro, Low, High, Sweet, Flashback, Megaphone, Vinyl, Lo-fi.
  - Voice characters (AI timbre): Chipmunk, Monster, Robot, Elfy, Fussy Male, Santa, Witch, Squirrel, Giant, E.T., Mermaid, Space Robot, Radio Announcer.
  - Speech to song: Lofi, Folk, Hip-hop, Jazz, R&B, Reggae.
  - Parameters [V pyCapCut tone_effect]: pitch, timbre (0–100, default 50) and strength.
  - Scene effects: Bathroom, Auditorium, Phone Call, Intercom, Underwater, Megaphone, Cassette Tape, Tube TV, Old Hollywood, 8-bit, 3D Surround, Sound Widener, Autotune, Chorus, Harmony, Vocoder.
- **Speed:** audio speed plus pitch.
- **Beats [V]:**
  - Right-click the music clip › Auto beat / Add beat markers; labels vary by build.
  - Markers draw on the waveform.
  - Auto beat has slow/fast density [KB], and manual beat markers are possible.
  - AutoCut syncs cuts to the beats.
- **Ducking:** NOT confirmed on desktop [V]; users ramp volume keyframes by hand. **LinCut opportunity:** ffmpeg `sidechaincompress`, or keyframes generated from voice activity.

| CapCut feature | Local approach | Tag |
|---|---|---|
| Volume, fades, normalize | `volume`, `afade`, `loudnorm` (two-pass, −14 LUFS default) | OFFLINE-EASY |
| Reduce noise | `afftdn` / `arnndn` (RNNoise) / DeepFilterNet | EASY/ML |
| Enhance voice | highpass + de-esser + compressor + EQ chain, or DeepFilterNet | EASY/ML |
| Vocal isolation | Demucs htdemucs / UVR MDX via onnx | ML |
| Beat detection | aubio / essentia / librosa onset-tempo, or a JS spectral-flux detector | EASY |
| Voice filters | rubberband pitch, `aecho`, `chorus`, `vibrato`/`tremolo`, `afir` with room impulse responses, bitcrush for 8-bit | EASY |
| Voice characters | RVC models (consent and licensing concerns) | ML |
| Speech to song | — | CLOUD-ONLY in practice |

### 2.17 Captions
- **Auto captions [V]:** Captions › Auto captions.
  - Spoken language: 16+ languages.
  - Bilingual captions: pick a target language to get paired rows.
  - "Identify filler words" toggle (highlights um/uh).
  - "Delete current captions" option, then Generate.
- **Other entry points [V]:** Manual captions, Upload caption file (SRT), Auto lyrics.
- **Editing [V]:**
  - Caption clips sit on their own track. Double-click, or right-click › Edit captions.
  - Ctrl+B splits at the playhead, and line breaks are allowed.
  - A caption list/transcript panel offers batch edit and find/replace.
  - Ctrl-click multi-select for styling, plus "Apply to all".
  - Caption templates, keyword highlight, and word-by-word/karaoke highlight.
  - Export as SRT/TXT with an encoding choice.
- **Transcript-based editing [V]:** deleting words cuts the video, and filler and pause removal live here. "Remove silences" has no separate name; it sits under filler words/transcript.
- **Linux:**
  - whisper.cpp with CUDA/Vulkan (large-v3-turbo runs about 10–30× real time on a 3060) or faster-whisper, using word timestamps plus Silero VAD for pauses.
  - Bilingual: NLLB-200 or Argos Translate.
  - Lyrics: Demucs separates the vocals, then Whisper transcribes them.
  - SRT/ASS import/export. Burn in with the `ass` filter, or (better, for parity) through our own text engine.

### 2.18 AI features

| Feature | CapCut behaviour | Linux |
|---|---|---|
| Background removal (Auto/Custom) [V] | See 2.8 | OFFLINE-ML |
| Auto reframe [V, Pro] | Video › Auto reframe: choose aspect ratio(s), Image stabilization (Normal/Flexible/Stable), camera moving speed (Normal/Fast/Slow), then Apply | YOLOv8 or face detection + Kalman/One-Euro smoothing → crop keyframes |
| Motion / camera tracking [V] | Video › Motion tracking (Face/Body/Hand, direction, scale and distance, Start); stickers/text › Tracking › Select object | OpenCV CSRT/KCF, or MediaPipe/YOLO + ByteTrack → position/scale keyframes |
| Retouch [V] | Face (smooth skin, whiten teeth, even tone), Reshape (slim face, eye size), Makeup, Body (slim, long legs), presets, one-face selection | FaceMesh + bilateral/frequency-separation shader + mesh warps |
| Upscaler / enhance [V] | — | Real-ESRGAN / RealBasicVSR |
| AutoCut [V] | Builds a draft from chosen clips synced to music beats | beats + shot scoring |
| Long video to shorts [V] | AI proposes several short candidates; preview and export each | Whisper transcript + local LLM (Qwen2.5-7B Q4 fits a 3060) + reframe + captions |
| EditPilot [V] | Natural-language edit requests | local LLM tool-calling over our project schema |
| Script to video [V] | Style (Realistic Film, Cartoon 3D, Movie), ratio, script, voice, duration → Scenes/Voiceover/Elements/Music | partly offline (LLM + TTS + local stock); generation is CLOUD |
| AI video (text/image-to-video) [V] | Seedance 1.0, Runway… | CLOUD-ONLY realistically (Wan2.1-1.3B and LTX-Video fit 12 GB but are slow and low quality) |
| AI image/design, AI stickers, AI expand [V] | — | SDXL / FLUX-schnell (quantized), heavy |
| AI remove (inpaint) [V] | — | LaMa / ProPainter |
| Translator/dubbing/lip sync, avatars, eye contact (mobile only), Mimic Motion [V] | — | CLOUD or experimental (Wav2Lip/LatentSync locally) |
| Copyright check [V] | — | CLOUD-ONLY; skip |

### 2.19 Video/image clip animations [V, pyCapCut]
- **Tabs:** In (251), Out (219), Combo (108), each with a duration slider. Combo spans the whole clip.
- **Examples:** Fade in/out, Zoom in/out, Slide L/R/U/D, Rotate, Shake, Swing, Blur, Glitch, Flip card, TV On/Off, Cross Open/Close, Drop down, Folding Fan, Tesseract.
- **Combo examples:** Rotate, Swing, Squeeze/Jelly, Yo-yo, Pirate ship, Roller coaster, Cube, Train, Split.
- Linux: parametric transform/opacity/blur curves. **OFFLINE-EASY.**

### 2.20 Export [V unless marked]
- **Name and location.**
- **Video:**
  - Resolution: 480p, 720p, 1080p, 2K (2560×1440), 4K (3840×2160); 4K is limited by the source.
  - Bit rate: Lower / Recommended / Higher / Custom (kbps). A recommendation is computed per resolution and fps.
  - Codec: H.264 or HEVC. AV1 in 2026 builds is claimed by an unreliable source; ProRes is unverified.
  - Format: MP4 or MOV.
  - Frame rate: 24 / 25 / 30 / 50 / 60.
  - Color space: SDR Rec.709, or HDR Rec.2020 HLG/PQ 10-bit when the source is HDR.
- **Audio** export, separately or alone: MP3 / AAC / WAV / FLAC.
- **GIF** export: a checkbox that adds a GIF alongside the video, with its own resolution [KB].
- **Captions** export: SRT/TXT with an encoding choice.
- **Other options:** copyright check; Sync to Space; direct share to TikTok/YouTube (title, visibility, comment/duet/stitch toggles); export a clip or range; cover selection.
- **Pricing:** free desktop exports carry no watermark, but Pro assets put a paywall at export.

| Output | Linux approach |
|---|---|
| H.264/HEVC fast | `h264_nvenc` / `hevc_nvenc`. The RTX 3060 (Ampere) has **no AV1 encode** and only decodes AV1. libx264/libx265 for quality mode |
| AV1 | `libsvtav1` if present |
| ProRes | `prores_ks` |
| GIF | `palettegen` / `paletteuse` |
| Audio-only | `libmp3lame` / `aac` / `pcm` / `flac` |
| HDR | x265 10-bit with HDR metadata |

### 2.21 Project and other features
- An autosaved drafts list on the home screen, with project cards and templates [KB].
- Cloud sync across devices [V] (CLOUD).
- A "Cover" sets the thumbnail [V].
- Undo history.
- Settings: draft location, cache cleanup, proxy, performance (hardware decode/encode), language and shortcut customization [V].

### 2.22 Suggested priorities (from the inventory pass)
- **P0 (all OFFLINE-EASY):** timeline editing; speed (normal and curve); canvas; overlays; keyframes with easing; masks; blend modes; chroma key; adjust/HSL/curves/wheels/LUT; a text engine with stroke, shadow, background, curve and in/out/loop animations; transitions (shader library); audio basics with loudnorm, fades and beats; SRT; export.
- **P1 (OFFLINE-ML):** Whisper auto captions with filler and pause removal; matting background removal; vidstab; RNNoise/DeepFilterNet; Demucs; Piper TTS; auto reframe; tracking; RIFE; Real-ESRGAN.
- **P2:** retouch, body effects, long-to-shorts via a local LLM, SDXL images.
- **Skip or plug in later:** cloud generative video, avatars, dubbing, copyright check, cloud spaces.

(SPEC.md sets the final tiers; they differ in places.)

---

## 3. CapCut Desktop UI/UX reference

CapCut has no complete official UI spec. These facts were checked against several third-party tutorials, cheat sheets and video-transcript digests, plus the few official help and resource pages.

### 3.1 Window layout
There are four panes plus a top bar [V]. Every tutorial places Media at top-left, the Player in the centre, Details (the inspector) on the right and the Timeline at the bottom.

```
+----------------------------------------------------------------------------------+
| [Logo][Menu v]     Project name "1115" (click to rename)  [kbd][layout][Share][EXPORT] [_][□][x] |  ~36–40px
+----------------------+-------------------------------------+---------------------+
| Category tab strip   |  "Player"                     [≡]   |  Inspector tabs     |
| (icon over label)    |                                     |  Video|Audio|Speed| |
+------+---------------+        canvas (letterboxed,         |  Animation|Adjust..|
| sub- | asset grid    |        dark #000 surround)          |---------------------|
| nav  | (thumbnails)  |                                     |  property groups    |
| list |               |-------------------------------------|  sliders + ◇ + ↺    |
|      |               | 00:00:03:12 / 00:00:45:00 ▶ [Ratio][⛶] |                  |
+------+---------------+-------------------------------------+---------------------+
| TOOLBAR: [▸ v][↶][↷] | [split][⟦del][del⟧][🗑] [⚑][freeze][reverse][mirror][rotate][crop] ... [🎙][magnet][snap][link][axis] [-]==o==[+][fit] |
+--------+-------------------------------------------------------------------------+
| headers| ruler 00:00 | 00:05 | 00:10 ...         ▼ playhead                     |
| T2     | [text clip, orange]                                                     |
| V2     | [overlay video filmstrip]                                               |
| COVER  | [MAIN TRACK filmstrip clips ...........................]                |
| A1     | [audio clip teal with waveform]                                         |
+--------+-------------------------------------------------------------------------+
```

- **Splitters [K]:** you can drag all internal borders. By default the upper area takes about 55–60% of the height and the timeline 40–45%. Widths: left panel 25–30%, player 40–45%, inspector 25–30%.
- **Layout switcher [V]:** a top-bar icon switches workspaces (vertical/video-focused, or reset to default). **[LinCut]** Ship 3 presets (Default, Player-large, Timeline-large) and persist splitter sizes.
- **Top bar [V/K]:**
  - Left: logo and a Menu dropdown (File: New project, Import, Export, Settings, Quit; Edit; Help; Version).
  - Centre: the editable project name. Drafts get auto names from the date in MMDD form (e.g. "1115"), with "(1)" added for duplicates [K].
  - Right: Shortcuts (keyboard icon), Layout, Pro badge, Share, and a filled accent **Export** button with an up-arrow [V; Export is top-right everywhere].
  - The window uses a custom frameless title bar. **[LinCut]** Use `titleBarStyle: hidden` with our own min/max/close buttons on the right, as GNOME/Wayland users expect.

### 3.2 Visual style
CapCut is dark-only on desktop. It is dense, with low-contrast grey layers, a single cyan/teal accent, white primary text, 4–8 px corner radii and 1 px separators instead of heavy borders.

**[K] Approximate CapCut palette.** This is for reference only. **LinCut defines its own palette in SPEC.md.**

| Token | Approx. value | Use |
|---|---|---|
| bg-app | #141414–#181818 | window, timeline |
| bg-panel | #1F1F1F–#202022 | panels |
| bg-elevated | #2A2A2D | inputs, dropdowns, hover |
| bg-input | #2C2C2E | fields, slider track |
| border | #2E2E30–#333 | 1 px pane lines |
| text-primary | #FFFFFF / #EDEDED | |
| text-secondary | #9B9B9F | section labels, total timecode, ruler |
| text-disabled | #5C5C60 | |
| accent | cyan-teal #00C8D2–#22D3EE ("CapCut cyan") | Export, active tab underline, toggled icons, slider fill, selected keyframe, "Added" |
| pro | gold #F5C451 | |
| danger | #F04848 | |

- **Typography [K]:** system sans. Most labels are 12 px; ruler and badges 11 px; panel titles 13–14 px. Timecodes use tabular numerals. **[LinCut]** Ship Inter with `font-variant-numeric: tabular-nums`.
- **Density [K]:**
  - Toolbar icons are 16–18 px inside 28 px hit targets.
  - Inspector rows are about 32 px tall. Each has a label of about 80 px, a slider, and a value box of about 56 px.
  - Section headers are bold 12–13 px, with a checkbox or toggle on the left and ◇ keyframe and ↺ reset buttons on the right.
- **Icons:** thin 1.5 px line icons, grey #9B9B9F when idle and accent or white when active. **[LinCut]** Lucide (already a dependency) or Tabler, both MIT.

### 3.3 Home / project screen
- **[V]:**
  - A big "Create project" button and recent project tiles.
  - A Projects library with a Cloud/Local toggle.
  - A right-click or hover "⋮" menu: Open, Rename, Duplicate, Delete.
  - Deleted projects go to a Trash for up to 30 days.
- **[K] Layout:**
  - **Left sidebar (~200 px):** account, Home, Templates and Spaces, with Settings and Feedback at the bottom.
  - **Hero strip:** a "+ Create project" card (~200×110, plus icon in an accent circle) next to feature shortcut cards.
  - **Project list:** a "Projects (N)" header with search, a grid/list toggle, "Manage" multi-select and sort.
  - **Tiles:** 16:9 cover with 6–8 px radius; name in bold 13 px; a secondary line with size, duration and last edited. Hover shows "⋮" top-right; manage mode shows a checkbox top-left.
  - **List view:** name, duration, size, modified and actions.
- **Project settings ("Modify") [V]:**
  - Name.
  - Media handling: copy media into the draft folder, or keep originals in place.
  - Aspect ratio, resolution and frame rate, each of which can be "Original/Adapted" (follows the first clip).
  - **[LinCut]** Default to Adapted, and lock the canvas when the first clip lands on an empty main track.

### 3.4 Asset panel (top-left)
- **Category tabs [V]**, in order: Media, Audio, Text, Stickers, Effects, Transitions, Captions, Filters, Adjustment. Newer builds add Templates, AI media/avatars and Plugins. Each tab is an icon over a label, about 56 px wide; the active tab is white or accent with an underline.
- **Sub-nav [K]** (90–110 px left column):
  - Media: Local (Import), Library, Spaces.
  - Audio: Music, Sound effects, Extract audio, Brand music.
  - Text: Add text ("Default text"), Text templates, Auto captions, Effects/Word-art.
  - Effects: Video effects, Body effects.
  - Transitions: Trending, Basic, Overlay, Camera, Blur, Distortion, Glitch, Light, Mask, Slide…
  - Filters: Featured, Life, Movies, Retro, B&W…
  - Adjustment: "+ Adjustment", LUT import.
- **Media grid [V/K]:**
  - An empty project shows a large dashed **Import** box ("Supports videos, audio and photos"). Drag files in, or press Ctrl+I.
  - Cards are about 96–110 px wide at 16:9, with a duration badge at bottom-right ("00:12") and the name truncated below.
  - On hover, a round accent "+" at bottom-right adds the clip at the playhead.
  - Moving the mouse horizontally over a video card skims its frames.
  - Assets already on the timeline get an "Added" badge.
  - A toolbar offers grid/list, sort, filter (All/Video/Photo/Audio) and search.
  - Clicking an asset previews it in the Player in source mode, with in/out handles so you can drag just a sub-range to the timeline [V].
- **Library cards** (stickers, effects, transitions, filters): square, with an animated hover preview, a download arrow, a favourite star, "+" and a Pro badge.

### 3.5 Player (centre)
- **Header [K]:** a "Player" label, and a "≡/⋯" menu with Preview quality, Safe area/guides, Reference lines, Snap guides and Background.
- **Canvas:**
  - Black outside the project frame.
  - The selected element gets a white bounding box with corner scale handles and a rotate handle (a circular arrow below the box).
  - Centre and edge snap guides appear while dragging.
  - Double-clicking text edits it inline [V].
- **Bottom bar [V/K]:**
  - Left: the timecode `00:00:03:12 / 00:00:45:00` (HH:MM:SS:FF), with the current time in white or accent and the total in grey.
  - Centre: ▶/⏸.
  - Right: the **Ratio** dropdown, zoom (Fit, 25–200%), preview quality, and **full screen** (Ctrl+Shift+F; Esc exits).
- **Ratio options [V/K]:** Original, Custom, 16:9, 4:3, 2.35:1, 2:1, 1.85:1, 9:16, 3:4, 5.8-inch, 1:1. **[LinCut]** Draw a rectangle glyph and a platform hint (YouTube, Shorts/Reels, Instagram) next to each.
- **Preview quality [V]:** Full quality vs. "Performance priority". **[LinCut]** Offer Full, 1/2 and 1/4, plus a proxy toggle.
- **Safe areas [K]:** **[LinCut]** 90% action-safe and 80% title-safe guides, plus generic 9:16 social-UI overlay shapes that we draw ourselves.

### 3.6 Right inspector (context-sensitive)
With nothing selected, the inspector shows **Project details [V]**: name, location, ratio, resolution, fps, media handling, proxy, the Free layer toggle and a "Modify" button.

**Row anatomy [V]:**
- A diamond ◇ at the right of each property: outlined when there is no keyframe at the playhead, filled accent when there is one.
- ◀ ▶ arrows to jump to the previous/next keyframe, shown once keyframes exist.
- A reset ↺ per section.

**Video or image clip**
- **Video**, with sub-tabs Basic | Remove BG | Mask | Retouch (plus Enhance/AI in newer builds):
  - **Basic › Transform:** Scale (% with a "Uniform scale" checkbox), Position X/Y, Rotate °, flip H/V, rotate 90°, and align-to-canvas buttons.
  - **Basic › Blend:** mode, plus Opacity 0–100%.
  - **Basic, other:** Stabilize (Recommended / Least cropping / Most stable), Enhance quality, Reduce image noise, Relight, and Background/Canvas (None / Blur ×4 / Color / Pattern, plus Apply to all).
  - **Remove BG:** Auto removal, Custom removal (brush), **Chroma key** (eyedropper, Strength, Shadow [V official]) and Stroke.
  - **Mask:** None, Linear, Mirror, Circle, Rectangle, Heart, Star. Controls: Position, Rotate, Size, Feather, Round corners and Invert.
- **Audio:** Volume (dB, default 0.0), Fade in/out (s), Normalize loudness, Enhance voice, Reduce noise.
- **Speed**, with Normal | Curve:
  - Normal: 0.1x–100x with a numeric field, a Duration field, "Change pitch" and Smooth slow-mo.
  - Curve presets: None, Custom, Montage, Hero, Bullet, Jump Cut, Flash In, Flash Out. Custom opens a velocity graph (Y axis about 0.1x–10x).
- **Animation**, with In | Out | Combo: a preset thumbnail grid and a Duration slider (about 0.5 s).
- **Adjustment**, with Basic | HSL | Curves | Color wheels:
  - Basic: Auto adjust and LUT import, then Color (Temperature, Tint, Saturation), Lightness (Brightness/Exposure, Contrast, Highlights, Shadows, Whites, Blacks) and Effects (Sharpen, Clarity, Grain, Fade, Vignette), plus Apply to all.
  - HSL: 8 swatches × H/S/L.
  - Curves: RGB/R/G/B tabs.
  - Wheels: Lift/Shadows, Midtones, Highlights, Offset.
- **AI / Tracking:** motion tracking, AI stylize, Auto reframe.

**Audio clip:** Basic (volume, fades, normalize, enhance, reduce noise, beat detection) | Voice changer (filter and character grids) | Speed (with Change pitch).

**Text clip:** Text | Animation | Tracking | Text-to-speech.
- Text has sub-tabs Basic | Bubble | Effects.
  - Basic content: a multiline box with an AI-writer button; Font (with favourites), Size, B/I/U, Case, Color, Character spacing, Line spacing, Alignment (L/C/R and vertical).
  - Basic also has **Stroke** (✓, color, thickness), **Background** (✓, color, opacity, corner radius, height/width padding, offsets) and **Shadow** (✓, color, opacity, blur, distance, angle).
  - It ends with Transform and "**Save as preset**".
- Animation: In | Out | Loop with a Duration slider; Loop has a speed slider.
- Captions behave like text, with an "Apply to all" style checkbox.

**Other clip types**
- **Sticker:** Basic (transform, opacity, blend) | Animation | Tracking.
- **Effect clip:** effect-specific sliders, plus "Apply to" (main track / overlay / all).
- **Filter clip:** Strength 0–100.
- **Adjustment layer:** the same controls as the Adjustment tab, applied to everything below it for the clip's duration.

### 3.7 Timeline

**Track model [V/K]**
- **Main track (V1):** the always-present base sequence. Its header has a **Cover** thumbnail button that opens the cover editor (pick a frame or a local image, then add text and stickers).
- **Overlay tracks** sit above the main track and hold PiP, b-roll, text, stickers, effects, filters and adjustments. Higher tracks render on top.
  - In older builds text, stickers, effects and filters were forced above all video tracks; "Free layer" removes that restriction [V].
- **Audio tracks** sit below the main track.
- Dropping a clip above the top track, below the bottom track or between tracks creates a new track. Empty tracks are removed automatically [K].
  - **[LinCut]** Show an accent insertion line or a ghost track while dragging.

**Track headers (~100–120 px) [V]**
- Each header has Lock, Hide (eye; on audio tracks this is Mute, a speaker icon) and Mute (on video tracks with audio).
- Locked tracks are dimmed and show a diagonal-stripe overlay. Hidden tracks show their clips at reduced opacity.
- The main track header is taller and holds the **Cover** tile.
- **[LinCut]** A type glyph (film, T, ♪, ✦) on each header, and S/M/L height presets in the context menu.

**Clip appearance [K]**

| Clip type | Body | Content |
|---|---|---|
| Video (main/overlay) | dark grey, with a **filmstrip** of thumbnails tiled at track height (density depends on zoom) | name + duration ("name.mp4 00:12", white 11 px over a dark gradient) |
| Image | same filmstrip (a repeated still) | |
| Audio | **teal** (body ~#1B6B6B, waveform ~#3FB8AE) | centred waveform; a draggable horizontal **volume line** [V] |
| Text / Captions | **orange-brown** (~#A0612B–#C27A2F) | text preview |
| Sticker | warm amber/peach | thumbnail |
| Effect | **purple** (~#6E4BB5) | ✦ name |
| Filter | violet/indigo (~#5B5BBF) | name |
| Adjustment | purple-grey/lavender | "Adjustment" |
| Video with linked audio | a waveform in a lower sub-strip | |

- **Shape and size:** 4 px radius and a 1–2 px vertical gap between clips. The main track is about 48–60 px tall; text, sticker, effect and audio tracks are about 28–36 px.
- **Selection:** a selected clip gets a **2 px white outline** plus white trim handles (6–8 px bars with a grip line) at both ends. Hover shows a lighter outline.
- **Keyframes:** small diamonds along the clip's bottom edge, white/grey, or accent when selected. Clicking one jumps the playhead to it. Alt+K opens the graph panel.
- **Badges:**
  - Speed: "2.0x", or a curve icon.
  - Reversed: a reverse icon.
  - Muted: a crossed-out speaker.
  - Effects: an fx icon row.
- **Disabled clips** (toggled with V) are dimmed or hatched.
- **Transitions:**
  - They sit on the cut between two adjacent clips on the same track, drawn as a rounded-square icon (bow-tie glyph) straddling the cut, with a shaded overlap region.
  - Dropping one on an isolated clip edge gives an error [V].
  - Default duration about 0.5 s. **[LinCut]** Hovering a cut shows a "+" chip that inserts the default transition.
- **Markers:** small coloured flags on the ruler. **Beat points:** yellow dots under audio clips.

**Ruler, playhead and preview axis [K/V]**
- Ruler labels read "00:00", "00:05"… and switch to frames ("15f") at high zoom. Labels and ticks are in secondary grey at 10–11 px. Click or drag on the ruler to scrub.
- The playhead is a white 1 px line with a pentagon handle in the ruler. It auto-scrolls the view (page-scrolls at the edge).
- **Preview axis (S) [V]:** a hover-following skim line that previews the frame under the mouse without moving the playhead.

**Toolbar above the timeline**
- **Left [V]:**
  - Cursor mode: Select (A), Split (B), Select leftward ([), Select rightward (]).
  - Undo, Redo.
  - Split, Delete left, Delete right, Delete.
  - Marker, Crop (a modal with Free, 16:9, 9:16, 1:1, 4:3… and a rotate slider), Freeze, Reverse, Mirror, Rotate. These grey out when they do not apply.
  - AI quick tools.
- **Right [V/K]:** Record voiceover, Main track magnet, Auto snapping, Linkage and Preview axis; then zoom −, slider, + and fit. Toggles are drawn accent/blue when ON; the HTG tooltip reads "Turn off main track magnet".
- **[LinCut]** Every tooltip gives the name plus the shortcut ("Split  Ctrl+B").

**Behaviour**
- **Main track magnet (P) [V]:**
  - ON: the main track is always gapless. Deleting a clip closes the gap. Dragging inside the track reorders by insertion, and the other clips slide aside live. Trimming ripples everything after.
  - OFF: free placement; gaps are allowed and render black.
  - Overlay and audio tracks are never magnetic.
- **Ripple delete:**
  - Q deletes from the playhead back to the previous cut (or the clip start).
  - W deletes from the playhead to the next cut (or the clip end) and closes the gap.
  - On non-magnetic tracks Q/W trim without moving anything else.
- **Auto snapping (N) [V]:** edges snap to other clip edges, the playhead, markers and 0, and an accent or yellow snap line flashes. Holding Alt suspends snapping [K].
- **Linkage (`) [V]:** when ON, clips on other tracks that start during a main-track clip move with it.
- **Split:**
  - Blade mode (B) shows a hover line, and a click splits the clip under the cursor.
  - Ctrl+B splits the selected clip(s) at the playhead, or the topmost clip under the playhead if nothing is selected.
  - Ctrl+Shift+B splits all tracks.
- **Multi-select:**
  - Ctrl+click toggles, Shift+click selects a range, and a marquee drag on empty area selects inside the box.
  - Ctrl+A selects all; [ and ] select everything left or right of the playhead.
  - Selected clips move together.
  - Group with Ctrl+G (shared outline), ungroup with Ctrl+Shift+G. Compound clip with Alt+G, undo it with Alt+Shift+G.
- **Trim:** drag a handle, and a tooltip shows the duration. A trim cannot extend past the source length; images and text have no limit. With the magnet on, the main track ripples.
- **Drag and drop:**
  - Sources are the asset panel and the OS file manager.
  - On the main track (magnet ON), a drop inserts at the nearest cut. A drop above or below all tracks creates a new track.
  - The drop preview is a semi-transparent ghost with an accent outline.
  - Alt+drag duplicates.
  - An effect or filter dropped onto a clip applies to that clip only; dropped on its own track it applies to everything below.
- **Context menu:** Copy, Cut, Paste, Delete, Split, Group/Ungroup, Compound, Extract audio, Separate audio, Replace, Speed, Reverse, Freeze, Split scenes, Sync video and audio, Link/Unlink, Show in media, Enable/Disable.
- **Zoom and scroll:** Ctrl+wheel zooms around the cursor. The wheel scrolls vertically, Alt+wheel (or Shift+wheel) horizontally. Ctrl+= and Ctrl+− zoom; Shift+Z fits.
- **Volume line:** drag the line on an audio clip to set its volume; a tooltip shows dB.
- **Range:** I and O set in/out, Shift+X selects the range for export, and Shift+Enter plays from the in point.

**Default durations**

| Item | Default | Confidence |
|---|---|---|
| Text clip | 3 s | V |
| Freeze frame | 3 s | V |
| Image | Settings › Edit › Image duration, commonly 5 s on desktop (3 s on mobile) | K; **[LinCut]** 5 s, configurable |
| Sticker / effect / filter / adjustment | ~3 s | K |
| Transition | ~0.5 s (slider ~0.1–5 s, capped by clip length) | K |
| In/Out animation | ~0.5 s | K |

### 3.8 Export dialog
A modal of about 720×560 opens from the top-right Export button.
- **Left:** the cover thumbnail and an "Edit cover" button.
- **Right column, top to bottom:**
  1. Name.
  2. Export to (path and a folder picker; remembers the last one).
  3. **☑ Video:**
     - Resolution: 480p/720p/1080p/2K/4K. The value follows orientation, so 1080p means 1920×1080 or 1080×1920.
     - Bit rate: Lower / **Recommended** / Higher / Customize (Kbps, with VBR/CBR).
     - Codec: **H.264** / HEVC / AV1 (newest builds).
     - Format: **mp4** / mov.
     - Frame rate: 24/25/30/50/60.
     - Color space: Rec.709 SDR, or Rec.2020 HLG/PQ.
     - Smart HDR toggle, off by default.
  4. **☐ Audio** as a separate file: MP3 / WAV / AAC / FLAC.
  5. **☐ GIF:** 240p/320p/480p.
  6. **☐ Captions:** SRT/TXT, with an encoding.
  7. Sync to Space (omit).
  8. Copyright check (omit).
- **Footer:** "Duration: 0m45s | Size: about 52 MB" on the left; Export and Cancel on the right.
- **Progress:** the modal shows the cover, a percentage and Cancel, and the editor is blocked. When done it shows "Exported", Open folder and share buttons.
- **[LinCut] mapping:**
  - Codecs: libx264, libx265, h264_nvenc, hevc_nvenc, h264_vaapi, plus av1_nvenc on Ada-generation cards only.
  - Bit rate: Recommended = CRF 20 / NVENC CQ 23; Higher = CRF 17; Lower = CRF 24; Custom = `-b:v` with VBR/CBR.
  - A hardware-encoding toggle with auto-detection, a ProRes/DNxHR "Master" preset, and a render queue.

### 3.9 Settings dialog [V partial]
- **Draft:** draft and cache location, cache size, clear cache.
- **Edit:** image duration; [LinCut] default transition, text and freeze durations; default fps; Free layer.
- **Performance:**
  - Hardware encode/decode toggles. CapCut's troubleshooting says to disable them when preview fails.
  - Proxy on/off (720p/540p).
  - Preview resolution.
- **Shortcuts:** a rebindable list with search, conflict warnings and reset.
- **[LinCut]:** a VAAPI/NVENC choice, Wayland fractional-scaling UI zoom, an XDG paths display, and an X11 fallback toggle.

### 3.10 Implementation notes from the UI pass
- **Timeline drawing:** draw clip bodies, filmstrips, waveforms and the ruler on canvas; keep DOM for the headers. That holds 60 fps with 500+ clips.
- **Filmstrips:** a sprite sheet per clip at a fixed tile height, using ffmpeg `fps=1/N,scale=-2:56` at zoom tiers 1 s / 5 s / 20 s.
- **Waveforms:** precomputed peaks.
- **Store:**
  - `tracks[] {id, kind, locked, hidden, muted, height}`.
  - `clips[] {id, trackId, start, duration, srcIn, srcOut, speed, reversed, keyframes, transitionOut?}`.
  - `ui {magnet, snapping, linkage, previewAxis, zoom, tool}`.
  - Every command is a pure reducer pushed onto an undo stack as immer patches.
- **Magnetic main track:** derive `start` positions as cumulative durations whenever magnet=true, so a gap is impossible by construction. Overlay tracks store absolute starts.
- **Snapping:** collect candidates (all clip edges, the playhead, markers, 0) and snap within 8 px, drawing a guide line.
- **Safe defaults:**
  - Canvas: Adapted.
  - Frame rate: 30 fps if the source is VFR.
  - Durations: text 3 s, image 5 s, freeze 3 s, transition 0.5 s, animation 0.5 s.

---

## 4. Keyboard shortcuts (consensus)

This is the consensus of the LitCommerce cheat sheet, tutorialtactic, fastshortcuts, Primal Video, Filmora, capcutguide and readray, for Windows/Linux (on Mac, Ctrl becomes Cmd and Alt becomes Option). In CapCut the shortcut panel opens from the keyboard icon in the top bar; you can rebind keys and reset them [V].

| Group | Shortcuts |
|---|---|
| Basic/file | Ctrl+N new project · Ctrl+I import · Ctrl+E export [K] · Ctrl+Z undo · Ctrl+Shift+Z redo · Ctrl+C/X/V · Delete/Backspace · Ctrl+A select all · Ctrl+Q quit |
| Cutting | Ctrl+B split · Ctrl+Shift+B split all · A select mode · B split mode · Q delete left · W delete right |
| Selection | [ select leftward · ] select rightward · Shift+X select range (I/O) · Alt+X deselect |
| Timeline toggles | P main-track magnet · N auto snapping · ` (backtick/~) linkage · S preview axis |
| Zoom/scroll | Ctrl+= / Ctrl+− · Ctrl+wheel · wheel scrolls vertically · Alt+wheel scrolls horizontally · Shift+Z zoom to fit |
| Clip ops | V activate/deactivate · Ctrl+Shift+S extract/restore audio · Ctrl+G group · Ctrl+Shift+G ungroup · Alt+G compound · Alt+Shift+G undo compound |
| Markers | M add · Alt+M add with a new colour · Shift+M next · Alt+Shift+M previous |
| Navigation | ←/→ frame · Shift+←/→ ~5 frames ("many frames") · Home/End · ↑/↓ previous/next cut · I / O in/out · J/K/L shuttle (repeat J/L to go faster) · Space play · Shift+Enter play from in point |
| Player | Ctrl+Shift+F full-screen preview (Mac Cmd+Ctrl+F) · Esc exits |
| Panels | Ctrl+R speed · Shift+B curve speed · Alt+K keyframe panel · Shift+= add keyframe in the panel |
| Audio | Ctrl+. volume +0.1 dB · Ctrl+, volume −0.1 dB |

- **No default key in CapCut** for Freeze, Reverse, Mirror, Rotate and Crop. **[LinCut]** suggests Shift+F, Shift+R, Shift+H, Ctrl+Shift+R and C.
- Ctrl+D duplicate, Alt+←/→ nudge one frame, and Ctrl+↑/↓ move to the track above/below are common NLE expectations, not CapCut defaults.
- skillademia's alternative table (Q = insert, W = overwrite, M = mute, Ctrl+Shift+E export) conflicts with the majority. **Ignore it.**

---

## 5. Open-source NLEs and architecture lessons

### 5.1 OpenCut (OpenCut-app/OpenCut, a "CapCut alternative")
- **Status:** a ground-up rewrite. The new stack is a Rust core with moon/proto tooling; web, api and desktop apps; an Editor API, plugins, an MCP server and a headless mode.
- **Classic version (`opencut-classic`, archived):**
  - Next.js + Bun, with a Rust core compiled to WASM (`opencut-wasm`) via wasm-pack.
  - A wgpu GPU compositor in `rust/crates/{compositor,effects,gpu,masks,time}`, and a GPUI native desktop app in progress.
- **Issue #881, "[PIVOT] Dip Web based Version and focus on Desktop", lists the web-first pain points:**
  - File System Access handles get lost.
  - WebCodecs only covers browser codecs (no ProRes, DNxHR, XAVC or RAW).
  - The ffmpeg.wasm fallback is "an order of magnitude slower" and "creates two separate engines for playback and export".
  - WASM has a 4 GB memory cap.
  - COOP/COEP breaks authentication.
  - GC pauses cause dropped frames.
- **Timeline model (classic `apps/web/src/timeline/types.ts`):**
  - `TScene { tracks: SceneTracks; bookmarks }`, where `SceneTracks = { overlay: OverlayTrack[]; main: VideoTrack; audio: AudioTrack[] }`. That is an explicit CapCut-style magnetic main track.
  - Track types: `video | text | audio | graphic | effect`. Each track holds its `elements[]` inline (nested, not normalized), plus `muted` and `hidden`.
  - `BaseTimelineElement { id, name, duration, startTime, trimStart, trimEnd, sourceDuration?, animations?, params }`.
  - Video elements add `mediaId, retime {rate, maintainPitch}, effects[], masks[]`.
  - An EffectElement on an effect track works as an adjustment layer.
- **Time:** integer `MediaTime` ticks, with **TICKS_PER_SECOND = 120 000**.
  - `FrameRate {numerator, denominator}`, with helpers `to_frame_round`, `floor_to_frame` and `is_frame_aligned`.
  - 120 000 divides 24, 25, 30, 48, 50, 60 and 120 exactly, plus the NTSC rates (5005 ticks per frame at 23.976, 4004 at 29.97).
  - It does **not** divide audio sample rates: 2.5 ticks per sample at 48 kHz.
- **Keyframes (`animation/types.ts`):**
  - `ElementAnimations` maps a propertyPath to a channel. Paths: `transform.positionX/Y`, `scaleX/Y`, `rotate`, `opacity`, `volume`, `color`, `params.*` and `effects.<id>.params.*`.
  - `ScalarAnimationKey { id, time (relative to element start), value, leftHandle/rightHandle {dt, dv}, segmentToNext: step|linear|bezier, tangentMode: auto|aligned|broken|flat }`.
  - Channel extrapolation is `hold | linear`, and there are discrete channels for booleans and strings.
  - A property registry provides `getValue/setValue/supportsElement`.
  - Render nodes call `resolveNumberAtTime/resolveColorAtTime`. **The same resolver serves preview and export.**
- **Effects:**
  - `EffectDefinition { type, name, keywords, params, renderer: { passes: [{shader, uniforms()}], buildPasses?() } }` allows multi-pass effects (blur H/V, bloom).
  - TypeScript picks the shader ids and uniforms; Rust/wgpu owns the pipelines.
  - Blur note: use `u_step` ≤ 4 plus more iterations, because steps > 6 band.
- **Preview decode (`services/video-cache/service.ts`):**
  - Uses mediabunny: `Input(BlobSource)`, then `CanvasSink(track, {poolSize: 3, fit: 'contain'})`.
  - It keeps the current and next frames and prefetches one ahead.
  - When the playhead moves forward less than 2 s it iterates; otherwise it restarts at `sink.canvases(time)`.
  - A seek-generation counter drops stale requests. A frame is valid when `timestamp ≤ t < timestamp + duration`.
- **Playback clock:** the playhead advances from `performance.now()` in rAF, while `audio-manager.ts` schedules `AudioBufferSourceNode`s on the AudioContext clock with 2 s lookahead and a 500 ms scheduler. **Two clocks drift. Avoid this.**
- **Export (`scene-exporter.ts`):** frame by frame. `renderer.render(rootNode, tick)` draws to a canvas, then mediabunny `CanvasSource` (avc/vp9) and `AudioBufferSource` (AAC with Opus fallback) feed `Output(Mp4OutputFormat, BufferTarget)`.
- **Known bugs:**
  - "Array buffer allocation failed" at 100% of a 40-minute export (#914), because BufferTarget holds the whole file in RAM.
  - Export stuck at 5%.
  - Clip audio missing from exports (#912).
  - `mp4a.40.2 … not supported` (#718).
  - "Video codec not supported for decoding" on Clipchamp MP4s (#637).
  - Playback stutter (#580).

### 5.2 Omniclip (omni-media/omniclip)
- **Stack:**
  - TypeScript, Lit and @benev/slate (state → actions → controllers → views, with historical and non-historical state for undo).
  - PIXI.js 7 as the compositor, plus gsap and gl-transitions.
  - mp4box 0.5, @ffmpeg/ffmpeg 0.12 (wasm), ffprobe-wasm, mediainfo.js, opfs-tools, and coi-serviceworker for SharedArrayBuffer/COOP-COEP.
- **Model:**
  - A flat `effects: AnyEffect[]`, where `Effect { id, start_at_position, duration, start, end, track: number }` uses float **milliseconds**.
  - `VideoEffect` adds `rect {width, height, scaleX, scaleY, position_on_canvas, rotation, pivot}`, `file_hash` and `raw_duration`.
  - Filters, animations and transitions are separate arrays. Tracks are `{id, locked, visible, muted}`.
- **Preview:** HTMLVideoElement → `PIXI.Texture.from(video)`.
- **Export:**
  1. mp4box demuxes, and a `VideoDecoder` worker decodes.
  2. Frames are re-timed to the project timebase by duplicating or skipping (`processFrame`).
  3. A PIXI canvas composes in a rAF loop.
  4. Each frame becomes `new VideoFrame(canvas)` and is encoded by a `VideoEncoder` worker (`avc1.640034`, annexb), with chunks held in memory.
  5. ffmpeg.wasm (loaded from unpkg) extracts per-clip audio to mp3 (`-ss/-t`) and muxes `composed.h264` with the audio.
- **Lessons:**
  - Preview and export use different decoders.
  - Float-millisecond time accumulates error (`timestamp += 1000/timebase`).
  - The whole file sits in memory.
  - Export is rAF-driven and throttled in background tabs.
  - Keyframes and audio volume were only "planned".

### 5.3 Diffusion Studio Core
- A TypeScript "game engine for video" built on mediabunny + WebCodecs, drawing with Canvas2D ("architecture inspired by Pixi.js").
- **API:** `Composition`, `Layer({mode: 'SEQUENTIAL'})`, `VideoClip(source, {range: [2, 8], transition: {type: 'dissolve', duration: 1}})`, `TextClip`, masks, `animations: [{key: 'rotation', frames: [{time, value}]}]`, `effects: [{type: 'blur', value}]`.
- It needs COOP: same-origin and COEP: credentialless (for SharedArrayBuffer).
- **License:** it is free only with a "Made with Diffusion Studio" watermark, and removing the watermark needs a paid key. **It cannot be a dependency.** The API shape (sequential layers, range-based clips) is still a good reference.

### 5.4 Remotion
- **Server rendering:**
  - Headless Chrome renders each frame and ffmpeg stitches them.
  - `<OffthreadVideo>` exists because `<Html5Video>` is not frame-exact. It "extracts the exact frame … outside the browser using FFmpeg" (BMP by default, PNG for transparency) and shows it in an `<img>`.
  - HDR tone mapping since v4.0.117.
- **Preview:** a `<video>` element that **re-seeks only when drift exceeds `acceptableTimeShiftInSeconds` (default 0.45 s)**. That shows how loose video-element sync really is.
- **New `@remotion/media` `<Video>`:** mediabunny + WebCodecs, falling back to OffthreadVideo for unsupported codecs. Matroska audio extraction is costly (millisecond timestamp precision; decoding must start from 0).
- **`@remotion/web-renderer`:** client-side; walks the DOM and repaints a subset of CSS onto a canvas, then encodes with mediabunny. It is single-threaded, has many CSS limitations, and is throttled in background tabs.
- **Editor Starter (paid template):**
  - Assets (Image/Video/Gif/Audio/Caption) back Items (Image/Text/Video/Gif/Solid/Audio/Captions).
  - Items sit in tracks, the top track renders in front, items in a track cannot overlap, and one asset can back many items.
- **Remotion's WebCodecs bug list (Chrome):**
  - On 144+ Hz monitors VideoDecoder is throttled 5–10×.
  - VideoEncoder slows when the page re-renders.
  - The software AVC decoder dropped initial B-frames (fixed in 156.0.8064).
  - Non-IDR AVC keyframes are rejected.
  - HDR HEVC frames drew transparent (fixed in 148).
  - AudioDecoder ignored negative timestamps (fixed in 156.0.8070).

### 5.5 editly (mifi/editly)
- Node, with declarative JSON5 specs.
- **Per-clip ffmpeg decoder:**
  `-ss cutFrom -i path -t … -vf "setpts=speed*PTS,fps=<projectFps>,scale=…" -map v:0 -vcodec rawvideo -pix_fmt rgba -f image2pipe -`.
  A `rawVideoToFrames` Transform slices stdout into fixed `w*h*4` frames.
- **Compositing:** fabric.js/node-canvas, plus headless `gl` for gl-transitions.
- **Encoder:** one ffmpeg with `-f rawvideo -pix_fmt rgba -s WxH -r fps -i -`. Each frame goes through `stdin.write(buf, cb)` with backpressure, and the output uses `format=yuv420p`.
- **Audio:** `atrim → adelay → apad`, then `amix=inputs=N:duration=first:dropout_transition=0:weights=…`, with optional loudnorm. A separate ffmpeg pass writes a temp audio file, which is muxed in as the second input.
- This is essentially the export half of option A (section 8), proven in production. The weak spots are CPU RGBA swscale and fabric compositing.

### 5.6 MLT (the Shotcut/Kdenlive engine)
- **Services:**
  - A producer has 0 inputs and 1 output.
  - Filters and transitions process frames.
  - The consumer is the sink that pulls frames.
- **Structures:**
  - A playlist is a sequential track (`<entry producer in out>`, `<blank length>`). A multitrack holds the tracks.
  - The tractor pulls all tracks evenly and outputs one frame. The field is where filters and transitions are "planted".
  - Transitions have an explicit `a_track/b_track` and an in/out (`luma` for wipes and dissolves, `mix` for audio).
  - Positions are integer frame numbers. In/out points live on playlist entries, not producers.
- **Lazy pull:**
  - `get_frame` is followed by `get_image` or `get_audio`. Filters push onto the frame's image/audio stack, so unused work is skipped.
  - A real-time consumer may drop image or audio evaluation.
  - `mlt_pool` provides pooled power-of-two buffers.
- **Kdenlive and Shotcut lessons:**
  - **Proxies are mandatory** for 4K and phone footage. The final render always uses the originals: Kdenlive renders from a temporary copy of the timeline that points at them.
  - **Timeline preview render** caches rendered segments to disk and invalidates edited ranges (shown in red).
  - **GPU effects via Movit** were troublesome and got disabled. Kdenlive effects are CPU-only, which hurts playback.
  - Shotcut warns about **VFR** and offers **"Convert to Edit-friendly"**, a frame-accurate, fast-seeking, CFR or intra-only intermediate, because "seeking to a frame [is required] to support editing". Phone footage is often VFR.

### 5.7 Olive
- The 0.2 rewrite added node-based compositing, end-to-end OpenColorIO, half/full float pipelines and a size-limited background disk render cache. OTIO support was only planned.
- The last real commit was around September 2023. 0.2 never officially shipped, and there are forks (Oak, Amber).
- **Lesson:** a general node graph plus a color-managed float pipeline is a scope trap for a small team. **Ship a layer-stack model first.**

### 5.8 OpenTimelineIO (interchange reference)
- Structure: Timeline → Stack (bottom→top) → Track → Clip/Gap/Transition.
- A Clip has a `MediaReference {target_url, available_range}` and a `source_range`.
- A `Transition` sits between adjacent items with `in_offset/out_offset` and **does not change the track length**. Two transitions cannot be adjacent.
- Times are `RationalTime {value, rate}`. Adding OTIO export later gives interchange with Resolve and Premiere.

### 5.9 CapCut's own draft format (reverse-engineered; for parity, not code reuse)
- `draft_content.json` has flat `tracks[]` of `segments[]` and flat `materials{videos, audios, texts, stickers, video_effects, effects (filters), transitions, common_mask, canvases, speeds, material_animations…}` referenced by id.
- **Time is in microseconds.** Each segment has a `target_timerange` (timeline) and a `source_timerange` (null for text, effect and filter).
- **`clip`:** `{scale {x, y}, rotation (deg), transform {x, y}` normalized to [-1, 1] with a centre origin and Y up, `flip, alpha}`, plus `uniform_scale`, `volume`, `speed`, `reverse`, `render_index` and `visible`.
- **Tracks:** `flag` 0 is primary and 3 is overlay. Track order is z-order.
- **Transitions:**
  - Bound to the **outgoing** segment, with duration in µs ≤ the shorter neighbour.
  - Centred on the cut (half from each side), with `is_overlap: true` by default, so the length does not change.
  - A transition on the last segment is dropped.
- **Filters and effects:** separate track types (`filter`, `effect`) with `apply_target_type` 0 (one segment, `bind_segment_id`) or 2 (everything below). Intensity is `value` in [0, 1].
- **Masks:** `{resource_type: linear|mirror|circle|rectangle|star|heart|text, width, height, centerX, centerY, rotation, feather, expansion, roundCorner, invert}`.
- **Keyframes:** `common_keyframes[{property_type: KFTypeScaleX|ScaleY|PositionX|PositionY|Rotation|Alpha, keyframe_list[{time_offset (µs, relative to segment start), values [v] or [x, y], curveType Line|EaseIn|EaseOut|FreeCurveInOut, left_control/right_control {x: µs, y: Δvalue}}]}]`.
- **Animations:** `material_animations` holds in/out/loop presets with start and duration; in + out must not exceed the segment.
- A "canvas" background (color/blur/image) sits behind the main track.

---

## 6. Platform facts: Electron 45 / Chromium 156 on this Linux machine

### 6.1 Versions (npm, 2026-11)
- Packages:
  - electron 45.3.2. The repo pins `^45.3.2`; one test saw 45.3.3.
  - electron-vite 6.0.0 (released 2026-10-14; peer vite ^6/^7/^8; uses rolldown).
  - vite-plugin-electron 1.2.0 (needs vite ≥ 8).
  - vite 8.3.8 and @vitejs/plugin-react 6.3.0.
  - electron-builder 26.18.0.
  - ffmpeg-static 5.3.0.
  - mediabunny 1.66.0 (MPL-2.0).
- Electron 45 ships Chromium 156, Node 24.22 and V8 15.6.
- **Breaking changes in Electron 45 that matter here:**
  - Sandboxed preloads lose the `Buffer`, `setImmediate`, `events`, `timers` and `url` shims, and `require` is limited to `electron`, `electron/renderer` and `electron/common`.
  - ASAR file descriptors only work through `fs`. They fail with EBADF in `child_process` stdio and native addons, so keep ffmpeg outside the asar.
  - `File.path` has been gone since Electron 32. Use `webUtils.getPathForFile(file)` in the preload.
- **Environment gotcha [M]:** this shell sets `ELECTRON_RUN_AS_NODE`, so `electron --version` prints the Node version. Always launch with `env -u ELECTRON_RUN_AS_NODE electron .`. The repo's `npm start`, `scripts/dev.mjs` and `tests/e2e/smoke.mjs` already strip it.

### 6.2 Serving local media: `net.fetch(file://)` breaks MP4 seeking [M]
- **The naive proxy fails.** `protocol.handle('media', req => net.fetch(pathToFileURL(p), { headers: req.headers }))` was tried with Range forwarded and `bypassCustomProtocolHandlers: true`.
  - It returned **200 with no Content-Range and no Content-Length** for every Range request.
  - MP4/MOV `seekable=[[0,0]]`, and `currentTime=3.5` snapped back to 0.
  - WebM only seeked because the test file was small and fully buffered.
- **A hand-written 206 handler fixed every container.** See section 7.1 for the code.
- **Privileges:**
  - `stream: true` is mandatory for `<video>`/`<audio>` (electron/electron#40447).
  - `secure: true` gives a secure context. WebCodecs is **undefined** on non-secure pages [M: a `data:` page threw `ReferenceError: VideoDecoder is not defined`].
  - `standard: true` gives URL parsing.
  - `supportFetchAPI: true` allows `fetch()`.
  - `corsEnabled: true` avoids WebGL taint.
  - `bypassCSP: true`.
  - `registerSchemesAsPrivileged` must run before `app.ready`, once, with every scheme in that one call.
- **Handler behaviour:**
  - Chromium sends open-ended ranges (`bytes=0-`, then `bytes=<moov-tail>-`, then `bytes=<offset>-`) and cancels the stream when it seeks. Cancelling the web stream destroys the fs stream, so open-ended 206 responses are fine.
  - Content-Length, Content-Range and the body length must agree, or playback stalls.
- **Security:** put opaque IDs in URLs (an allowlist), never raw paths. Check `req.initiatorOrigin` if needed.

### 6.3 Codec support in Electron 45 on Linux (no VA-API driver installed) [M]

| Probe | Result |
|---|---|
| `canPlayType('video/mp4; codecs="avc1.640028"')` H.264 High | probably |
| H.264 High10 `avc1.6E0028` | probably (a 10-bit 4:2:0 file played) |
| H.264 4:2:2 `avc1.7A0028` | maybe (a 4:2:2 10-bit file loaded at 1920×1080) |
| AAC `mp4a.40.2`, MP3, FLAC, Opus, VP9, AV1 `av01.0.08M.08` | probably |
| `video/x-matroska; codecs=avc1` | probably (H.264 in MKV played) |
| WAV | maybe |
| **HEVC** `hvc1.1.6.L120.90` / Main10 | **""**; `mediaCapabilities.decodingInfo` returns supported:false; WebCodecs software and hardware are both false |
| ProRes `apcn`, `video/quicktime` | "" |
| H.264 in `.mov` (Content-Type video/quicktime) | **plays** (through the mp4 demuxer) |
| MPEG-4 Part 2 in `.avi` | error 4 (MEDIA_ERR_SRC_NOT_SUPPORTED) |
| Interlaced H.264 | plays, not deinterlaced |
| PCM audio in MOV (`ipcm`) | "" |

- **Silent-failure trap:** HEVC `.mp4` and ProRes `.mov` raise **no error**. `loadedmetadata`/`loadeddata` fire, the duration is right and audio plays, but `videoWidth`/`videoHeight` are **0×0**. Treat `videoWidth === 0` on a file that has video (per ffprobe) as "needs proxy".
- **WebCodecs, in a secure context:**
  - `VideoDecoder.isConfigSupported` is true with `prefer-software` for H.264, VP9 and AV1, and false for every codec with `prefer-hardware`.
  - `VideoEncoder` with software H.264 works through OpenH264.
- **GPU status:** `app.getGPUFeatureStatus()` reports `video_decode: enabled` and `video_encode: disabled_software`, but lists no VDA profiles. "Enabled" does **not** mean hardware decode works.
- **Chromium architecture facts:**
  - Hardware decode on Linux is **VA-API only**, and the Chromium docs say NVIDIA VA-API drivers "are known to not support Chromium".
  - `VaapiOnNvidiaGPUs` is a disabled-by-default flag.
  - nvidia-vaapi-driver 0.0.18 (Aug 2026) makes Chrome decode work on the direct backend with `LIBVA_DRIVER_NAME=nvidia`, the flag and Wayland ozone. It does not work on Optimus laptops.
  - **Assume software decode in the renderer.**
  - Chromium has **no software HEVC decoder**, so iPhone/Android HEVC will not decode in `<video>` or WebCodecs here. There is no ProRes or DNxHR either, and 10-bit/HDR is unreliable.
  - WebCodecs **encoding** on desktop Linux has no AAC AudioEncoder (MDN: "not supported … in any browser on desktop Linux"), no HEVC encode (Windows/macOS/Android only) and no NVENC. **WebCodecs export is a non-starter here.**

Detection helper (renderer):
```ts
export async function canPreviewNatively(probe: ProbeResult): Promise<boolean> {
  const v = probe.video; if (!v) return true;                      // audio-only: always decode via ffmpeg anyway
  const map: Record<string, string> = { h264: 'avc1.640028', vp9: 'vp09.00.40.08', av1: 'av01.0.08M.08', hevc: 'hvc1.1.6.L120.90' };
  const c = map[v.codec]; if (!c) return false;                    // prores, dnxhd, mpeg4, mjpeg, etc.
  if (v.pixFmt.includes('444') || v.bitDepth > 10) return false;   // be conservative with exotic pixel formats
  const r = await navigator.mediaCapabilities.decodingInfo({ type: 'file',
    video: { contentType: `video/mp4; codecs="${c}"`, width: v.width, height: v.height, bitrate: v.bitRate || 1e7, framerate: v.fps } });
  return r.supported && (v.width * v.height <= 1920 * 1080 || r.smooth);
}
// After assigning src: if (el.videoWidth === 0 && probe.video) markNeedsProxy()
```

### 6.4 Scrubbing and GOP size [M]
These are the `currentTime=t` → `seeked` times over 8 random seeks:

| File | Seek time |
|---|---|
| 1080p30 H.264, GOP 300 (camera-like) | 66–426 ms |
| 540p, GOP 300 | 18–123 ms |
| **540p, `-g 10 -bf 0 -tune fastdecode`** | **3–6 ms** |
| 540p all-intra `-g 1` | 4–5 ms, but 3.3× larger (27.8 MB vs 8.6 MB per minute) |

**Use short-GOP proxies (`-g 10`–`15`, no B-frames), not all-intra.**

### 6.5 Throughput benchmarks [M]
These were measured with synthetic testsrc2 1080p30 H.264 piped into Node 22, reassembling frames into a preallocated Buffer.

| Path | Throughput |
|---|---|
| Software decode `-pix_fmt rgba` | 221 fps (1.8 GB/s) |
| Software decode `yuv420p` | **480 fps** |
| NVDEC (`-hwaccel cuda`) rgba | 163 fps (download + swscale) |
| NVDEC yuv420p | 424 fps |
| Encode from Node stdin, h264_nvenc rgba | 193 fps |
| Encode from Node stdin, h264_nvenc yuv420p | 266 fps |
| Encode from Node stdin, libx264 veryfast yuv420p | 280 fps (easy content, optimistic) |
| 4K HEVC Main10 decode, software | ~99 fps at 533% CPU |
| 4K HEVC Main10 decode, NVDEC | ~90 fps at 276% CPU |
| 150 × 1280×720 RGBA through `pipe:0` → h264_nvenc + lavfi audio | 0.75 s (~200 fps); `write()` returned false 145 times (backpressure is real) |
| Sync `readPixels` of a cleared 1080p canvas | 467 fps (cheap while the GPU is idle, but it stalls the pipeline) |
| `ipcRenderer.invoke('frame', Uint8Array)` 1080p RGBA (8.3 MB) | **36.7 fps** |
| `ipcRenderer.invoke` 1080p YUV420 (3.1 MB) | **96 fps** |
| Proxy of 20 s 1080p → 540p | NVENC 1.6 s, libx264 1.2 s |

- **Conclusion:** Unix pipes and Node streams are not the bottleneck at 1080p. Use YUV rather than RGBA: 2.67× fewer bytes and no CPU swscale.
- **Electron IPC cost (PR #52923, in 42.10, 43.5 and 44+, Linux x64):**
  - 1 MB main→renderer takes 1.6 ms, and a 4 MB invoke round trip takes 9.2 ms.
  - Extrapolated, that is ~13 ms per 1080p RGBA frame and ~50 ms per 4K frame, so <30 fps at 4K through main-process IPC.
- **SharedArrayBuffer cannot span processes.** MessagePort transfer is zero-copy only within one process (renderer main thread ↔ its workers). Cross-process MessagePortMain/utilityProcess messages are serialized and copied over mojo.
- A quick MessagePort/`MessageChannelMain` transfer test **hung** [M]. Verify ports carefully, or avoid them for bulk data.

### 6.6 Electron APIs relevant to the design
- **`nodeIntegrationInWorker: true`** gives Web Workers all Node built-ins, including `child_process`. It requires `sandbox: false`. Electron modules are unavailable in workers, and native modules should not be loaded there.
- **`utilityProcess.fork`** gives a Node child with MessagePortMain. Its stdin can only be `'ignore'`.
- **contextBridge** supports cloneable types, Blob and **VideoFrame**.
- **`protocol.handle`** has had Range/206 problems with `<video>` (#40447). Some apps run a localhost HTTP server with Content-Range instead. mediabunny can avoid the problem with a custom `Source`, or use `UrlSource` against our 206 handler.

### 6.7 Wayland, GPU and decode flags (NVIDIA) [M]
- **Wayland by default:** Electron 45 starts native Wayland (`app.commandLine.getSwitchValue('ozone-platform')` = "wayland"). Electron 38.0 switched the default and 38.2+ works out of the box. The `ELECTRON_OZONE_PLATFORM_HINT` env var was removed in 38.
- **`--ozone-platform-hint=auto` is obsolete.** The repo's `electron/main.ts` appends it; that is harmless but useless, so remove it. Offer `--ozone-platform=x11` only as a user-facing fallback.
- **WebGL is hardware-accelerated:** the renderer reports `ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL ES 3.2)`. WebGL, WebGPU and gpu_compositing are enabled, so **hardware WebGL2 works on Wayland + NVIDIA.**
- **Vulkan:** the log line `'--ozone-platform=wayland' is not compatible with Vulkan` is harmless (vulkan is disabled_off). Do not enable Vulkan on Wayland.
- **VA-API on NVIDIA:** `--enable-features=AcceleratedVideoDecodeLinuxGL,VaapiOnNvidiaGPUs --ignore-gpu-blocklist` gave `vaInitialize failed: unknown libva error`, because nvidia-vaapi-driver is not installed. Getting it working needs that driver ≥ 0.0.18 (`ppa:ubuntuhandbook1/nvidia-vaapi`) and `LIBVA_DRIVER_NAME=nvidia`.
- **Design assumption: `<video>`/WebCodecs decode is software.** Software H.264 decode of 540p–1080p is trivial on 12 cores. Do the heavy decode and encode in ffmpeg (CUDA/NVENC).
- **WebGPU:** Chrome rolled out WebGPU on Linux from Chrome 144 (Intel Gen12+ first), and 147–148 extended it to "modern NVIDIA drivers (2024-05) on Wayland". Electron does not get Chrome's field trials, so add `enable-unsafe-webgpu` / `enable-features=Vulkan` only as a fallback, and feature-detect `await navigator.gpu?.requestAdapter()`.

```ts
// main.ts, before app.whenReady()
if (process.platform === 'linux') {
  const want = settings.get('displayBackend');                 // 'auto' | 'x11' | 'wayland'
  if (want === 'x11') app.commandLine.appendSwitch('ozone-platform', 'x11');
  app.commandLine.appendSwitch('enable-features', [
    'AcceleratedVideoDecodeLinuxGL', 'AcceleratedVideoDecodeLinuxZeroCopyGL', 'VaapiIgnoreDriverChecks',
    ...(hasNvidiaVaapi ? ['VaapiOnNvidiaGPUs'] : []),
  ].join(','));                                               // only one enable-features switch counts; merge into it
  // Optional, opt-in only: app.commandLine.appendSwitch('ignore-gpu-blocklist');
}
app.whenReady().then(async () => { console.log(app.getGPUFeatureStatus(), await app.getGPUInfo('basic')); });
```

**Other Wayland notes:**
- Frameless windows get client-side decorations only on Electron ≥ 41; 45 is fine, but rounded corners are not possible.
- `win.setPosition` and `screen.getCursorScreenPoint` are unsupported.
- `globalShortcut` and `desktopCapturer` depend on portals, so do not build features on them.
- Expose a `chrome://gpu`-like diagnostics page (`app.getGPUFeatureStatus()` plus WebCodecs and `mediaCapabilities` probes).

### 6.8 Local ffmpeg 6.1.1-3ubuntu5 capabilities [M]
- **Configure flags:** `--enable-gpl` with `--enable-libvidstab --enable-librubberband --enable-libflite --enable-pocketsphinx --enable-opencl --enable-libplacebo --enable-ladspa --enable-lv2 --enable-frei0r`.
- **Hwaccels:** cuda, vaapi, vulkan, vdpau, opencl, qsv.
- **Encoders:**
  - h264_nvenc and hevc_nvenc.
  - av1_nvenc is listed but **is Ada-only, so it fails on the Ampere RTX 3060**.
  - h264_vaapi, hevc_vaapi, av1_vaapi, vp9_vaapi and mjpeg_vaapi.
  - libx264, libx264rgb, libx265, libsvtav1, prores_ks, libopus, aac.
- **Filters:**
  - Scaling, tonemap and GPU: zscale, tonemap, libplacebo, scale_cuda, overlay_cuda, chromakey_cuda.
  - Compositing and text: xfade (+opencl), lut3d, ass, drawtext, sendcmd/zmq.
  - Audio: rubberband, atempo, loudnorm, ebur128, dynaudnorm, speechnorm, dialoguenhance, silencedetect, silenceremove, afftdn, arnndn, anlmdn, afwtdn, chorus, aecho, afftfilt, afreqshift, vibrato, tremolo, agate, acompressor.
  - Video processing: vidstabdetect/vidstabtransform, deshake (+opencl), minterpolate, framerate, tmix, scdet, cropdetect.
  - Other: asr (pocketsphinx), flite, dnn_processing/dnn_detect, sr.
- **Not present:** the `whisper` filter (FFmpeg 8.0+ only).
- **NVENC session cap:** consumer GeForce cards limit concurrent NVENC sessions, so run at most 2–3 NVENC jobs in parallel (1 is safest for proxies while the user is exporting).
- **Fonts:** Inter (several weights), DejaVu, Noto, Roboto, Ubuntu and **Noto Color Emoji** are installed.

---

## 7. ffmpeg recipes

### 7.1 `media://` protocol with a hand-written Range handler (verified to fix MP4/MOV seeking)
```ts
// electron/main/media-protocol.ts
import { app, protocol } from 'electron';
import fs from 'node:fs';
import { Readable } from 'node:stream';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app',   privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
  { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true } },
]);

const MIME: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska',
  webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg' };
const allowed = new Map<string, string>();               // mediaId -> absolute path (only files the user imported)
export const registerMedia = (id: string, absPath: string) => allowed.set(id, absPath);

app.whenReady().then(() => {
  protocol.handle('media', async (req) => {
    const id = decodeURIComponent(new URL(req.url).pathname.slice(1)); // media://f/<id>
    const p = allowed.get(id);
    if (!p) return new Response('forbidden', { status: 403 });
    const { size } = await fs.promises.stat(p);
    const type = MIME[p.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';
    const range = req.headers.get('range');
    const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    if (!range) {
      return new Response(Readable.toWeb(fs.createReadStream(p)) as ReadableStream,
        { status: 200, headers: { ...base, 'Content-Length': String(size) } });
    }
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    let start: number, end: number;
    if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }       // suffix: bytes=-N
    else { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(p, { start, end })) as ReadableStream, {
      status: 206,
      headers: { ...base, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}` },
    });
  });
});
```
- A renderer on another origin (the dev server at `http://localhost:5199`, or `app://`) that `fetch()`es `media://` also needs `Access-Control-Allow-Origin: *` plus `Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges`. That applies to mediabunny's `UrlSource`.
- The UI loads from `app://` in production and `http://localhost` in dev; both are secure contexts. `file://` breaks absolute paths and is not a standard scheme.

### 7.2 ffprobe parsing
Command: `ffprobe -v error -print_format json -show_format -show_streams -show_chapters <file>`

**Observed** on a phone-style rotated clip:
- `r_frame_rate: "30000/1001"`, `avg_frame_rate: "30000/1001"`, `time_base: "1/30000"`, `nb_frames: "599"`.
- Rotation is in `side_data_list: [{ side_data_type: "Display Matrix", rotation: 90 }]`. The legacy `tags.rotate` is gone in ffmpeg 6.x.
- `field_order: "progressive"`.
- `color_*` fields are absent when the file is untagged.
- Chromium reports the rotated size (1080×1920 for that clip). Check whether `texImage2D` uploads rotated frames before you add your own rotation.
- On a synthetic VFR file, `r_frame_rate` was "60/1" while `avg_frame_rate` was "720/17" (42.35).

```ts
type Rational = { num: number; den: number };
const rat = (s?: string): Rational | null => { if (!s) return null; const [n, d] = s.split('/').map(Number); return d ? { num: n, den: d } : null; };
export function parseProbe(j: any) {
  const v = j.streams.find((s: any) => s.codec_type === 'video' && !s.disposition?.attached_pic);   // skip cover art
  const a = j.streams.filter((s: any) => s.codec_type === 'audio');
  const rFr = rat(v?.r_frame_rate), avg = rat(v?.avg_frame_rate);
  const fpsR = rFr ? rFr.num / rFr.den : 0, fpsAvg = avg && avg.num ? avg.num / avg.den : 0;
  const disp = v?.side_data_list?.find((d: any) => d.side_data_type === 'Display Matrix');
  let rotation = Number(disp?.rotation ?? v?.tags?.rotate ?? 0);          // ffprobe: + = counter-clockwise
  rotation = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;        // normalise to 0/90/180/270
  const swap = rotation === 90 || rotation === 270;
  const duration = Number(j.format.duration ?? v?.duration ?? 0);         // prefer the container duration
  return {
    duration, container: j.format.format_name, bitRate: Number(j.format.bit_rate || 0),
    video: v && {
      codec: v.codec_name, profile: v.profile, pixFmt: v.pix_fmt, bitDepth: Number(v.bits_per_raw_sample || (v.pix_fmt?.includes('10') ? 10 : 8)),
      codedW: v.width, codedH: v.height, width: swap ? v.height : v.width, height: swap ? v.width : v.height, rotation,
      sar: v.sample_aspect_ratio, fps: fpsAvg || fpsR, fpsRational: avg?.num ? avg : rFr,
      isVFR: !!(fpsR && fpsAvg && Math.abs(fpsR - fpsAvg) / fpsR > 0.01),   // heuristic, confirm with vfrdet
      interlaced: v.field_order && !['progressive', 'unknown'].includes(v.field_order),
      color: { space: v.color_space, transfer: v.color_transfer, primaries: v.color_primaries, range: v.color_range },
      hdr: ['smpte2084', 'arib-std-b67'].includes(v.color_transfer), nbFrames: Number(v.nb_frames || 0), startTime: Number(v.start_time || 0),
    },
    audio: a.map((s: any) => ({ index: s.index, codec: s.codec_name, sampleRate: Number(s.sample_rate), channels: s.channels, layout: s.channel_layout })),
  };
}
```

**Rules:**
- **Frame grid:** use `avg_frame_rate`. `r_frame_rate` is the "lowest common timebase" and can be 60, or even ~90000, for VFR phone clips.
- **VFR is common on phones.** Confirm it with `ffmpeg -t 10 -i f -vf vfrdet -an -f null -`, which printed `VFR:0.236 (99/320)` for VFR and `VFR:0.000000 (0/598)` for CFR.
- **Images:** the PNG fixture reports `r_frame_rate=25/1` and `duration=N/A`. Treat images by codec (png, mjpeg/jpeg, webp, bmp, tiff, gif) or by `format_name` containing `image2`/`_pipe`, not by duration.
- **Start time:** container `start_time` can be non-zero (MPEG-TS, some MOVs). Subtract it.
- **Keyframe list:** `ffprobe -v error -select_streams v:0 -skip_frame nokey -show_entries frame=pts_time -of csv=p=0 f`. Packet flags `K__` also work: `-show_entries packet=pts_time,flags -read_intervals "%+#5"`.
- **Untagged colour:** assume BT.709 if height ≥ 720, else BT.601.

### 7.3 Proxies (edit-friendly copies)
Tested: NVENC took 1.6 s and libx264 1.2 s for 20 s of 1080p.

```bash
# NVENC (check `ffmpeg -hide_banner -encoders | grep h264_nvenc` and a 1-frame trial encode first)
ffmpeg -hide_banner -y -hwaccel cuda -i in.mov -map 0:v:0 -map 0:a:0? \
  -vf "scale=-2:540:flags=bilinear,format=yuv420p" \
  -c:v h264_nvenc -preset p4 -tune ll -rc vbr -cq 28 -g 12 -bf 0 -forced-idr 1 \
  -c:a aac -b:a 128k -ac 2 -ar 48000 -movflags +faststart -progress pipe:1 -nostats proxy.mp4
# Fallback
ffmpeg ... -c:v libx264 -preset veryfast -tune fastdecode -crf 26 -g 12 -bf 0 -pix_fmt yuv420p ...
```

The NLE research pass gave an alternative (720p, CFR conform, explicit tags):

`-hwaccel cuda -i src -vf "fps=<cfr>,scale=-2:720[:flags=lanczos],format=yuv420p" -c:v h264_nvenc -preset p4 -g 15 -bf 0 -tune ll`, plus `-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv`. HDR goes through zscale/tonemap or libplacebo, and audio is re-encoded to AAC or Opus at 48 kHz.

**Notes:**
- **CPU vs. all-GPU scaling:** with `-hwaccel cuda` but no `-hwaccel_output_format cuda`, frames come back to system memory, so the CPU `scale` filter works. The all-GPU path is `-hwaccel cuda -hwaccel_output_format cuda -vf scale_cuda=-2:540`; fall back if it fails.
- **Encoder fallback chain:** h264_nvenc → h264_vaapi (`-vaapi_device /dev/dri/renderD128 -vf format=nv12,hwupload,scale_vaapi=w=-2:h=540`) → libx264.
- **Concurrency:** 1 NVENC job plus up to 2 libx264 jobs (`-threads 4` each on 12 cores), all under `nice`.
- **Time mapping:** proxy time must map to source time 1:1. Never use `-r`; keep timestamps (`-fps_mode passthrough`) so frame N is the same frame in both files. VFR sources are the exception: conform to CFR (`-fps_mode cfr -r <avg>`) and record the conform rate.
- **Rotation:** ffmpeg auto-rotates on decode, so proxies come out upright. ffmpeg 6 drops the display matrix after autorotate; otherwise `-metadata:s:v:0 rotate=0` clears it, so the player does not rotate twice.
- **When to proxy:** any source that cannot play natively, is over 1080p, or has a GOP over 60. Keep the original for export.

**HDR tone map (needs zimg, which the Ubuntu ffmpeg has):**
`zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable,zscale=t=bt709:m=bt709:r=tv,format=yuv420p`

### 7.4 Filmstrip thumbnails (sprite sheets)
Tested on a 20 s 1080p file:
```bash
# exact-interval, letterboxed 160x90 cells, 10 per row: 0.45 s
ffmpeg -v error -y -i in.mp4 -vf "fps=1/2,scale=160:90:force_original_aspect_ratio=decrease,pad=160:90:(ow-iw)/2:(oh-ih)/2,tile=10x1" -frames:v 1 -q:v 4 sprite_000.jpg
# fast keyframe-only first pass (decodes only I-frames): 0.11 s
ffmpeg -v error -y -skip_frame nokey -i in.mp4 -vf "fps=1/2,scale=160:-2,tile=10x1" -fps_mode passthrough -q:v 4 sprite_key.jpg
```
- **Pass 1 (instant):** `-skip_frame nokey`, roughly one frame per GOP.
- **Pass 2 (background, exact):** `fps=1/N`, with N chosen by zoom (e.g. 1 thumb/s at the default zoom). Use `tile=10x10` per JPEG and omit `-frames:v`, so ffmpeg writes `sprite_%03d.jpg`.
- Add `-hwaccel cuda` for long 4K files. For very long clips, run one process per segment with `-ss` before `-i` and `-t`.
- Cache by `sha1(path + size + mtime)` under `~/.cache/lincut/`.
- Draw cells with CSS `background-position`, or `drawImage` from an `ImageBitmap`.
- The NLE pass suggests `fps=1/2,scale=160:-2,tile` in a utilityProcess. The UI pass suggests a fixed tile height of 56 at zoom tiers of 1 s, 5 s and 20 s.
- For live hover scrubbing, use WebCodecs on the proxy (software H.264/VP9/AV1 only here).

### 7.5 Waveform peaks and playback PCM
Tested: 20 s produced 320 KB of s16le mono at 8 kHz in 0.06 s.
```bash
ffmpeg -v error -i in.mp4 -map 0:a:0 -ac 1 -ar 8000 -f s16le -acodec pcm_s16le pipe:1
```
```ts
// main: stream stdout and reduce to min/max per bucket (e.g. 100 peaks/s → 80 samples per bucket at 8 kHz)
export function peaks(file: string, perSec = 100): Promise<Int8Array> {
  return new Promise((res, rej) => {
    const spb = 8000 / perSec; const out: number[] = []; let mn = 0, mx = 0, n = 0; let carry: Buffer | null = null;
    const ff = spawn(FFMPEG, ['-v', 'error', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1']);
    ff.stdout.on('data', (b: Buffer) => {
      if (carry) { b = Buffer.concat([carry, b]); carry = null; }
      if (b.length & 1) { carry = b.subarray(b.length - 1); b = b.subarray(0, b.length - 1); }
      for (let i = 0; i < b.length; i += 2) { const s = b.readInt16LE(i); if (s < mn) mn = s; if (s > mx) mx = s;
        if (++n === spb) { out.push(mn >> 8, mx >> 8); mn = mx = n = 0; } }
    });
    ff.on('close', c => c === 0 ? res(Int8Array.from(out)) : rej(new Error('ffmpeg ' + c)));
  });
}
```
- Store peaks as `.peaks` (Int8 min/max pairs), with mipmaps at 100/s → 25/s → 6/s.
- The NLE pass suggests `-f f32le -ac 1 -ar 8000` instead; either works.
- 8 kHz is only good for drawing. For **playback**, decode to f32le 48 kHz stereo (`-f f32le -ac 2 -ar 48000`), which also covers PCM-in-MOV that Chromium cannot play.
- A static alternative is `showwavespic=s=1200x80` (tested), but peaks are more flexible.

### 7.6 Export: compositor → ffmpeg stdin
```ts
// electron/main/export.ts
import { spawn, ChildProcess } from 'node:child_process';
import { once } from 'node:events';
export function startExport(o: { w: number; h: number; fps: string /* "30000/1001" */; out: string; audioWav?: string; nvenc: boolean; inputPixFmt: 'rgba' | 'yuv420p' }) {
  const v = o.nvenc
    ? ['-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', '19', '-b:v', '0', '-profile:v', 'high']
    : ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-profile:v', 'high'];
  const vf = o.inputPixFmt === 'rgba'
    ? ['-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p']   // drop vflip if the shader already flips
    : [];
  const args = ['-hide_banner', '-nostats', '-loglevel', 'error', '-progress', 'pipe:1', '-y',
    '-f', 'rawvideo', '-pix_fmt', o.inputPixFmt, '-s', `${o.w}x${o.h}`, '-framerate', o.fps, '-i', 'pipe:0',
    ...(o.audioWav ? ['-i', o.audioWav] : []),
    '-map', '0:v', ...(o.audioWav ? ['-map', '1:a', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'] : []),
    ...vf, ...v, '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-movflags', '+faststart', '-shortest', o.out];
  const ff = spawn(FFMPEG, args, { stdio: ['pipe', 'pipe', 'pipe'] });
  let err = ''; ff.stderr.setEncoding('utf8').on('data', d => { err += d; if (err.length > 65536) err = err.slice(-32768); });
  let line = ''; const progress = new EventTarget();
  ff.stdout.setEncoding('utf8').on('data', (d: string) => { line += d; let i;
    while ((i = line.indexOf('\n')) >= 0) { const [k, val] = line.slice(0, i).split('='); line = line.slice(i + 1);
      if (k === 'out_time_us') progress.dispatchEvent(new CustomEvent('t', { detail: Number(val) / 1e6 }));
      if (k === 'progress' && val === 'end') progress.dispatchEvent(new Event('end')); } });
  let cancelled = false;
  return {
    progress,
    async writeFrame(buf: Uint8Array) {                       // backpressure: await drain
      if (cancelled || ff.stdin.destroyed) throw new Error('cancelled');
      if (!ff.stdin.write(buf)) await Promise.race([once(ff.stdin, 'drain'), once(ff, 'close')]);
    },
    async finish() { ff.stdin.end(); const [code] = await once(ff, 'close'); if (code !== 0) throw new Error(err); },
    cancel() { cancelled = true; ff.stdin.destroy(); ff.kill('SIGTERM'); setTimeout(() => ff.exitCode === null && ff.kill('SIGKILL'), 2000);
      /* then fs.rm(o.out, {force:true}) */ },
  };
}
```
- **Progress:**
  - `-progress pipe:1` keeps key=value progress separate from stderr errors. `pipe:2` also works but mixes with the logs.
  - Keys: `frame`, `fps`, `bitrate`, `total_size`, `out_time_us`, `out_time_ms` (**actually µs**, an ffmpeg quirk) and `out_time`, then `progress=continue|end`.
  - Percent = `out_time_us/1e6 / total`. With raw piping, frames sent is a better progress number.
- **Cancel:**
  - `q` on stdin is impossible, because stdin carries the frames.
  - Destroy stdin and send SIGTERM. ffmpeg traps SIGTERM and finalizes, so delete the partial file.
  - `stdin.end()` stops early and keeps a valid partial file.
- **Output:** tagged yuv420p, tv range, bt709 ×3 [M]. **Always write the bt709 tags**, or players assume BT.601 for SD sizes and the colours shift.
- **Audio input:**
  - Mix into a temp WAV first, or feed it as a second pipe (`stdio:['pipe','pipe','pipe','pipe']`, `-f f32le -ar 48000 -ac 2 -i pipe:3`).
  - With two pipes, interleave the writes so neither starves.
- **Readback, in shader:** convert to **YUV420p BT.709 limited range**. Render the Y plane at w×h and U/V at w/2×h/2 into one R8 target, or pack them. Then pipe `-pix_fmt yuv420p` with no `scale` filter.
- **Bandwidth:** this cuts bandwidth 2.67× (3.1 MB vs 8.3 MB per 1080p frame) and moves the colour conversion to the GPU.

### 7.7 Audio mixdown graph (MVP export)
Write one ffmpeg graph per export with `-filter_complex_script`. Per clip:

`[i:a]atrim=start:end,asetpts=PTS-STARTPTS,(atempo chain | rubberband=tempo=r:pitchq=quality),volume='<keyframe expr>':eval=frame,afade=t=in:d=..,afade=t=out:st=..:d=..,adelay=<ms>:all=1,apad`

- **Mix:** `amix=inputs=N:normalize=0:duration=longest`. `normalize=0` avoids amix's 1/N attenuation.
- **Output:** optional `loudnorm`; render to a 48 kHz WAV/f32 file; mux it as the second input (`-map 1:a -c:a aac -b:a 192k`), as editly does.
- **Tempo:** each `atempo` instance covers only **0.5–2.0**, so chain them. Use rubberband when pitch must be preserved.
- **Many inputs:** the memory risk grows with concurrently open inputs (ffmpeg tickets on overlay/amerge memory climb and buffer overflows above about 4 inputs). Mitigate with batching, chunked renders, concat, and graph script files.

---

## 8. Preview and export options evaluated

### (A) HTMLVideoElement preview, plus ffmpeg rawvideo → WebGL → ffmpeg stdin export

**Preview half: video-element textures**
- **Pros:**
  - The least code. Buffering, A/V sync and hardware paths are built in.
  - `requestVideoFrameCallback` reports `mediaTime` (the presented frame's PTS) and `presentedFrames`.
- **Cons:**
  - **Seeking is not frame-accurate.** `currentTime` runs on the audio clock while `mediaTime` uses frame PTS.
  - Time precision is coarsened for anti-fingerprinting.
  - The first-frame PTS can be > 0 yet display at 0, and VFR breaks `time/fps` arithmetic.
  - Each element has its own clock, so multi-layer playback needs drift correction (Remotion tolerates 0.45 s).
  - `seeked` latency on long-GOP files reaches hundreds of ms.
  - `texImage2D(video)` uploads whatever frame is current, with no guarantee it matches t.
  - Many elements means many decoders.
  - Colour conversion is opaque (Chromium's own YUV→RGB). `UNPACK_COLORSPACE_CONVERSION_WEBGL` does not apply to video.
  - Codecs are limited (no HEVC here), and `protocol.handle` has Range issues.

**Export half: ffmpeg decode → the same compositor → ffmpeg encode**
- **Pros:**
  - Full ffmpeg codec coverage: HEVC 10-bit, ProRes, VFR via `fps`, accurate `-ss` (input-side `-ss` is accurate when transcoding), autorotate and NVDEC.
  - NVENC/x264 output to any container, plus AAC and loudnorm.
  - Deterministic frame-by-frame rendering that is never throttled.
  - The encoder streams to disk, so there is no in-RAM OOM like OpenCut's BufferTarget.
  - **The same WebGL compositor code as preview**, so effects, text and transitions match.
- **Cons:** GPU upload/readback cost (manageable) and process management.

**Verdict:** the export half is excellent; the preview half is weak.

### (B) WebCodecs + demuxer (mp4box, or better, mediabunny)
- **Pros:**
  - Frame-exact: `getSample(t)` returns the last frame with timestamp ≤ t.
  - Deterministic timestamps, worker decode, and transferable VideoFrames.
  - OpenCut, Diffusion Studio and Remotion's new `<Video>` all converged on it.
- **Cons:**
  - You build decode-ahead queues and seek-to-keyframe-then-decode-forward yourself.
  - It needs `VideoFrame.close()` discipline: leaked frames stall hardware decoders.
  - You handle A/V scheduling and rotation. A raw VideoFrame is **not** rotated; mediabunny's CanvasSink applies rotation, but VideoSampleSink does not.
  - Codec coverage equals Chromium's (no HEVC here), and Linux has no AAC or HEVC encoding.
- **Raw mp4box.js is low level:**
  - You build the avcC/hvcC descriptions yourself.
  - There is no WebM/MKV.
  - Edit lists and start offsets are your problem (Omniclip carries an "mp4box issue 243" TODO).
- **Use mediabunny instead.** It demuxes MP4/MOV/WebM/MKV/MP3/WAV/Ogg and provides `samplesAtTimestamps` for thumbnails, `verifyKeyPackets` and a ProRes add-on.

**Verdict:** the best preview decoder, and unacceptable as the export path on Linux.

### (C) Pure ffmpeg filter_complex export
- **Pros:**
  - No GPU readback, one process, and maximum speed for simple edits.
  - Cuts-only timelines can use concat or stream copy.
  - Excellent for audio: atrim, asetpts, atempo/rubberband, volume, afade, adelay, amix, loudnorm.
- **Cons: preview and export diverge,** because every visual feature has to be re-implemented in ffmpeg terms:
  - Canvas text vs. drawtext/ASS.
  - WebGL shaders vs. ffmpeg filters (only libplacebo custom shaders come close, and they are not GLSL ES compatible).
  - Keyframes become per-property `eval=frame` expressions (`scale` with eval=frame reinitializes and is slow), and Bézier easing becomes piecewise expressions.
  - `xfade` needs identical size, fps and pix_fmt, plus offset bookkeeping.
  - Overlays are gated by `enable='between(t,a,b)'`.
- **Other cons:**
  - Memory grows with open inputs.
  - Hard to debug, and no per-frame progress control.

**Verdict:** use it only for the audio mixdown, cuts-only fast exports, and proxy/waveform/thumbnail jobs.

### Two recommended topologies from the research
1. **NLE pass: "B-preview / A-export / C-audio".**
   - mediabunny + WebCodecs in a decode worker for preview, with the AudioContext as master clock (ideally an AudioWorklet mixer fed by a SharedArrayBuffer ring, which needs crossOriginIsolated through COOP/COEP headers on the `app://` scheme).
   - Export in a hidden `BrowserWindow({show:false, webPreferences:{sandbox:false, contextIsolation:true, nodeIntegrationInWorker:true, backgroundThrottling:false}})` running `export.html`. A Worker there owns `new OffscreenCanvas(W,H).getContext('webgl2', {premultipliedAlpha:true, alpha:true, antialias:false, preserveDrawingBuffer:false})` and spawns the decoder and encoder ffmpegs. **Zero pixel IPC.** The editor gets only progress, and an export crash does not kill the editor (watch `render-process-gone`; the GPU process is shared).
   - The audio mixdown is an ffmpeg filtergraph.
   - Main or a utilityProcess "media-service" runs probe, thumbnail, peak and proxy jobs, with limits of NVENC ≈ 2 and CPU jobs ≤ cores/2.
2. **Electron pass:**
   - HTMLVideoElement through the 206 `media://` handler, with short-GOP proxies.
   - Export with the compositor in the renderer, a shader converting to YUV420, PBO readback, and **`ipcRenderer.invoke` to main (~96 fps at 1080p)**, which writes to ffmpeg stdin with drain-aware writes.
   - Alternatives considered: a hidden BrowserWindow, or `webContents.beginFrameSubscription`.

**SPEC.md picks topology 1, simplified.** Its choices and the reasons are recorded there.

---

## 9. Data model proposal from research

This is the NLE research pass's proposal, kept as reference. **SPEC.md §5 holds the canonical model**, which adopts most of this.

```ts
// ---------- time ----------
/** Integer "flicks": 705_600_000 per second. Exactly divides frame durations at
 * 24, 25, 30, 48, 50, 60, 90, 100, 120 and the NTSC x/1001 rates (23.976 → 29_429_400),
 * AND sample durations at 44.1k (16_000) and 48k (14_700). Safe as a JS number up to ~147 days.
 * (OpenCut's 120k ticks fail at 48 kHz; CapCut's µs fail at 29.97.) */
export type Ticks = number;
export const TPS = 705_600_000;
export interface Rational { num: number; den: number }          // fps 30000/1001
export const ticksPerFrame = (r: Rational) => (TPS * r.den) / r.num; // integer for supported rates
export interface TimeRange { start: Ticks; duration: Ticks }
export type ID = string;                                          // uuid v7 (time-sortable)

// ---------- project ----------
export interface Project {
  schemaVersion: 1;                       // run migrations on load
  id: ID; name: string; createdAt: string; modifiedAt: string;
  settings: ProjectSettings;
  assets: Record<ID, MediaAsset>;         // normalized tables (Zustand + immer patches)
  sequences: Record<ID, Sequence>;        // main + compound clips
  rootSequenceId: ID;
  tracks: Record<ID, Track>;
  clips: Record<ID, Clip>;
  transitions: Record<ID, Transition>;
  effects: Record<ID, EffectInstance>;
}
export interface ProjectSettings {
  width: number; height: number;          // e.g. 1080x1920 for 9:16
  fps: Rational; sampleRate: 48000; channels: 2;
  background: { kind: 'color'; color: string } | { kind: 'blur'; amount: number } | { kind: 'image'; assetId: ID };
  workingColor: 'srgb';                   // v1: gamma-space compositing, output bt709 tv-range
}
export interface Sequence {
  id: ID; name: string;
  videoTrackIds: ID[];                    // bottom → top (index 0 = main track)
  audioTrackIds: ID[];
  mainTrackId: ID;                        // CapCut-style magnetic primary track
  markers: { id: ID; time: Ticks; duration?: Ticks; label?: string; color?: string }[];
}
export type TrackKind = 'video' | 'audio' | 'text' | 'sticker' | 'effect' | 'filter';
export interface Track {
  id: ID; sequenceId: ID; kind: TrackKind; name: string;
  clipIds: ID[];                          // kept sorted by start; no overlaps (invariant)
  magnetic: boolean;                      // ripple/close gaps (main track default true)
  locked: boolean; hidden: boolean; muted: boolean; solo: boolean;
  volumeDb?: number;
}

// ---------- media ----------
export interface ColorInfo {
  matrix: 'bt709' | 'bt601' | 'bt2020nc' | 'unknown';
  primaries: string; transfer: 'bt709' | 'srgb' | 'pq' | 'hlg' | 'unknown';
  range: 'tv' | 'pc'; bitDepth: 8 | 10 | 12;
}
export interface MediaAsset {
  id: ID; kind: 'video' | 'audio' | 'image' | 'gif';
  path: string; size: number; mtimeMs: number; quickHash: string; // relink on move
  missing?: boolean;
  duration: Ticks;
  startOffset: Ticks;                     // first PTS (edit lists, B-frame delay) — normalize to 0
  video?: {
    width: number; height: number; sar: Rational; rotation: 0 | 90 | 180 | 270;
    codec: string; profile?: string; pixFmt: string; hasAlpha: boolean;
    fps: Rational; avgFps: Rational; isVFR: boolean; keyframeInterval?: number;
    color: ColorInfo; hdr: boolean;
  };
  audio?: { codec: string; sampleRate: number; channels: number; layout?: string };
  derived: {
    previewSafe: boolean;                 // decision from probe + codec support test
    proxy?: { path: string; height: number; status: 'queued' | 'running' | 'ready' | 'error'; conformFps?: Rational };
    thumbs?: { spritePath: string; every: Ticks; tileW: number; tileH: number };
    peaks?: { path: string; samplesPerPeak: number };      // Float32/Int16 min-max pairs
  };
}

// ---------- keyframes ----------
export type Ease = 'linear' | 'hold' | 'easeIn' | 'easeOut' | 'easeInOut'
  | { bezier: [number, number, number, number] };          // normalized per segment (CSS-like)
export interface Keyframe<V> { id: ID; t: Ticks /* clip-local timeline time */; v: V; ease: Ease /* to next */ }
export type Channel<V = number> = { keys: Keyframe<V>[] };
export type AnimPath =
  | 'transform.x' | 'transform.y' | 'transform.scaleX' | 'transform.scaleY' | 'transform.rotation'
  | 'opacity' | 'volume' | 'crop.l' | 'crop.t' | 'crop.r' | 'crop.b' | `effect.${string}.${string}` | `mask.${string}`;

// ---------- clips ----------
export interface Transform2D {           // normalized, centre-origin (CapCut-compatible, resolution-independent)
  x: number; y: number;                   // -1..1 of canvas half-size
  scaleX: number; scaleY: number; uniform: boolean;
  rotation: number;                       // degrees, clockwise
  anchorX: number; anchorY: number;       // 0..1 in clip space
  flipH: boolean; flipV: boolean;
}
export type Speed =
  | { mode: 'constant'; rate: number; preservePitch: boolean }
  | { mode: 'curve'; points: { u: number /*0..1 of clip*/; rate: number }[]; preservePitch: boolean };
interface ClipBase {
  id: ID; trackId: ID; name?: string; color?: string;
  start: Ticks; duration: Ticks;          // timeline placement (target range)
  linkGroup?: ID;                         // A/V link
  enabled: boolean;
  keyframes: Partial<Record<AnimPath, Channel<number>>>;
  effectIds: ID[];                        // ordered stack
  anim?: { in?: AnimPreset; out?: AnimPreset; loop?: AnimPreset }; // CapCut-style presets
}
interface VisualProps {
  transform: Transform2D; opacity: number;
  blend: 'normal' | 'multiply' | 'screen' | 'overlay' | 'add' | 'darken' | 'lighten';
  crop: { l: number; t: number; r: number; b: number };
  mask?: Mask; chromaKey?: { color: string; similarity: number; smoothness: number; spill: number };
  fit: 'contain' | 'cover' | 'fill';
}
interface AudioProps { volumeDb: number; pan: number; fadeIn: Ticks; fadeOut: Ticks; muted: boolean }
export interface VideoClip extends ClipBase, VisualProps, AudioProps {
  type: 'video'; assetId: ID; sourceIn: Ticks; speed: Speed; reverse: boolean; freezeAt?: Ticks;
}
export interface ImageClip extends ClipBase, VisualProps { type: 'image'; assetId: ID; kenBurns?: boolean }
export interface AudioClip extends ClipBase, AudioProps { type: 'audio'; assetId: ID; sourceIn: Ticks; speed: Speed }
export interface TextClip extends ClipBase, VisualProps {
  type: 'text'; text: string; style: TextStyle; captionGroup?: ID; // auto-captions share a group
}
export interface StickerClip extends ClipBase, VisualProps { type: 'sticker'; assetId: ID }
export interface FilterClip extends ClipBase { type: 'filter'; lutAssetId?: ID; intensity: number } // adjustment layer
export interface EffectClip extends ClipBase { type: 'effect'; scope: 'below' } // effectIds apply to composite below
export interface CompoundClip extends ClipBase, VisualProps, AudioProps { type: 'compound'; sequenceId: ID; sourceIn: Ticks }
export type Clip = VideoClip | ImageClip | AudioClip | TextClip | StickerClip | FilterClip | EffectClip | CompoundClip;

export interface Mask {
  shape: 'linear' | 'mirror' | 'circle' | 'rectangle' | 'star' | 'heart' | 'path';
  cx: number; cy: number; w: number; h: number; rotation: number;
  feather: number; roundness: number; invert: boolean; path?: [number, number][];
}
export interface TextStyle {
  fontFamily: string; fontWeight: number; italic: boolean; size: number; // size relative to canvas height
  fill: string | { gradient: [string, string]; angle: number };
  stroke?: { color: string; width: number }; shadow?: { color: string; blur: number; dx: number; dy: number };
  background?: { color: string; padX: number; padY: number; radius: number };
  align: 'left' | 'center' | 'right'; lineHeight: number; letterSpacing: number; maxWidth?: number;
  karaoke?: { highlight: string; words: { t: Ticks; d: Ticks; i0: number; i1: number }[] };
}
export interface AnimPreset { presetId: string; duration: Ticks; params?: Record<string, number> }

// ---------- transitions & effects ----------
export interface Transition {           // bound to a cut, CapCut/OTIO semantics
  id: ID; trackId: ID; fromClipId: ID; toClipId: ID;
  type: string;                           // registry key: 'dissolve' | 'wipe' | gl-transition name …
  duration: Ticks;                        // ≤ min(neighbour durations, available handles)
  align: 'center' | 'end' | 'start';      // centre = CapCut default; never changes sequence length
  params: Record<string, number | string | boolean>;
}
export type ParamValue = number | boolean | string | [number, number];
export interface EffectInstance {
  id: ID; type: string; enabled: boolean;
  params: Record<string, ParamValue>;
  keyframes: Record<string, Channel<number>>;
}
export interface EffectDefinition {      // registry (code, not project data)
  type: string; name: string; category: 'color' | 'blur' | 'stylize' | 'distort' | 'keying';
  params: { key: string; kind: 'number' | 'color' | 'bool' | 'enum' | 'point'; min?: number; max?: number; default: ParamValue }[];
  passes: (ctx: { params: Record<string, ParamValue>; w: number; h: number }) =>
    { frag: string /* GLSL ES 3.00 */; uniforms: Record<string, number | number[]> }[];
}
```

**Invariants (enforced in commands, not in the UI):**
- A track's clips are sorted by start and never overlap.
- On the magnetic main track, deleting or trimming ripples the later clips.
- A transition's `fromClipId`/`toClipId` are adjacent on the same track. It needs handles: `sourceIn - halfDuration*rate ≥ 0` and `sourceIn + duration*rate + half ≤ asset.duration`. When the handles are short, clamp the duration or use a freeze-frame.
- Source time, constant speed: `srcT = sourceIn + (t - start) * rate`.
- Source time, curve: `srcT = sourceIn + ∫rate du`, precomputed into a monotonic lookup table.
- `reverse` runs source time backwards.
- `asset.startOffset` normalization applies everywhere.

**State:**
- Zustand + immer `enablePatches` provides the undo/redo stacks. Group each drag gesture into one transaction.
- Keep playhead, selection and zoom in a separate, non-persisted store. The canvas subscribes to the playhead outside React, so playback does not re-render React at 60 Hz.
- The project is JSON with `schemaVersion` and migrations, plus autosave snapshots.

**Shared packages suggested:**
- `@lincut/model`: types, commands, invariants, migrations.
- `@lincut/render-plan`: a pure resolver for keyframes, speed, transitions and effects.
- `@lincut/gl`: compositor, shader registry, text rasterizer.
- `@lincut/ffmpeg-args`: pure, unit-testable argument builders.

---

## 10. Implementation pitfalls and fixes

### Frame timing
- Export iterates an integer frame index: `t = n * ticksPerFrame(fps)`, and output PTS = n.
- For each layer, pick the source frame with PTS ≤ srcT < next PTS ("floor" semantics, as in mediabunny `getSample`). Preview must use exactly the same rule.
- **Export decoder per clip** (CFR conform plus an exact frame index):
  `ffmpeg -nostdin [-hwaccel cuda] -ss <srcIn - preroll> -i orig -vf "fps=<srcCFR>,zscale/scale→format=yuv420p" -f rawvideo -pix_fmt yuv420p pipe:1`
  - Frame k then has the known PTS `ss + k/srcFps`.
  - Skip or duplicate frames to follow speed and curves (Omniclip `processFrame`, editly `setpts/fps`).
  - Do not depend on parsing `showinfo`.
- Open each decoder slightly before its clip enters (lookahead), and kill it when the clip exits, so only overlapping clips hold decoders.
- **Reverse:** pre-render a reversed intermediate (GOP-chunked `reverse` filter) as a derived asset.
- **Normalize start offsets.** ffprobe `start_time` and WebCodecs timestamps can both be non-zero (edit lists, AAC priming, B-frame delay). Subtract `startOffset` in **both** providers, or preview and export are off by 1–2 frames.
- **Preview A/V sync:**
  - The master clock is `audioCtx.currentTime - (audioCtx.outputLatency || baseLatency)`, or `getOutputTimestamp()`.
  - In each rAF, compute timeline t from that clock, show the newest decoded frame with PTS ≤ t, and drop late frames.
  - **Never** drive video from `performance.now()` while audio runs on its own clock (OpenCut's mistake).
- Keep a 3–8 frame decode-ahead per active clip. On seek, `reset()` and decode from the previous keyframe; `-g 12/15` proxies bound the worst case.
- **Chrome bug:** 144 Hz+ displays throttle VideoDecoder.

### Color space
- **Export input:** do YUV→RGB in our own shader with an explicit matrix and range from `ColorInfo`. Untagged media is BT.709 if height ≥ 720, else BT.601. swscale's default for untagged input is BT.601, a classic source of greenish or washed-out shifts.
- **Proxies:** tag every proxy explicitly, so Chromium's guess matches ours.
- **HDR input:** tone-map HDR (iPhone HLG, Dolby Vision HEVC 10-bit) to SDR with `zscale+tonemap` or `libplacebo` in **both** the proxy and the export decoder. Chromium's internal tone mapping differs from ffmpeg's.
- **Output:**
  - Convert RGB→YUV420 (BT.709, tv range) in a final shader pass, read back the planes, and feed `-f rawvideo -pix_fmt yuv420p -s WxH -r fps -i pipe:0 … -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv`.
  - RGBA/UNSIGNED_BYTE is the only guaranteed `readPixels` format. Pack 4 luma samples per RGBA8 texel (a W/4-wide target) for Y, and the same for U and V.
- **Working space:** Chromium samples video as BT.709-ish, sRGB-like RGB. Keep the compositor in that space.

### Premultiplied alpha
- Composite fully premultiplied: `blendFunc(ONE, ONE_MINUS_SRC_ALPHA)`.
- **Uploads:** PNG/WebP stickers and Canvas2D text go up with `UNPACK_PREMULTIPLY_ALPHA_WEBGL = true`. Video is opaque.
- **Effects:** unpremultiply (`rgb/a`) before colour math, operate, then re-premultiply.
- **Chroma key:** it produces straight alpha, so premultiply before blending.
- **Preview context:** use `{alpha: false}`, so the page background never bleeds through.
- **Alpha exports** (ProRes 4444 `yuva444p10le`, VP9 `yuva420p`, PNG sequence): **unpremultiply in the final pass**, because ffmpeg rgba/yuva are straight alpha.
- **Orientation:** set `UNPACK_FLIP_Y_WEBGL` consistently, or flip in the shader. Readback is bottom-up.

### GPU readback
1. `bindBuffer(PIXEL_PACK_BUFFER, pbo[n % 3])`.
2. `readPixels(…, 0)`.
3. `fenceSync` + `flush`.
4. On the next frame, poll `clientWaitSync(sync, 0, 0)`.
5. `getBufferSubData` into a preallocated Uint8Array that wraps Buffer memory.
6. `stdin.write`.

```ts
gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ);
gl.readPixels(0, 0, w, h, gl.RED /* or RGBA */, gl.UNSIGNED_BYTE, 0);
const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
// next tick / frame: poll gl.clientWaitSync(sync, 0, 0) !== gl.TIMEOUT_EXPIRED, then
gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, dst); gl.deleteSync(sync);
```
- **Triple-buffer** the PBOs, so the GPU renders frame n+2 while frame n is being written.
- Render to an FBO, not the canvas, with `preserveDrawingBuffer:false`.
- Respect `write()` backpressure (`'drain'`), and handle EPIPE if the encoder dies.
- A few ms of readback per frame is fine. Expect well above real time at 1080p, since pipe and encoder rates are 190–280 fps.

### IPC, MessagePort and SharedArrayBuffer
- **Never route frames through `ipcRenderer`/`webContents.send`.** At ~1.6 ms/MB, a 1080p RGBA frame costs ~13 ms and a 4K frame ~50 ms.
- Within one renderer, transfer `VideoFrame`/`ArrayBuffer` between the decode worker and the main thread (zero-copy). Better still, render in an OffscreenCanvas inside the worker that owns the decoder.
- Cross-process MessagePorts are fine for control messages but always copy.
- **SharedArrayBuffer** needs crossOriginIsolated and works only inside one renderer process. Use it for an AudioWorklet ring buffer with Atomics, or for decode-worker frame tables, never for cross-process frames.
- If preview ever needs ffmpeg-decoded frames (an unsupported codec with no proxy yet), spawn ffmpeg in a Node-enabled worker of the **same** renderer, not in main.

### Codec support and robustness
- At import, run `VideoDecoder.isConfigSupported` with the real codec string. If it fails, mark the asset proxy-required and show "Preparing for editing…".
- Never trust WebCodecs `AudioEncoder` AAC on Linux; use ffmpeg.
- Do not use av1_nvenc on the 3060. Probe encoders at startup with a one-frame test encode, and grey out the failures:
  `-f lavfi -i color=s=256x256 -frames:v 1 -c:v h264_nvenc -f null -`
- Stream export to a temp file and rename it on success. Never buffer the whole file.

### Text
- Render text with Canvas2D (browser shaping with HarfBuzz quality, emoji, RTL/Arabic) into a texture cached by a style+content hash, with the same code in preview and export. **This is the decisive reason against option C**, where drawtext/ASS rendering would differ.

### Background throttling
- Export must not use rAF. Its loop is promise-driven, with `backgroundThrottling: false` on the hidden window.

### Tests the research recommends
- **Golden frames:** render frame n through both providers on the same H.264 asset and assert PSNR > 45 dB. This catches matrix, range and offset mismatches.
- **A/V offset:** a clap/flash test clip.
- **Problem media:** VFR, rotated 90°, HEVC 10-bit HLG, anamorphic SAR, odd dimensions (1081 px).

---

## 11. Local / offline AI and smart features

### 11.0 What this machine has [M, checked 2026-11-15]
- ffmpeg 6.1.1 with the filters listed in §6.8. The `whisper` filter is **not** present (it needs FFmpeg 8 with `--enable-whisper`).
- Chains run successfully on test media:
  - Analysis: silencedetect, loudnorm JSON.
  - Video: vidstab two-pass (+unsharp), sendcmd-driven crop, expression crop.
  - Denoise: arnndn with `sh.rnnn`, afftdn, anlmdn.
  - Voice FX: rubberband pitch with formant preservation, the asetrate pitch trick, afftfilt robot, chorus, aecho, vibrato, afreqshift, acrusher telephone.
  - Speech: dialoguenhance, speechnorm.
  - TTS: flite.
- **Not installed:** whisper-cli, piper, espeak-ng CLI, aubio, nvcc, glslc, libvulkan-dev.
- **Installed:**
  - espeak-ng-data and libespeak-ng1 1.51, librubberband2 3.3.0, libvidstab1.1.
  - Python 3.12.3, pip 24, python3-venv. Ubuntu 24.04 is PEP 668 "externally managed", so always use a venv.
- **apt candidates:** aubio-tools 0.4.9, espeak-ng 1.51, libvulkan-dev 1.3.275, glslc 2023.8, rubberband-cli 3.3.0.
  - `nvidia-cuda-toolkit` is only 12.0, which does not support gcc 13, so prefer Vulkan for GPU builds.

### 11.1 Cross-cutting design for graceful degradation
1. **CapabilityRegistry** (main process, run at startup and cached; refresh on demand):
   - Parses `ffmpeg -hide_banner -filters` into a set of names. This also catches distro builds without vidstab or rubberband.
   - Runs `which whisper-cli piper espeak-ng aubio rife-ncnn-vulkan`, and checks bundled binaries under `process.resourcesPath/bin`.
   - Checks model files under `app.getPath('userData')/models/<id>` against their SHA-256.
   - Checks `nvidia-smi`; the renderer reports `navigator.gpu` and WebGL2.
   - Each feature reports `{status: 'ready'|'needs-download'|'needs-binary'|'unsupported', reason, fallbackId}`. The UI shows "Download model (574 MB)" instead of hiding the feature.
2. **ModelManager:**
   - Downloads with resumable HTTP Range, SHA-256 verification and atomic rename.
   - A manifest JSON per model (id, url, size, sha256, license, task), plus offline import of a local file.
   - Tiny models ship inside the app:
     - MediaPipe selfie_segmenter.tflite: 249,537 B.
     - blaze_face_short_range.tflite: 229,746 B.
     - arnndn `.rnnn` files: ~300 KB each.
     - Silero VAD for whisper.cpp: 885,098 B.
3. **Job runner:**
   - Heavy work runs in main or a `utilityProcess`, never on the renderer UI thread.
   - It spawns children with `-progress pipe:1` (ffmpeg) or `-pp` (whisper), and cancels with SIGTERM.
   - Results go to the project cache, keyed by `hash(sourcePath, mtime, params)`.
4. **AI results are timeline data, not baked media.** Captions, cut lists, beat markers, reframe keyframes, matte assets and stabilization transforms all stay re-editable, and export consumes them.
5. **Licensing:**
   - GPL tools run only as separate executables (aggregation): aubio GPL-3, piper1-gpl GPL-3, and rubberband inside ffmpeg (already GPL).
   - vid.stab is now LGPL-2.1+ (≤ 1.1.2 was GPL).
   - **Avoid** AGPL and non-commercial models: essentia.js (AGPL-3.0), @imgly/background-removal (AGPL), ISNet-ONNX (AGPL-3.0), and BRIA RMBG-1.4/2.0 (evaluation/non-commercial; commercial use needs a paid BRIA agreement).

### 11.2 Auto captions (speech-to-text)
**MVP: whisper.cpp `whisper-cli` as a subprocess (MIT).**
- **Release:** latest is v1.9.5 (2026-10-06, ggml 0.26.0).
- **Prebuilt binary:** `whisper-bin-ubuntu-x64.tar.gz` (~10 MB) on nightly tags (e.g. `b5454`). It contains whisper-cli, whisper-server and whisper-vad-speech-segments, plus CPU-dispatch libs (`libggml-cpu-{haswell,alderlake,zen4,...}.so`). **It is CPU only.**
- **GPU build:** `sudo apt install cmake build-essential libvulkan-dev glslc && cmake -B build -DGGML_VULKAN=1 && cmake --build build -j --config Release`, or use `-DGGML_CUDA=1` with a proper toolkit. Bundle the CPU build, and offer the GPU build as an optional download or a user-supplied path.
- **Models:** `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/<file>`

| File | Size |
|---|---|
| ggml-tiny.bin | 77.7 MB |
| ggml-base.bin | 148 MB |
| ggml-base-q5_1.bin | 59.7 MB |
| ggml-small.bin | 488 MB |
| ggml-small-q5_1.bin | 190 MB (**CPU default**) |
| ggml-medium-q5_0.bin | 539 MB |
| ggml-large-v3-turbo.bin | 1.62 GB |
| ggml-large-v3-turbo-q8_0.bin | 874 MB |
| ggml-large-v3-turbo-q5_0.bin | 574 MB (**GPU default on the RTX 3060**) |

  Memory (README): tiny ~273 MB, base 388 MB, small 852 MB, medium 2.1 GB, large 3.9 GB.
- **VAD model:** `https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin` (885 KB).
- **Pipeline:**
  1. `ffmpeg -nostdin -y -i in.mp4 -vn -ac 1 -ar 16000 -c:a pcm_s16le cache/a.wav` (16-bit, 16 kHz WAV).
  2. `whisper-cli -m ggml-large-v3-turbo-q5_0.bin -f a.wav -l auto -t 8 -ojf -of cache/a -pp --vad -vm ggml-silero-v6.2.0.bin [-tr]`
  3. Parse `cache/a.json`.
- **Flags** (from cli.cpp):
  - Output: `-oj`/`-ojf` (full JSON with tokens), `-osrt`, `-ovtt`, `-olrc`, `-ocsv`, `-of <path-no-ext>`.
  - Segmentation: `-ml N` (max segment chars; `-ml 1` gives one word per segment), `-sow` (split on word), `-wt 0.01` (word threshold).
  - `-dtw <preset, e.g. large.v3.turbo>` for DTW token timestamps. **DTW is incompatible with flash attention, and `-fa` now defaults on, so add `-nfa` with `-dtw`.**
  - Device and output: `-ng` (no GPU), `-dev N`, `-pp` (progress to stderr as `progress = NN%`), `-np`.
  - Diarization: `-tdrz` / `-di`.
  - VAD tuning: `-vt 0.5 -vspd 250 -vsd 100 -vp 30`.
- **JSON shape:** `{ systeminfo, model, params, result:{language}, transcription:[{timestamps:{from,to}, offsets:{from,to} /*ms*/, text, tokens:[{text, timestamps, offsets:{from,to}, id, p, t_dtw}]}] }`.
- **Building words:**
  1. Walk the tokens and drop specials (text starting `[_`, e.g. `[_BEG_]`, `[_TT_…]`).
  2. Start a new word when a token's text begins with a space.
  3. Word start = the first token's `offsets.from`; end = the last token's `offsets.to`; confidence = mean `p`.
  - Simpler alternative: `-ml 1 -sow`, and take each segment as one word.
- **Caption lines:**
  - At most 42 characters or 2–3 s per line. Break on punctuation and on pauses over 0.4 s.
  - Store each line as `{start,end,text,words[]}`.
  - Render with our text engine; ASS `\k` karaoke tags or drawtext are the alternatives.
- **Alternatives:**
  - **whisper-server** keeps the model loaded: `whisper-server -m model --host 127.0.0.1 --port 8080`, then POST `/inference` with `file` and `response_format=json`.
  - **Node bindings:** nodejs-whisper 0.4.1 (MIT), smart-whisper 0.8.1 (stale), @fugood/whisper.node. Prefer the CLI, which avoids native-ABI rebuilds.
  - **transformers.js** (`@huggingface/transformers` 4.3.2, Apache-2.0):
    - `pipeline('automatic-speech-recognition', 'onnx-community/whisper-base_timestamped', { device: 'webgpu' /* or 'wasm' */, dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' } })`, called with `{ return_timestamps: 'word', chunk_length_s: 29, stride_length_s: 5, language }`. The result is `{text, chunks:[{text, timestamp:[s,e]}]}`.
    - Use 29 s chunks, not 30 (a known bug where timestamps run past 30 s chunks), and the `_timestamped` repos.
    - Sizes: whisper-base_timestamped encoder 82.5 MB fp32, decoder_merged 53.7 MB int8 / 68.5 MB q4f16. large-v3-turbo_timestamped encoder 1.27 GB fp16 / 370 MB q4f16, decoder 194 MB q4f16.
    - Word timestamps on WebGPU have open issues. Run it in a Worker; WASM multithreading needs crossOriginIsolated. It is a zero-binary fallback, but slower and more fragile.
  - **faster-whisper** 1.2.1 (MIT; CTranslate2 4.9.0):
    - Install into a venv: `python3 -m venv ~/.local/share/lincut/py && .../pip install faster-whisper nvidia-cublas-cu12 nvidia-cudnn-cu12==9.*`, with `LD_LIBRARY_PATH` pointing at the nvidia pip lib dirs.
    - Use `WhisperModel('turbo', device='cuda', compute_type='float16'); transcribe(path, word_timestamps=True, vad_filter=True)`, and print JSON lines.
    - README benchmarks (large-v2, 13-minute file, RTX 3070 Ti): 1m03s fp16; 17 s batched (batch 8); 59 s int8 (2.9 GB VRAM). Batched use: `BatchedInferencePipeline(model).transcribe(path, batch_size=16)`.
    - WhisperX 3.8.6 adds wav2vec2 forced alignment but pulls in PyTorch (GBs). Power-user option only.
- **Do not use** ffmpeg `asr` (pocketsphinx; poor accuracy), and do not rely on the FFmpeg 8 `whisper` filter.
- **Degradation chain:** whisper-cli GPU → whisper-cli CPU (small-q5_1/base-q5_1) → transformers.js (base_timestamped) → disabled with an "install whisper" prompt. SRT/VTT import always works.

### 11.3 Text-to-speech
- **Piper:**
  - rhasspy/piper (MIT) was **archived 2025-10-06**. Development moved to **OHF-Voice/piper1-gpl (GPL-3.0)**: v1.8.0, PyPI `piper-tts` 1.8.0, abi3 manylinux wheels of ~34 MB.
  - **Old standalone binary:** `piper_linux_x86_64.tar.gz` (26.5 MB, release 2023.11.14-2) bundles espeak-ng-data and onnxruntime.
    - Usage: `echo 'text' | ./piper --model en_US-lessac-medium.onnx --output_file out.wav`.
    - Flags: `--output_raw --length_scale --noise_scale --noise_w --sentence_silence --speaker --json-input` (one `{"text":…,"output_file":…}` per line).
  - **New CLI:** `python3 -m piper -m en_US-lessac-medium --data-dir DIR -f out.wav -- 'text'`.
    - Flags: `-i`, `-d`, `--output-raw`, `-s/--speaker`, `--length-scale`, `--noise-scale`, `--noise-w-scale`, `--sentence-silence`, `--volume`, `--no-normalize`, `--cuda` (needs onnxruntime-gpu).
    - Voices: `python3 -m piper.download_voices <voice>`.
  - **HTTP server:** `pip install piper-tts[http]; python3 -m piper.http_server -m voice --port 5000`. POST `/synthesize` with `{text, voice, speaker, speaker_id, length_scale, noise_scale, noise_w_scale}` returns WAV; GET `/voices` and `/info`. It keeps the model warm, whereas the CLI reloads it on every call.
  - **Voices:** HF `rhasspy/piper-voices` (MIT repo; each voice's MODEL_CARD license varies, so check it).
    - 183 voices in 53 languages, by quality: x_low 14, low 26, medium 129, high 14.
    - Files: `<lang>/<locale>/<name>/<quality>/<id>.onnx` plus `.onnx.json`.
    - `en_US-lessac-medium.onnx` is 63.2 MB at 22,050 Hz (noise_scale 0.667, length_scale 1, noise_w 0.8).
    - Arabic: only `ar_JO-kareem-low` and `ar_JO-kareem-medium`.
    - Manifest: `https://huggingface.co/rhasspy/piper-voices/resolve/main/voices.json`.
- **Best embedding: `sherpa-onnx-node` 2.0.1 (Apache-2.0, prebuilt linux-x64):**
  - It runs Piper VITS models (repacked `vits-piper-*.tar.bz2` from `github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/`; en_US-lessac-medium is 67 MB), plus Kokoro, Matcha, Kitten and Silero VAD, in-process.
  - No Python and no GPL piper code; espeak-ng data is still used for phonemes.
  - API: `new sherpa_onnx.OfflineTts({model:{vits:{model, tokens, dataDir:'espeak-ng-data'}}})` → `generate({text, sid, speed})` returns samples and sampleRate. Async: `createAsync`/`generateAsync` with onProgress.
  - It is N-API; verify it under Electron's ABI, or run it in a utilityProcess.
- **Higher-quality English:** Kokoro-82M (Apache-2.0) via `kokoro-js` 1.2.1 or sherpa-onnx. ONNX sizes: q8f16 86 MB, quantized 92 MB, fp16 163 MB, fp32 326 MB.
- **Zero-install fallbacks:**
  - ffmpeg flite, which works now: `ffmpeg -f lavfi -i "flite=text='Hello':voice=slt" out.wav`. Voices awb, kal, kal16 and slt; 16 kHz mono; English only; robotic. Use `textfile=` for long text.
  - espeak-ng (`sudo apt install espeak-ng`): `espeak-ng -v en-us -s 160 -p 50 -w out.wav "text"`. Many languages, including Arabic (`-v ar`).
- **MVP chain:** sherpa-onnx-node + Piper voices → Piper binary/HTTP → espeak-ng → ffmpeg flite. Insert the result as an audio clip, and optionally a caption with words split in proportion to duration.

### 11.4 Background removal / portrait segmentation
- **Real-time preview: MediaPipe tasks-vision** (`@mediapipe/tasks-vision` 1.2.3, Apache-2.0; wasm ~14.7 MB).
  - Serve the wasm locally: copy `node_modules/@mediapipe/tasks-vision/wasm` and call `FilesetResolver.forVisionTasks('app://assets/mediapipe/wasm')`, not the jsDelivr CDN.
  - Create the segmenter:
    ```js
    ImageSegmenter.createFromOptions(vision, {
      baseOptions: { modelAssetPath, delegate: 'GPU' },
      runningMode: 'VIDEO',
      outputConfidenceMasks: true,
      outputCategoryMask: false,
      canvas: compositorCanvas,
    })
    ```
  - Call `segmentForVideo(frame, tsMs, cb)`. `result.confidenceMasks[0]` is an `MPMask`; `getAsWebGLTexture()` lets you sample it directly as alpha, with no readback. Use it inside the callback (or `clone()`), then `close()`.
  - Passing `canvas` makes MediaPipe share your WebGL2 context, so save and restore GL state around the calls (program, framebuffer, textures, viewport).
  - **Models** (storage.googleapis.com/mediapipe-models/image_segmenter/…):

| Model | Input | Size | Pixel 6 latency | Classes |
|---|---|---|---|---|
| selfie_segmenter (float16) | 256×256 | 250 KB | ~33 ms CPU/GPU | |
| selfie_segmenter_landscape | 144×256 | 250 KB | | |
| selfie_multiclass_256x256 | 256×256 | 16.4 MB | 71 ms GPU | hair, body-skin, face-skin, clothes, others |
| hair_segmenter | 512×512 | | | |
| deeplab_v3 | 257×257 | | | |

  - On an RTX 3060, expect a few ms per frame, so a 30–60 fps preview is feasible.
  - Masks are low-res and soft. Add temporal EMA smoothing, a guided/bilateral upsample in the shader, and an edge-feather slider.
- **Export-quality mattes** (baked per clip as a background job):
  - **MODNet** (Apache-2.0), `Xenova/modnet` ONNX: uint8 6.6 MB, fp16 13 MB, fp32 25.9 MB, at ~512 px.
    - Runs on onnxruntime-node 1.31.1 (MIT) in a utilityProcess, or onnxruntime-web WebGPU in a worker.
    - The CUDA EP install flag is `--onnxruntime-node-install-cuda=v12` (needs CUDA 12 + cuDNN 9). On CPU at 512 px, expect a few to tens of fps on 12 cores.
  - **RobustVideoMatting:** the best temporal stability, with recurrent states; ONNX MobileNetV3 fp16/fp32, opset 12. 1080p runs at 134 fps on an RTX 2060S (fp16, downsample_ratio 0.25; use 0.125 for 4K). It is **GPL-3.0**, so ship it only as an optional plugin.
  - **BiRefNet_lite** (MIT, fp16 115 MB, 1024²): for stills and thumbnails; too slow for video.
  - **Avoid** RMBG-1.4/2.0, @imgly/background-removal and ISNet.
- **Matte pipeline:**
  1. ffmpeg decodes frames: `-f rawvideo -pix_fmt rgb24 -s 512x288 pipe:1`.
  2. ORT runs inference.
  3. Mask frames go to `ffmpeg -f rawvideo -pix_fmt gray -s WxH -i - -c:v ffv1` (or libx264 `-pix_fmt gray`), writing `cache/matte_<clip>.mkv`.
  4. Export uses `[v][matte]alphamerge`, or our compositor samples the matte.
  - Preview uses the baked matte when it exists, otherwise live MediaPipe.
- **MVP chain:** MediaPipe selfie segmenter (bundled, 250 KB) for preview and export → optional MODNet "HQ matte" bake → chroma key if WebGL2 or the GPU delegate fails (try `delegate:'CPU'` first).

### 11.5 Remove silences / smart cut
- **Detect:** `ffmpeg -hide_banner -nostats -i in.wav -af silencedetect=n=-35dB:d=0.4 -f null -`.
  - Parse stderr lines `silence_start: 1.99995` and `silence_end: 3.50005 | silence_duration: 1.50009` (verified format).
  - Options: `n` (dB or ratio), `d` (seconds), `m` (mono per channel). Add `-vn -ac 1` for speed.
- **Adaptive threshold:** run `loudnorm=print_format=json` or `ebur128` first, then set `n = input_i − 18 dB`, clamped to −50…−25 dB. Expose this as a sensitivity slider.
- **Algorithm (auto-editor style):**
  1. keep = the complement of the silences;
  2. pad each keep (default 0.15 s before, 0.2 s after);
  3. merge keeps less than 0.25 s apart;
  4. drop keeps shorter than 0.2 s;
  5. snap to frames.
- **Applying it:** as non-destructive splits and ripple-deletes, with a preview list and undo. Optional "jump-cut zoom": alternate 100%/110% scale on kept clips.
- **With STT:** whisper word gaps are more robust than energy. They also enable filler-word removal (um, uh, repeats) and text-based editing.
- `silenceremove` cuts destructively. Use it only for an audio-only quick path.

### 11.6 Beat detection
- **MVP, in the renderer: `web-audio-beat-detector` 8.2.39 (MIT).**
  - `guess(audioBuffer, offset?, duration?, {minTempo:90, maxTempo:180})` returns `{bpm, offset, tempo}`.
  - Build the grid `t = offset + k·60/bpm`.
  - Features: markers on the clip, "snap clips to beats", and "auto-cut every N beats".
  - Decode via `OfflineAudioContext` at 22,050 Hz mono, from an ffmpeg-extracted WAV, in a worker.
- **Variable-tempo onsets:** a spectral-flux detector, either Meyda 5.6.3 (MIT) or hand-rolled:
  1. STFT 1024/512;
  2. half-wave-rectified flux (low bands for kicks);
  3. an adaptive threshold = median over ±0.5 s × 1.5 + δ;
  4. peak-pick with a 100 ms minimum gap.
- **Optional CLI (GPL-3, subprocess):** `sudo apt install aubio-tools`.
  - `aubio beat file.wav` prints beat times in seconds, one per line.
  - `aubio tempo file.wav` prints the BPM.
  - `aubio onset file.wav -m specflux -t 0.3 -M 0.1`. Methods: default/hfc, energy, complex, phase, specdiff, kl, mkl, specflux. `-s` sets the silence dB, plus `-B 1024 -H 512`.
  - Also `aubiotrack -i`.
- `realtime-bpm-analyzer` 5.6.1 (Apache-2.0) is another option. Avoid essentia.js.

### 11.7 Audio cleanup, loudness and voice changer
**Noise reduction presets** (all verified):

| Preset | Filter chain |
|---|---|
| Light | `highpass=f=80,afftdn=nr=12:nf=-50:tn=1` |
| Light, with a noise profile from a selection | `asendcmd=0.0 afftdn sn start,asendcmd=0.4 afftdn sn stop,afftdn=nr=20:nf=-40` |
| Voice (RNN) | `highpass=f=80,arnndn=m=/path/sh.rnnn:mix=0.9` |
| Strong | arnndn, then `afftdn=nr=10:tn=1` |
| Broadband hiss | `anlmdn=s=7` (slow) |
| Stereo dialogue boost | `dialoguenhance` |

**arnndn models:** github.com/richardpl/arnndn-models (archived 2024, ~300 KB each, no copyright claimed; GregorR's README says they are "not creative works"). Bundle them.

| Model | Trained on | Note |
|---|---|---|
| sh = somnolent-hogwash | speech + recording noise | **Best default for talking-head** |
| bd = beguiling-drafter | voice + recording noise | |
| cb = conjoined-burgers | general signal + recording noise | |
| lq = leavened-quisling | voice + general noise | |
| mp = marathon-prescription | general + general noise | |
| std | original Xiph model | |

The newer xiph/rnnoise (BSD-3) model formats are **not** compatible with arnndn.

**Two-pass loudness normalization:**
1. `-af loudnorm=I=-14:TP=-1:LRA=11:print_format=json -f null -`, then parse `input_i, input_tp, input_lra, input_thresh, target_offset`.
2. `loudnorm=I=-14:TP=-1:LRA=11:measured_I=..:measured_TP=..:measured_LRA=..:measured_thresh=..:offset=..:linear=true`.

- **Targets:** −14 LUFS (TikTok/YouTube/Reels), −16 (podcast), −23 (EBU broadcast).
- **Quick preview:** `dynaudnorm`, or `speechnorm=e=6.25:r=0.00001:l=1`.

**Voice changer:**

| Preset | ffmpeg (export) | WebAudio preview |
|---|---|---|
| Chipmunk / high | `rubberband=pitch=1.6:formant=shifted:pitchq=quality` (ratio = 2^(semitones/12)); fallback `asetrate=48000*1.4,aresample=48000,atempo=1/1.4` | signalsmith-stretch pitch |
| Deep / monster | `rubberband=pitch=0.7` (`formant=preserved` for a natural deeper voice) | signalsmith-stretch |
| Robot | `afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75,aecho=0.8:0.88:6:0.4` | ring-mod (OscillatorNode 30–80 Hz into GainNode.gain) plus a short feedback delay |
| Echo / hall | `aecho=0.8:0.9:500\|1000:0.3\|0.2` | DelayNode + feedback gain, or a ConvolverNode with a generated IR |
| Telephone / radio | `highpass=f=300,lowpass=f=3400,acrusher=bits=8:mode=log:aa=1` | BiquadFilter HP/LP + WaveShaper |
| Chorus | `chorus=0.5:0.9:50\|60\|40:0.4\|0.32\|0.3:0.25\|0.4\|0.3:2\|2.3\|1.3` | LFO-modulated DelayNodes |
| Alien | `afreqshift=shift=-300,vibrato=f=7:d=0.5` | LFO-modulated DelayNode |
| Tremolo | `tremolo` | Gain LFO |

- **Pitch preview libraries:** `signalsmith-stretch` 1.3.2 (MIT, WASM AudioWorklet, good quality), Tone.js 15 `PitchShift` (MIT), `@soundtouchjs/audio-worklet` 2.1.1 (MPL-2.0). Avoid rubberband-web (GPL-2.0+).
- Keep **one effect-spec object `{type, params}`** that maps to both an ffmpeg filter string and a WebAudio graph.
- Clip speed changes use `atempo` (chain it above 2×) or `rubberband=tempo=`.

### 11.8 Video stabilization
- **vid.stab** (libvidstab 1.1.0, now LGPL-2.1+), in two passes:
  1. `ffmpeg -i in.mp4 -vf vidstabdetect=shakiness=6:accuracy=9:stepsize=6:mincontrast=0.25:result=/cache/clip.trf -f null -`
  2. `vidstabtransform=input=/cache/clip.trf:smoothing=20:optzoom=1:zoomspeed=0.25:interpol=bilinear:crop=black,unsharp=5:5:0.8:3:3:0.4`
- **Measured** (1080p30 x264 synthetic, 150 frames): detect 2.5 s (~60 fps); transform + unsharp 5.0 s (~30 fps); deshake 8.2 s (~18 fps).
- **UI strength mapping:**

| Level | smoothing | shakiness | Other |
|---|---|---|---|
| Low | 10 | 4 | |
| Medium | 20 | 6 | |
| High | 40 | 8 | optzoom 2 |
| Tripod | | | `tripod=1` in both passes |

- **Caveats:**
  - Both passes must see identical frames (trim, fps, deinterlace).
  - Transforms are in pixels: detect at source resolution, or scale both passes to proxy size and render a stabilized proxy for preview.
  - Escape `:` and `\` in the trf path, or run with cwd = cache and a relative filename.
  - Convert 10-bit 4:2:2 to `format=yuv420p` first.
  - Store the `.trf` as a clip attribute. Preview uses a stabilized proxy; export applies vidstabtransform for that segment.
- **Fallback when vidstabdetect is missing:** `deshake=rx=32:ry=32:edge=mirror` (single pass and weaker; there is also `deshake_opencl`).

### 11.9 Auto reframe (16:9 → 9:16 / 1:1 / 4:5)
- **Detection:** MediaPipe `FaceDetector`.
  - Model `blaze_face_short_range.tflite` (230 KB), or `blaze_face_full_range` (1.08 MB) for small or far faces.
  - `FaceDetector.createFromOptions(vision, {baseOptions:{modelAssetPath, delegate:'GPU'}, runningMode:'VIDEO', minDetectionConfidence:0.5})`.
  - `detectForVideo(img, ts)` returns `detections[].boundingBox{originX,originY,width,height}`, `categories[0].score` and `keypoints`.
  - With no face, fall back to the selfie-mask centroid, `pose_landmarker_lite.task` (5.8 MB), or `efficientdet_lite0` (4.6 MB) person boxes.
- **Frame feed:** `ffmpeg -i in -vf fps=6,scale=480:-2 -f rawvideo -pix_fmt rgba pipe:1`, sent as ImageData. This is faster and more deterministic than seeking a `<video>`.
- **Scene cuts:** `ffmpeg -i in -vf "scdet=threshold=10,metadata=print:file=-" -f null -` (`lavfi.scd.time`). Reset tracking at each cut.
- **Smoothing:**
  1. Target cx = the weighted centre of the largest or most confident face.
  2. Dead-zone ≈ 8% of crop width.
  3. One-Euro filter or a critically damped spring (max pan ≈ 0.5 crop-widths/s).
  4. Clamp to `[0, iw-cw]`.
  5. Ramer–Douglas–Peucker simplification into keyframes.
  - Crop width = `ih*9/16` for 9:16.
- **Output:** position and scale keyframes on the clip transform. Alternatives are `sendcmd=f=cmds.txt,crop=w=405:h=720:x=0:y=0,scale=1080:1920` with lines like `0.5 crop x 100;` (verified), or `crop=x='clip(100+300*t,0,iw-ow)'` (verified).
- **No models:** centre crop, plus `cropdetect` to remove letterboxing.

### 11.10 Frame interpolation (smooth slow-mo)
- **Optical-flow quality (minterpolate):** `minterpolate=fps=60:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1:scd=fdiff:scd_threshold=10`. For slow-mo: `setpts=2*PTS,minterpolate=fps=<orig fps>…`.
  - **Measured:** ~2 output fps at 1080p (30 → 60 frames took 30.6 s) and ~4 fps at 720p.
  - It is single-threaded, so use it only as a background "render smooth slow-mo" job into a cached intermediate (x264 `-crf 16` or FFV1), with progress and cancel.
- **Fast modes:**
  - `minterpolate=mi_mode=blend`: 0.2 s for 60 frames at 720p.
  - `framerate=fps=60`: 0.06 s.
  - Use these for preview and as the "Frame blending" option.
- **RIFE plugin:** `rife-ncnn-vulkan` (MIT, Vulkan; works on the 3060 through the NVIDIA ICD).
  - Builds: nihui release 20221029 ubuntu.zip (431 MB); TNTwise fork 20250112 ubuntu.zip (826 MB, rife-v4.x models).
  - Flow: extract frames → `rife-ncnn-vulkan -i in_frames -o out_frames -m rife-v4.6 -n <target_count> -g 0` → reassemble.
  - Treat any downloaded binary as untrusted until its checksum is verified.
- **UI mapping:** "Optical flow" = minterpolate mci (or RIFE); "Frame blend" = framerate; "None" = duplicate frames.

### 11.11 MVP summary

| Feature | MVP engine | Ships in app | Download | Fallback |
|---|---|---|---|---|
| Captions | whisper-cli + Silero VAD, -ojf | CPU whisper-cli (10 MB), VAD 0.9 MB | small-q5_1 190 MB / turbo-q5_0 574 MB | transformers.js; SRT import |
| TTS | sherpa-onnx-node + Piper voices | espeak-ng data / ffmpeg flite | ~60 MB per voice | espeak-ng CLI → flite |
| BG removal | MediaPipe selfie segmenter (GPU texture) | 250 KB model + 14.7 MB wasm | MODNet 13 MB | chroma key |
| Silence cut | silencedetect + margins (+ whisper gaps) | — | — | — |
| Beats | web-audio-beat-detector + JS spectral flux | — | — | aubio CLI |
| Denoise / loudness | arnndn(sh) / afftdn; two-pass loudnorm | rnnn files | — | afftdn |
| Voice FX | rubberband/afftfilt/aecho/chorus; WebAudio + signalsmith preview | — | — | asetrate+atempo |
| Stabilize | vidstab 2-pass (+unsharp) | — | — | deshake |
| Auto reframe | FaceDetector + scdet + One-Euro → keyframes | 230 KB | full-range 1 MB | centre crop |
| Slow-mo | minterpolate mci background render | — | RIFE plugin | framerate blend |

---

## 12. WebGL2 effects catalog (GLSL ES 3.00)

This catalog is the implementer reference for `shared/render/gl/shaders/*`. The code is kept verbatim from the research pass.

### 12.0 Research basis and licenses
- **gl-transitions** (github.com/gl-transitions/gl-transitions):
  - The repo is MIT, "Copyright (c) 2017-present gl-transitions contributors".
  - Per-file headers in `transitions/*.glsl` (from the downloaded tarball): **261 files are MIT**, `StereoViewer.glsl` is BSD-2-Clause and `InvertedPageCurl.glsl` is BSD-3-Clause.
  - To ship an MIT transition, keep its author/license header and the repo LICENSE in `THIRD_PARTY_NOTICES`. The two BSD files also need their notice reproduced.
  - **API:** each file defines `vec4 transition(vec2 uv)` using `getFromColor(uv)`, `getToColor(uv)`, `progress` (0..1) and optionally `ratio` (w/h). Files must not define `main()` or `precision`, and must not use `gl_FragCoord`. The files are GLSL ES 1.00.
  - About 263 files in all. Highlights: Fade, FadeColor, FadeGrayscale, FlashFade, Directional, DirectionalEased, DirectionalWipe, DirectionalWarp, CircleOpen, CircleIris, SimpleZoom, SimpleZoomOut, ZoomInOut, CrossZoom, DreamyZoom, RotateScaleFade, Swirl, DefocusBlur (there is no LinearBlur; use DefocusBlur or WhipPan), GlitchMemories, GlitchDisplace, GlitchBands, Pixelize, Cube, InsideCube, BurnThrough, FilmBurn, Ripple, WhipPan, HeartWipe, StarWipe, Kaleidoscope, DoomMelt, VhsTracking, TvStatic, CameraShake, ClockWipe, Slides, Swap.
- **OBS chroma key** (`plugins/obs-filters/data/chroma_key_filter_v2.effect`) is **GPL-2.0, so do not copy it.** We use only its method:
  - box-filtered CbCr distance;
  - then `pow(sat((d-sim)/smooth),1.5)`;
  - then spill.

  OBS's defaults are similarity/1000, smoothness/1000 and spill/1000. Section 12.7 is an independent BT.709 implementation.
- **W3C Compositing & Blending Level 1** is the source of the blend formulas.
- **Code we borrow or write:**
  - Heart SDF: from gl-transitions `HeartWipe.glsl` (MIT).
  - Star SDF: original code, no license burden.
  - Hash without Sine (Dave Hoskins): MIT.
  - Zoom-blur weights: from glfx.js (MIT), via CrossZoom.
- **Easing:** the standard Penner/easings.net formulas, reimplemented here. easings.net's site code is GPL, so do not copy its source; the formulas themselves are fine.
- **Shadertoy:** do not copy code from it. Its default license is CC BY-NC-SA 3.0, which is not compatible with a product.
- **CapCut taxonomy** (we use our own names):
  - Effect groups: Basic, Party, Retro (Retro Film, VHS, Film Grain), Light (Light Leak/Flare), Dreamy (Dreamy Glow, Soft Focus), Comic, Blur (Motion Blur), Glitch, RGB Split, Zoom Shake, Distort, Color Grading, AI Effects.
  - Transition groups: glitch/digital distortion, cinematic fade and zoom, smooth swipe/motion, blur (Left/Right/Vertical Blur), Black Fade, White Flash, Superimpose, Comic Cut.

### 12.1 Pipeline conventions (read first)

**Vertex shader:** one fullscreen triangle with no buffers (the default VAO is fine). Draw it with `gl.drawArrays(gl.TRIANGLES,0,3)`.
```glsl
#version 300 es
out vec2 vUv;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv=p; gl_Position=vec4(p*2.0-1.0,0.0,1.0); }
```

**Common fragment header**, assumed by every snippet below:
```glsl
#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uRes; uniform float uTime; uniform float uAmt; // uAmt = intensity 0..1
const vec3 LUMA=vec3(0.2126,0.7152,0.0722);
float luma(vec3 c){return dot(c,LUMA);}
float hash11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}            // Hoskins, MIT
float hash12(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float n1(float x){float i=floor(x),f=fract(x);return mix(hash11(i),hash11(i+1.0),f*f*(3.0-2.0*f));} // 1D value noise
vec2 mirrorRepeat(vec2 v){vec2 m=mod(v,2.0);return mix(m,2.0-m,step(1.0,m));}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}  // column-major: rotates +a
float ASP(){return uRes.x/uRes.y;}
```

**Texture orientation:**
- Upload video with `UNPACK_FLIP_Y_WEBGL=true`, so uv (0,0) is bottom-left with y up, matching gl-transitions.
- Sources are an `HTMLVideoElement`, or a WebCodecs `VideoFrame` passed to `texImage2D`.
- Use `CLAMP_TO_EDGE` with `LINEAR` filtering.

**Alpha and color space:**
- Intermediate FBOs are premultiplied RGBA8, or RGBA16F when `EXT_color_buffer_float` is available. Use 16F for blur and bloom chains.
- Un-premultiply before colour math, then re-premultiply.
- Colour adjustments work on display-referred sRGB, as CapCut does. Exposure and white balance go to linear and back with:
  - `toLin(c)=mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c))`
  - `toSrgb(c)=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c))`

**Render graph per frame:**
1. For each clip, decode into a texture.
2. Colour adjust/filter (the uber shader, or a baked 3D LUT).
3. Clip effect chain: ping-pong FBOs, one program per effect, with the uniform interface `{uTex,uRes,uTime,uAmt,...}`.
4. Chroma key, then mask.
5. Transform the quad (mat3 for position/scale/rotation/anchor) into a canvas-sized clip FBO.
6. Blend into the accumulator, ping-ponging for modes that fixed-function blending cannot do.

- **Transitions** combine two canvas-sized clip FBOs (A = outgoing, B = incoming). Pre-render each clip letterboxed to canvas size, because the transition samples both at the same uv.
- **Effect tracks** are adjustment layers: they run their shader on the accumulator texture, which holds everything below them.

**Export parity:** render the same WebGL graph offscreen at export resolution and pipe the result to ffmpeg. (The research pass said RGBA; SPEC.md converts to YUV420 in a final shader pass instead.) Translating effects into ffmpeg filters (eq, xfade, lut3d) will not match exactly.

**Resolution independence:** express effect sizes as fractions of frame height, not pixels. Grain cells use `vUv*1080.0`, so grain looks the same in a preview and at 4K.

**Time:** `uTime` is clip-local seconds. Frame-quantized randomness uses `floor(uTime*fps)`, so a scrubbed frame always matches the exported frame. **Never use wall-clock time.**

**Spec trap:** GLSL `smoothstep(e0,e1,x)` is undefined when `e0>=e1`, and gl-transitions does this in FadeColor and elsewhere. When porting, rewrite `smoothstep(a,b,x)` with a>b as `1.0-smoothstep(b,a,x)`.

### 12.2 Color adjust uber shader ("Adjust" panel)
UI slider ranges (−100..100) map to the values below. Processing order:

1. Sharpen
2. Exposure and white balance (linear)
3. Brightness
4. Contrast
5. Highlights/shadows
6. Lift/gamma/gain
7. Hue
8. Saturation/vibrance
9. Mono
10. Split tone
11. Sepia
12. Fade
13. Vignette
14. Grain

```glsl
uniform float uExposure;  // EV -2..2
uniform float uBrightness;// -1..1 (gamma-style)
uniform float uContrast;  // -1..1
uniform float uSaturation;// 0..2 (1 = neutral)
uniform float uVibrance;  // -1..1
uniform float uTemp,uTint;// -1..1
uniform float uHue;       // degrees -180..180
uniform float uHighlights,uShadows; // -1..1
uniform vec3 uLift,uGamma,uGain;    // 0 / 1 / 1 neutral
uniform float uMono, uSepia;        // 0..1
uniform vec3 uSplitSh,uSplitHi; uniform float uSplitAmt,uSplitBal; // tone colors, 0..1, -1..1
uniform float uFade;      // 0..1
uniform float uVignette;  // -1..1 (neg = white)
uniform float uVigSoft;   // 0.1..1
uniform float uSharpen;   // 0..1
uniform float uGrain;     // 0..1
vec3 toLin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 toSrgb(vec3 c){return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
vec3 hueRot(vec3 c,float a){const vec3 k=vec3(0.57735);float ca=cos(a);return c*ca+cross(k,c)*sin(a)+k*dot(k,c)*(1.0-ca);} // Rodrigues about gray axis
void main(){
  vec4 s=texture(uTex,vUv); vec3 c=s.a>0.0?s.rgb/s.a:vec3(0);
  vec2 px=1.0/uRes;
  if(uSharpen>0.0){ // unsharp via 4-neighbour Laplacian
    vec3 n=texture(uTex,vUv+vec2(0,px.y)).rgb+texture(uTex,vUv-vec2(0,px.y)).rgb+texture(uTex,vUv+vec2(px.x,0)).rgb+texture(uTex,vUv-vec2(px.x,0)).rgb;
    c=clamp(c+uSharpen*0.6*(4.0*c-n),0.0,1.0);}
  vec3 l=toLin(c)*exp2(uExposure);
  vec3 wb=vec3(1.0+0.25*uTemp+0.1*uTint, 1.0-0.2*uTint, 1.0-0.25*uTemp+0.1*uTint);
  l*=wb/dot(wb,LUMA);                       // luminance-preserving WB gains
  c=toSrgb(max(l,0.0));
  c=pow(max(c,0.0),vec3(exp2(-uBrightness)));          // +1 => gamma 0.5
  c=(c-0.5)*(1.0+uContrast)+0.5;
  float L=luma(c);
  float sw=1.0-smoothstep(0.0,0.5,L), hw=smoothstep(0.5,1.0,L);
  c+=0.3*(uShadows*sw+uHighlights*hw);
  c=uGain*(c+uLift*(1.0-c)); c=pow(max(c,0.0),1.0/uGamma);
  c=hueRot(c,radians(uHue));
  L=luma(c); float sat=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
  c=mix(vec3(L),c,uSaturation*(1.0+uVibrance*(1.0-sat)));
  c=mix(c,vec3(luma(c)),uMono);
  L=luma(c); float piv=0.5+0.25*uSplitBal;
  c+=uSplitAmt*((uSplitSh-luma(uSplitSh))*(1.0-smoothstep(0.0,piv,L))+(uSplitHi-luma(uSplitHi))*smoothstep(piv,1.0,L));
  vec3 sep=mat3(.393,.349,.272, .769,.686,.534, .189,.168,.131)*c; c=mix(c,sep,uSepia);
  c=uFade*vec3(0.22)+c*(1.0-uFade*0.3);    // lift blacks, slightly dim whites
  vec2 d=(vUv-0.5)*vec2(ASP(),1.0); float r=length(d)/length(vec2(ASP(),1.0)*0.5); // 0 center..1 corner
  float v=smoothstep(1.0-uVigSoft,1.0+0.2*uVigSoft,r*1.15);
  c=uVignette>=0.0?c*(1.0-uVignette*v):mix(c,vec3(1.0),-uVignette*v);
  float g=hash12(floor(vUv*vec2(1080.0*ASP(),1080.0))+floor(uTime*24.0)*vec2(37.0,17.0))-0.5;
  c+=g*uGrain*0.25*(1.0-0.6*abs(2.0*luma(c)-1.0)); // grain strongest in midtones
  c=clamp(c,0.0,1.0); o=vec4(c*s.a,s.a);
}
```

**3D LUT baking (recommended):**
- Port the same maths to TypeScript as the single source of truth.
- Bake a 33³ LUT per preset into a `sampler3D` (RGB8/RGBA16F), and look it up with `texture(uLut, c*(32.0/33.0)+0.5/33.0)`.
- The same LUT can be written as `.cube` for import/export, which ffmpeg `lut3d` reads.
- Spatial terms (sharpen, vignette, grain) stay as shader passes.
- Filter intensity (0..100%) is `mix(original, lutColor, k)`, or a lerp of each parameter from neutral.

### 12.3 Named filter presets (parameters for the uber shader)
**Key for the parameter lists:**
- `exp` exposure, `bri` brightness, `con` contrast
- `sat` saturation (1 = neutral), `vib` vibrance
- `tmp` temperature, `tnt` tint, `hue` hue (degrees)
- `hl` / `sh` highlights / shadows
- `fade`, `vig` vignette, `grn` grain, `mono`, `sep` sepia
- `split` = shadow RGB / highlight RGB @ split amount

Unlisted parameters are neutral.

LinCut naming: brand-like names from the research list are renamed. "Polaroid" → **Instant**, "Lomo" → **Toy Cam**, "Kyoto" → **Soft Cyan**.

| # | Name | Parameters |
|---|------|------------|
| 1 | Vivid | con .15, sat 1.35, vib .3 |
| 2 | Warm | tmp .35, tnt .05, sat 1.05 |
| 3 | Cool | tmp -.35, tnt -.03, hl .05 |
| 4 | B&W | mono 1, con .12 |
| 5 | Noir | mono 1, con .45, sh -.25, hl .1, vig .5, grn .15 |
| 6 | Sepia | sep 1, con .05, fade .1, vig .2 |
| 7 | Vintage | tmp .2, sat .75, con -.1, fade .35, split (.2,.35,.45)/(1,.85,.6)@.3, vig .3, grn .2 |
| 8 | Retro | tmp .25, tnt .1, hue -5, sat .85, con .1, fade .2, split (.55,.35,.6)/(1,.85,.6)@.3, grn .25 |
| 9 | Film | con .12, sat .9, tmp .1, sh .1, fade .12, split (0,.45,.5)/(1,.75,.5)@.2, grn .2 |
| 10 | Fade (Matte) | fade .5, con -.15, sat .85 |
| 11 | Pastel | bri .25, con -.25, sat .7, fade .25, tnt .1, hl -.1 |
| 12 | Cinematic teal-orange | con .2, sat 1.1, hl -.15, split (0,.5,.6)/(1,.6,.3)@.45, vig .25 |
| 13 | Cyberpunk | tmp -.3, tnt .45, con .25, sat 1.3, split (0,.6,1)/(1,.2,.8)@.5, vig .2 |
| 14 | Moody | exp -.3, con .2, sat .7, sh -.2, tmp -.1, split (.1,.3,.35)/(1,.9,.8)@.3, vig .35 |
| 15 | Golden Hour | exp .1, tmp .5, tnt .1, sat 1.15, split (.4,.3,.2)/(1,.75,.35)@.3 |
| 16 | Dreamy | bri .2, con -.15, sat 1.05, hl -.1, fade .15, tnt .08, plus Bloom effect at .3 |
| 17 | Fresh | exp .15, sat 1.2, vib .3, tmp .1, con .05 |
| 18 | Arctic | tmp -.5, sat .7, bri .1, hl .1, fade .1 |
| 19 | Forest | tnt -.2, sat 1.1, con .1, split (.1,.4,.2)/(1,.95,.7)@.3 |
| 20 | Instant (was "Polaroid") | tmp .15, con -.05, fade .2, split (0,.3,.4)/(1,.9,.7)@.25, vig .2 |
| 21 | Toy Cam (was "Lomo") | con .35, sat 1.3, sh -.15, split (0,.3,.6)/(1,.9,.4)@.3, vig .7 |
| 22 | Bleach Bypass | sat .45, con .4, hl -.1; optionally `c=mix(c,overlay(vec3(L),c),.5)` |
| 23 | Blue Hour | exp -.2, tmp -.45, tnt .05, con .15, sat .8 |
| 24 | Sunset | tmp .45, tnt .2, hue -8, sat 1.2, split (.3,.1,.3)/(1,.5,.3)@.3 |
| 25 | Soft Cyan (was "Kyoto") | tmp -.1, tnt -.05, con -.1, sat .8, hl .1, fade .2, split (.2,.5,.5)/(1,.95,.9)@.2 |
| 26 | Y2K | sat 1.25, con .15, tnt .2, split (.3,.2,.5)/(1,.7,1)@.25, grn .1, plus Bloom .2 |
| 27 | Warm Mono | mono 1, fade .3, split (.3,.25,.2)/(1,.9,.75)@.35 (split runs after mono, so it tints the B&W) |

Store each preset as JSON (`{id,name,params,lutUrl?}`). The UI intensity slider lerps every parameter from neutral.

### 12.4 Video effects (single-pass unless noted)

**Gaussian blur (two-pass, separable)**
- Pass 1 uses `uDir=(1,0)` and pass 2 uses `(0,1)`. `uSigma` is in pixels.
- It uses the linear-filtering trick (two taps per fetch).
- Run it on premultiplied textures to avoid dark fringes.
- For sigma > 16, downsample by 2 per octave and scale sigma down to match.
```glsl
uniform vec2 uDir; uniform float uSigma;
void main(){ vec2 st=uDir/uRes; float s=max(uSigma,1e-3); int R=int(ceil(3.0*s));
  vec4 acc=texture(uTex,vUv); float ws=1.0;
  for(int i=1;i<=96;i+=2){ if(i>R) break;
    float w1=exp(-float(i*i)/(2.0*s*s)), w2=exp(-float((i+1)*(i+1))/(2.0*s*s)), w=w1+w2;
    float off=(float(i)*w1+float(i+1)*w2)/w;
    acc+=(texture(uTex,vUv+st*off)+texture(uTex,vUv-st*off))*w; ws+=2.0*w; }
  o=acc/ws; }
```
- Fixed 9-tap equivalent: offsets 0, 1.3846153846, 3.2307692308; weights 0.2270270270, 0.3162162162, 0.0702702703.

**Zoom blur / "Pull in"** (glfx.js weights, MIT)
```glsl
uniform vec2 uCenter; uniform float uStrength; // 0..0.6
void main(){ vec2 toC=uCenter-vUv; float j=hash12(gl_FragCoord.xy); vec4 a=vec4(0); float t=0.0;
  for(int i=0;i<32;i++){ float p=(float(i)+j)/32.0, w=4.0*(p-p*p); a+=texture(uTex,vUv+toC*p*uStrength)*w; t+=w; } o=a/t; }
```
- **Motion blur (directional):** the same loop, sampling `vUv+uDir*(p-0.5)*uLen`.

**RGB split / chromatic aberration**
```glsl
uniform vec2 uOffset; uniform float uRadial; // offset in uv (~0.01*uAmt); radial 0..1
void main(){ vec2 off=mix(uOffset,(vUv-0.5)*length(uOffset)*2.0,uRadial); vec4 c=texture(uTex,vUv);
  o=vec4(texture(uTex,vUv+off).r,c.g,texture(uTex,vUv-off).b,c.a); }
```
- To animate it, multiply: `uOffset*=n1(uTime*6.)`.

**Glitch:** band displacement, block dropout, channel split and scanlines.
```glsl
void main(){ float fr=floor(uTime*15.0); vec2 uv=vUv;
  float b=floor(uv.y*mix(6.0,30.0,hash11(fr+3.1))); float r=hash12(vec2(b,fr));
  float on=step(1.0-0.35*uAmt,r); uv.x+=on*(hash12(vec2(fr,b+7.0))-0.5)*0.2*uAmt;
  vec2 blk=floor(vUv*vec2(16.0,9.0)); float bo=step(1.0-0.08*uAmt,hash12(blk+fr));
  uv+=bo*(vec2(hash12(blk*1.3+fr),hash12(blk*2.1+fr))-0.5)*0.1;
  float ca=(0.004+0.02*on)*uAmt; vec4 c=texture(uTex,uv);
  c.r=texture(uTex,uv+vec2(ca,0)).r; c.b=texture(uTex,uv-vec2(ca,0)).b;
  c.rgb=mix(c.rgb,1.0-c.rgb,bo*step(0.5,hash12(blk+fr+9.0)));
  c.rgb*=0.95+0.05*sin(vUv.y*uRes.y*3.14159); o=c; }
```

**VHS:** wobble, a rolling tracking band, chroma bleed (YIQ), noise and scanlines.
```glsl
vec3 rgb2yiq(vec3 c){return mat3(.299,.596,.211, .587,-.274,-.523, .114,-.322,.312)*c;}
vec3 yiq2rgb(vec3 c){return mat3(1.,1.,1., .956,-.272,-1.106, .621,-.647,1.703)*c;}
void main(){ vec2 uv=vUv; float t=uTime, ln=floor(uv.y*480.0);
  uv.x+=(n1(uv.y*40.0+t*8.0)-0.5)*0.003*uAmt+(hash12(vec2(ln,floor(t*30.)))-0.5)*0.0015*uAmt;
  float band=(1.0-smoothstep(0.0,0.04,abs(uv.y-(1.0-fract(t*0.12)))))*uAmt;
  uv.x+=band*(hash12(vec2(ln,t))-0.5)*0.03;
  vec3 yiq=rgb2yiq(texture(uTex,uv).rgb); vec2 iq=vec2(0);
  for(int k=0;k<8;k++) iq+=rgb2yiq(texture(uTex,uv-vec2((float(k)+2.0)*1.5/uRes.x*uAmt,0)).rgb).yz; // smeared, delayed chroma
  yiq.yz=mix(yiq.yz,iq/8.0,uAmt); vec3 c=yiq2rgb(yiq);
  c+=band*hash12(uv*uRes+t)*0.5+(hash12(uv*uRes+fract(t)*100.)-0.5)*0.08*uAmt;
  c*=mix(1.0,0.9+0.1*sin(uv.y*uRes.y*1.5),uAmt); c*=1.0-0.4*uAmt*dot(vUv-0.5,vUv-0.5)*2.0;
  o=vec4(c,1.0); }
```

**Shake / Zoom-shake:** a time-driven uv offset, with overscan so the edges never show. It is better implemented as noise on the layer transform; this is the in-shader version:
```glsl
uniform float uFreq; // Hz ~8
void main(){ float t=uTime*uFreq; vec2 off=vec2(n1(t),n1(t+31.7))-0.5; float ang=(n1(t+77.)-0.5)*0.05*uAmt;
  vec2 p=(vUv-0.5)*vec2(ASP(),1.0); p=rot(ang)*p/(1.0+0.1*uAmt); p+=off*0.06*uAmt*vec2(ASP(),1.0);
  o=texture(uTex,p/vec2(ASP(),1.0)+0.5); }
```

**Pixelate:** `vec2 cell=uSize/uRes; o=texture(uTex,(floor(vUv/cell)+0.5)*cell);`, where `uSize` is the block size in px.

**Mirror:**
- Horizontal: `uv.x=0.5-abs(uv.x-0.5)` (the left half mirrored to the right).
- Vertical: the same on y.
- Quad: both axes.

**Kaleidoscope**
```glsl
uniform float uSegments,uAngle;
void main(){ vec2 p=(vUv-0.5)*vec2(ASP(),1.0); float r=length(p),a=atan(p.y,p.x)+uAngle,seg=6.2831853/uSegments;
  a=mod(a,seg); a=abs(a-0.5*seg); p=r*vec2(cos(a),sin(a)); o=texture(uTex,mirrorRepeat(p/vec2(ASP(),1.0)+0.5)); }
```

**Film grain:** the grain term of the uber shader, run standalone. For colour grain, hash each channel separately.

**Light leak** (procedural; screen-blends drifting warm blobs)
```glsl
const vec3 LC[3]=vec3[3](vec3(1.,.45,.1),vec3(1.,.2,.3),vec3(1.,.8,.4));
void main(){ vec3 c=texture(uTex,vUv).rgb, lk=vec3(0);
  for(int i=0;i<3;i++){ float f=float(i); vec2 ce=vec2(.5)+.6*vec2(sin(uTime*.3*(f+1.)+f*2.1),cos(uTime*.23*(f+1.)+f*1.3));
    vec2 d=(vUv-ce)*vec2(ASP(),1.); lk+=LC[i]*exp(-dot(d,d)/(.15+.1*f)); }
  lk*=uAmt; o=vec4(1.0-(1.0-c)*(1.0-clamp(lk,0.,1.)),1.0); }
```
- Light-leak videos (our own footage) overlaid with the Screen blend also work.

**Old film:** gate weave, flicker, sepia, scratches and dust.
```glsl
void main(){ float fr=floor(uTime*24.0); vec2 uv=vUv+(vec2(hash11(fr),hash11(fr+5.))-0.5)*0.004*uAmt;
  vec3 c=texture(uTex,uv).rgb; c=mix(c,vec3(luma(c))*vec3(1.07,.98,.85),.8*uAmt);
  c*=1.0+(hash11(fr+11.)-0.5)*0.15*uAmt;
  for(int i=0;i<4;i++){ float f=float(i); if(hash11(fr*3.7+f*17.)<0.55*uAmt){
    float x=hash11(fr+f*31.)+sin(vUv.y*6.+f)*0.002, w=0.0008+0.0015*hash11(fr+f*7.);
    float ln=(1.0-smoothstep(0.0,w,abs(vUv.x-x)))*(0.5+0.5*n1(vUv.y*20.+fr)); c=mix(c,vec3(0.95),ln*0.6); } }
  vec2 g=vUv*vec2(ASP(),1.)*30.0, id=floor(g);
  if(hash12(id+fr*13.1)>1.0-0.02*uAmt){ vec2 cp=id+0.2+0.6*vec2(hash12(id+fr),hash12(id-fr));
    c*=mix(1.0,smoothstep(0.05,0.15+0.2*hash12(id),length(g-cp)),0.9); }
  c+=(hash12(vUv*1080.+fr)-0.5)*0.12*uAmt; c*=1.0-0.6*uAmt*dot(vUv-.5,vUv-.5)*2.; o=vec4(c,1.); }
```

**Flash / strobe**
```glsl
uniform float uRate,uDecay; // flashes per second (BPM/60), decay ~8
float ph=fract(uTime*uRate); float f=exp(-ph*uDecay); // hard strobe: f=step(ph,0.15)
c=mix(c,vec3(1.0),f*uAmt);
```

**Black & white flash** (positive and negative mono alternate, with a flash on each beat)
```glsl
float bt=floor(uTime*uRate), ph=fract(uTime*uRate); vec3 g=vec3(luma(c));
vec3 bw=mod(bt,2.0)>0.5?1.0-g:g; bw=(bw-0.5)*1.6+0.5; c=mix(c,clamp(bw,0.,1.),uAmt); c=mix(c,vec3(1),exp(-ph*10.)*uAmt*0.7);
```

**Edge glow / neon** (Sobel on luma). A soft glow takes 3 passes: edge map → blur → add.
```glsl
uniform float uThresh,uDarken; uniform vec3 uColor; uniform float uCycle; // cycle 0 = fixed color
float Lx(vec2 o2){return luma(texture(uTex,vUv+o2/uRes).rgb);}
void main(){ float gx=-Lx(vec2(-1,-1))-2.*Lx(vec2(-1,0))-Lx(vec2(-1,1))+Lx(vec2(1,-1))+2.*Lx(vec2(1,0))+Lx(vec2(1,1));
  float gy=-Lx(vec2(-1,-1))-2.*Lx(vec2(0,-1))-Lx(vec2(1,-1))+Lx(vec2(-1,1))+2.*Lx(vec2(0,1))+Lx(vec2(1,1));
  float e=smoothstep(uThresh,uThresh+0.3,length(vec2(gx,gy)));
  vec3 col=mix(uColor,0.5+0.5*cos(6.2831*(uTime*0.2+vUv.x+vec3(0,.33,.67))),uCycle);
  vec3 c=texture(uTex,vUv).rgb; o=vec4(c*(1.0-uDarken*uAmt)+e*col*uAmt*2.0,1.0); }
```

**Bloom / Dreamy glow** (3 passes):
1. Threshold: `max(c-uThr,0.)/(1.-uThr)`.
2. Downsample to half size and Gaussian-blur (sigma ≈ 0.02·H).
3. Composite: `c + bloom*uAmt`, or the screen variant `1-(1-c)(1-b)`.

**Fisheye / bulge** (`uStrength` −1..1: positive bulges, negative pinches)
```glsl
vec2 p=(vUv-0.5)*vec2(ASP(),1.); float R=0.5*length(vec2(ASP(),1.)), r=length(p), rn=r/R, k=uStrength;
float rs=k>=0.?pow(rn,1.0+1.5*k):pow(rn,1.0/(1.0-1.5*k)); if(r>0.0) p*=rs*R/r; o=texture(uTex,p/vec2(ASP(),1.)+0.5);
```
- For a true circular fisheye, also zero the output where `rn>1`.

**Swirl**
```glsl
uniform vec2 uCenter; uniform float uRadius,uAngle;
vec2 p=(vUv-uCenter)*vec2(ASP(),1.); float r=length(p); if(r<uRadius){float f=1.-r/uRadius; p=rot(uAngle*f*f*uAmt)*p;}
o=texture(uTex,mirrorRepeat(p/vec2(ASP(),1.)+uCenter));
```

**Wave distortion**
```glsl
uv.x+=sin(uv.y*uFreq*6.2831+uTime*uSpeed)*uAmp; uv.y+=cos(uv.x*uFreq*4.4+uTime*uSpeed*1.3)*uAmp*0.5;
```
- Typical values: amp 0.005..0.03, freq 2..10.

**Color invert:** `c=mix(c,1.0-c,uAmt)`, keeping alpha.

**Vignette pulse:** feed `amt=uAmt*(0.5+0.5*sin(6.2831*uTime*uRate))` into the vignette formula from §12.2. Optional tint: `c=mix(c,c*uTint,v*amt)`.

**Heartbeat zoom** (a "lub-dub" double pulse per beat)
```glsl
uniform float uBpm;
float ph=fract(uTime*uBpm/60.0); float beat=exp(-pow((ph-0.08)/0.045,2.))+0.6*exp(-pow((ph-0.28)/0.045,2.));
vec2 uv=(vUv-0.5)/(1.0+0.08*uAmt*beat)+0.5; vec3 c=texture(uTex,uv).rgb;
float v=smoothstep(0.3,0.9,length((vUv-0.5)*vec2(ASP(),1.))); c=mix(c,c*vec3(1.,.55,.55),v*beat*uAmt*0.6);
```

**Also cheap to add:**
- Posterize: `floor(c*n)/n`.
- Duotone: `mix(colA,colB,luma)`.
- Halftone, hexagon mosaic, rain, snow and sparkle (Party).

### 12.5 Blend modes (W3C Compositing L1)
**Notation:** b = backdrop, s = source (straight alpha).

**Formulas:**
- Blend step: `Cs' = (1-ab)*Cs + ab*B(Cb,Cs)`.
- Source-over (premultiplied): `co = as*Cs' + (1-as)*ab*Cb`, `ao = as + ab*(1-as)`.
- Source alpha: `as = layerAlpha*opacity*mask`.

**Implementation:** ping-pong two accumulator FBOs. The blend shader reads `uDst` (the accumulator) and `uSrc` (the layer) and writes the other FBO, because a texture cannot be read and written at once.

```glsl
vec3 bMultiply(vec3 b,vec3 s){return b*s;}
vec3 bScreen(vec3 b,vec3 s){return b+s-b*s;}
vec3 bHard(vec3 b,vec3 s){return mix(b*2.0*s,bScreen(b,2.0*s-1.0),step(0.5,s));}
vec3 bOverlay(vec3 b,vec3 s){return bHard(s,b);}
vec3 bDarken(vec3 b,vec3 s){return min(b,s);}  vec3 bLighten(vec3 b,vec3 s){return max(b,s);}
float dodge(float b,float s){return b<=0.0?0.0:(s>=1.0?1.0:min(1.0,b/(1.0-s)));}
float burn(float b,float s){return b>=1.0?1.0:(s<=0.0?0.0:1.0-min(1.0,(1.0-b)/s));}
float softL(float b,float s){float D=b<=0.25?((16.0*b-12.0)*b+4.0)*b:sqrt(b);return s<=0.5?b-(1.0-2.0*s)*b*(1.0-b):b+(2.0*s-1.0)*(D-b);}
vec3 bDodge(vec3 b,vec3 s){return vec3(dodge(b.r,s.r),dodge(b.g,s.g),dodge(b.b,s.b));}
vec3 bBurn(vec3 b,vec3 s){return vec3(burn(b.r,s.r),burn(b.g,s.g),burn(b.b,s.b));}
vec3 bSoft(vec3 b,vec3 s){return vec3(softL(b.r,s.r),softL(b.g,s.g),softL(b.b,s.b));}
vec3 bDiff(vec3 b,vec3 s){return abs(b-s);}  vec3 bExcl(vec3 b,vec3 s){return b+s-2.0*b*s;}
vec3 bAdd(vec3 b,vec3 s){return min(b+s,1.0);}  vec3 bSub(vec3 b,vec3 s){return max(b-s,0.0);}
// non-separable (hue/saturation/color/luminosity)
float Lm(vec3 c){return dot(c,vec3(.3,.59,.11));}
vec3 clipC(vec3 c){float l=Lm(c),n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b));
  if(n<0.0)c=l+(c-l)*l/(l-n); if(x>1.0)c=l+(c-l)*(1.0-l)/(x-l); return c;}
vec3 setLum(vec3 c,float l){return clipC(c+(l-Lm(c)));}
float Sat(vec3 c){return max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));}
vec3 setSat(vec3 c,float s){float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b));return mx>mn?(c-mn)*s/(mx-mn):vec3(0);} // equivalent to W3C min/mid/max form
vec3 bHue(vec3 b,vec3 s){return setLum(setSat(s,Sat(b)),Lm(b));}
vec3 bSatM(vec3 b,vec3 s){return setLum(setSat(b,Sat(s)),Lm(b));}
vec3 bColor(vec3 b,vec3 s){return setLum(s,Lm(b));}  vec3 bLum(vec3 b,vec3 s){return setLum(b,Lm(s));}
```
- **Linear burn** is not in the W3C list, but CapCut has it: `vec3 bLinBurn(vec3 b,vec3 s){return max(b+s-1.0,0.0);}` (this matches `bSub`'s style).

**Fixed-function fast paths** (premultiplied source, no ping-pong):

| Mode | GL state |
|---|---|
| Normal | `blendFunc(ONE, ONE_MINUS_SRC_ALPHA)` |
| Add | `(ONE, ONE)` |
| Multiply | `(DST_COLOR, ONE_MINUS_SRC_ALPHA)` |
| Screen | `(ONE, ONE_MINUS_SRC_COLOR)` |
| Darken / Lighten | `blendEquation(MIN/MAX)`; exact only for opaque layers |

### 12.6 Masks (SDF-based, feather in pixels, invert)
- Work in layer pixel space, rotated into mask space.
- Output alpha: `m = 1 - smoothstep(-F/2, F/2, d)`; `if(invert) m = 1-m`; then `o = tex*m` (premultiplied).

```glsl
uniform vec2 uLayerRes,uC,uSize; uniform float uRot,uFeather,uRound; uniform int uType,uInvert;
float sdRoundRect(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return min(max(q.x,q.y),0.0)+length(max(q,0.0))-r;}
float sdEllipse(vec2 p,vec2 r){float k0=length(p/r),k1=length(p/(r*r));return k1>0.0?k0*(k0-1.0)/k1:-min(r.x,r.y);} // close-to-edge approx
float dot2(vec2 v){return dot(v,v);}
float sdHeart(vec2 p){p.x=abs(p.x); if(p.x+p.y>1.0) return sqrt(dot2(p-vec2(.25,.75)))-0.35355339; // from gl-transitions HeartWipe (MIT)
  return sqrt(min(dot2(p-vec2(0,1)),dot2(p-0.5*max(p.x+p.y,0.0))))*sign(p.x-p.y);}  // tip (0,0), notch (0,1), center ~(0,.55)
float sdStar(vec2 p,float r,float n,float inner){ // original: n points, inner radius ratio (~0.45)
  float seg=6.2831853/n, b=mod(atan(p.y,p.x)+0.5*seg,seg)-0.5*seg; vec2 q=length(p)*vec2(cos(b),abs(sin(b)));
  vec2 T=vec2(r,0), V=inner*r*vec2(cos(0.5*seg),sin(0.5*seg)), e=V-T, w=q-T;
  float h=clamp(dot(w,e)/dot(e,e),0.,1.); return -sign(e.x*w.y-e.y*w.x)*length(w-e*h);}
void main(){ vec2 p=rot(-uRot)*(vUv*uLayerRes-uC); float d;
  if(uType==0) d=p.y;                                   // linear: visible below the line (normal = rotated +Y)
  else if(uType==1) d=abs(p.y)-uSize.y;                 // mirror: band of half-width uSize.y
  else if(uType==2) d=sdEllipse(p,uSize);               // circle/ellipse (radii)
  else if(uType==3) d=sdRoundRect(p,uSize,uRound*min(uSize.x,uSize.y)); // rectangle, uRound 0..1
  else if(uType==4){ float s=2.0*uSize.y/1.104; d=sdHeart(vec2(p.x*uSize.y/uSize.x,p.y)/s+vec2(0,.55))*s; }
  else { d=sdStar(vec2(p.x*uSize.y/uSize.x,p.y),uSize.y,5.0,0.45); }  // rotate star by +PI/2 via uRot so a tip points up
  float m=1.0-smoothstep(-0.5*uFeather,0.5*uFeather,d); if(uInvert==1) m=1.0-m;
  o=texture(uTex,vUv)*m; }
```
- Non-uniform scaling of an SDF (heart, star) is approximate, which is fine for feathering.
- The UI gizmos edit centre, size, rotation, feather and round-corner values.

### 12.7 Chroma key (YCbCr, own implementation)
- **UI defaults** (UI 0..100 maps linearly to 0..0.5): similarity ≈ 0.15, smoothness ≈ 0.08, spill ≈ 0.12. Tune them against real footage.
- **Key colour:** the CPU computes the key CbCr from the eyedropper colour with the same formula. Pure green is (−0.385, −0.454).

```glsl
uniform vec2 uKey; uniform float uSim,uSmooth,uSpill;
vec2 cbcr(vec3 c){float y=dot(c,LUMA);return vec2((c.b-y)/1.8556,(c.r-y)/1.5748);}   // BT.709 full range, range ±0.5
float kd(vec2 uv){return distance(cbcr(texture(uTex,uv).rgb),uKey);}
void main(){ vec4 s=texture(uTex,vUv); vec3 rgb=s.a>0.?s.rgb/s.a:vec3(0); vec2 px=1.0/uRes;
  float d=(kd(vUv)+2.0*(kd(vUv+vec2(px.x,0))+kd(vUv-vec2(px.x,0))+kd(vUv+vec2(0,px.y))+kd(vUv-vec2(0,px.y))))/9.0; // edge denoise
  float base=d-uSim;
  float a=pow(clamp(base/max(uSmooth,1e-4),0.,1.),1.5);
  float sp=1.0-pow(clamp(base/max(uSpill,1e-4),0.,1.),1.5);     // 1 near key colour
  // luma-preserving despill: remove chroma component along the key direction
  float Y=dot(rgb,LUMA); vec2 cc=cbcr(rgb), k=normalize(uKey); float pr=max(dot(cc,k),0.0); cc-=k*pr*sp;
  float R=Y+1.5748*cc.y, B=Y+1.8556*cc.x, G=(Y-0.2126*R-0.0722*B)/0.7152;
  float A=s.a*a; o=vec4(clamp(vec3(R,G,B),0.,1.)*A,A); }
```
- **Optional matte tools:**
  - Choke/erode: the min alpha of a 3×3 neighbourhood, in a second pass.
  - Edge blur on alpha.
  - A garbage mask (§12.6) multiplied in.
- **Auto key:** pick the most frequent saturated CbCr bin from the first frame.

### 12.8 Transitions (texA = from, texB = to, progress)
**GLSL ES 3.00 adapter for gl-transitions files.** Paste the transition body in and keep its uniforms.
```glsl
#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uFrom,uTo; uniform float progress, ratio;
vec4 getFromColor(vec2 uv){return texture(uFrom,uv);}  vec4 getToColor(vec2 uv){return texture(uTo,uv);}
/* ---- transition body here ---- */
void main(){ o=transition(vUv); }
```
- Bool uniforms are set with `uniform1i`.
- Parse the `// = default` comments to generate the parameter UI.
- Apply the user easing to progress on the CPU: `progress = ease(rawT)`.
- The default duration is 0.5 s, with the overlap centred on the cut (CapCut style).

**Transition list (name → recommended implementation)**

- **Dissolve:** `mix(A,B,p)`.

- **Fade through black/white:** gl-transitions FadeColor (MIT), with its reversed smoothstep fixed as in §12.1. A simpler version:
  ```glsl
  vec4 C=uColor; o = p<0.5 ? mix(A(uv),C,p*2.0) : mix(C,B(uv),p*2.0-1.0);
  ```

- **Slide L/R/U/D:** B slides over a static A. `dir` is the direction of motion; (−1,0) enters from the right.
  ```glsl
  vec2 ub=vUv+dir*(1.0-p); float inB=step(0.,ub.x)*step(ub.x,1.)*step(0.,ub.y)*step(ub.y,1.); o=mix(texture(uFrom,vUv),texture(uTo,ub),inB);
  ```

- **Push:** A moves too.
  - `ua=vUv-dir*p`, and the result is `mix(A(ua), B(ub), inB)`.
  - gl-transitions `Directional` (MIT) is the equivalent one-liner: `p=uv+progress*sign(direction); f=fract(p); mix(B(f),A(f),inside(p))`.
  - For a blurred swipe, use `WhipPan` (MIT; 24 jittered samples along the motion).

- **Wipe (any direction, soft edge):** DirectionalWipe (MIT).
  ```glsl
  vec2 v=normalize(direction); v/=abs(v.x)+abs(v.y); float d=v.x*.5+v.y*.5;
  float m=(1.-step(progress,0.))*(1.-smoothstep(-smoothness,0.,v.x*uv.x+v.y*uv.y-(d-.5+progress*(1.+smoothness))));
  return mix(A(uv),B(uv),m);
  ```
  - Simple left→right form: `edge=p*(1+s); m=1-smoothstep(edge-s,edge,uv.x)`.
  - Clock wipe: `m=step(fract(atan(q.x,q.y)/6.2832+0.5),p)`.

- **Circle open/close:** CircleOpen (MIT).
  ```glsl
  float x=opening?p:1.-p; float m=smoothstep(-sm,0.,1.41421356*distance(vec2(.5),uv)-x*(1.+sm)); mix(A,B,opening?1.-m:m)
  ```
  - For a true circle on 16:9, scale by `(uv-.5)*vec2(ratio,1)` and normalize by the half-diagonal.

- **Zoom in:** SimpleZoom (MIT), with q=0.8.
  - `zoom(uv,a)=.5+(uv-.5)*(1.-a)`.
  - `mix(A(zoom(uv,smoothstep(0.,q,p))),B(uv),smoothstep(q-.2,1.,p))`.

- **Zoom out:** SimpleZoomOut (MIT).

- **Zoom in/out through blur:** ZoomInOut (MIT).
  - `zoomFrom=smoothstep(0,1,2p)` and `zoomTo=smoothstep(0,1,2(1-p))`.
  - `mix(A(zoom(uv,zoomFrom)),B(zoom(uv,zoomTo)),smoothstep(.4,.6,p))`.

- **"Pull in" with motion blur:** CrossZoom (MIT; 40 samples toward a moving centre, with strength sin-eased 0→s→0).

- **Spin:** RotateScaleFade (MIT).
  - Rotate uv by 2π·rotations·p, with `scale=mix(8,1,2|p-.5|)`, backColor outside, and `mix(A,B,p)`.
  - For a spin-blur, average 12 taps over angles `a±spread*k`, as gl-transitions Swirl (MIT) does.

- **Blur dissolve:** DefocusBlur (MIT; a 12-tap Poisson disk with `D=blurSize*(1-|2p-1|)`).
  - Higher quality: pre-blur A and B with the two-pass Gaussian at `sigma = maxSigma*sin(πp)`, then `mix(Ablur,Bblur,smoothstep(.3,.7,p))`.
  - Directional blur ("Left/Right Blur"): the motion-blur loop with `len=sin(πp)*0.2`, plus a push.

- **Glitch:** GlitchMemories (MIT; 16-px block noise, per-channel offsets `dist*(0.2,0.3,0.5)`), or GlitchDisplace (MIT; Voronoi displacement).

- **Pixelize:** Pixelize (MIT). Defaults: squaresMin 20, steps 50.
  ```glsl
  d=min(p,1-p); dist=steps>0?ceil(d*steps)/steps:d; sq=2*dist/vec2(squaresMin); uv'=dist>0?(floor(uv/sq)+.5)*sq:uv; mix(A(uv'),B(uv'),p)
  ```

- **Cube:** Cube (MIT; ray-box with reflection and shading). Params: persp .7, unzoom .3, reflection .4, floating 3, shading .5. InsideCube and SimpleFlip also work as-is.

- **Burn:** BurnThrough (MIT), with burnColor (1,.5,0). FilmBurn (MIT) gives the light-leak burn.
  ```glsl
  n=fbm(uv*4.) (4-octave value noise); e=p*1.05-.05; l=smoothstep(e,e+.05,n); edge=(1-l)*l*5; mix(B,A,l)+vec4(burnColor,0)*edge
  ```

- **Ripple:** Ripple (MIT), with amp 100 and speed 50. Shockwave is an alternative.
  ```glsl
  dir=uv-.5; dist=length(dir); off=dir*(sin(p*dist*amp-p*speed)+.5)/30.*p; mix(A(uv+off),B(uv),smoothstep(.2,1.,p))
  ```

- **Flash:** a hard white flash at the cut.
  ```glsl
  float f=pow(1.0-abs(2.0*p-1.0),2.0); o=mix(p<0.5?A(uv):B(uv),vec4(1),f);
  ```
  - Coloured crossfade: FlashFade (MIT): `mix(A+vec4(p*color,0),B+vec4((1-p)*color,0),p)`.

- **Extras worth exposing:** Swirl, HeartWipe, StarWipe, Kaleidoscope, WindowSlices, DoomMelt, VhsTracking, TvStatic, CameraShake, DreamyZoom, LensFlare, Morph, DirectionalWarp, and CrossWarp (`x=smoothstep(0,1,2p+uv.x-1); mix(A((uv-.5)*(1-x)+.5),B((uv-.5)*x+.5),x)`).

### 12.9 Text animation presets
**Per-unit progress.** A unit is a character, word or line. `spread` 0 animates the whole text at once; about 0.8 staggers it.
```ts
const clamp01=(x:number)=>Math.min(1,Math.max(0,x));
export function unitT(p:number,i:number,n:number,spread:number){ if(n<=1||spread<=0) return p;
  const start=(i/(n-1))*spread; return clamp01((p-start)/(1-spread)); }
type S={opacity:number,dx:number,dy:number,scale:number,rot:number,blur:number}; // px, deg; y down (Canvas2D)
const id=():S=>({opacity:1,dx:0,dy:0,scale:1,rot:0,blur:0});
export const textIn:Record<string,(t:number,ctx:{i:number,n:number,p:number,h:number,time:number})=>S>={
  fade:t=>({...id(),opacity:E.outCubic(t)}),
  typewriter:(_,c)=>({...id(),opacity:c.p*c.n>c.i?1:0}),          // caret drawn after unit floor(p*n)
  slideUp:(t,c)=>({...id(),opacity:clamp01(t*2),dy:(1-E.outCubic(t))*0.6*c.h}),
  pop:t=>({...id(),opacity:clamp01(t*4),scale:E.outBack(t)}),
  bounce:(t,c)=>({...id(),opacity:clamp01(t*4),dy:-(1-E.outBounce(t))*c.h}),
  zoom:t=>({...id(),opacity:t,scale:3-2*E.outCubic(t)}),                 // zoom-in from large; use E.outCubic(t) alone for from-zero
  blurIn:t=>{const e=E.outCubic(t);return {...id(),opacity:e,blur:(1-e)*20,scale:1.15-0.15*e};},
  rotate:t=>{const e=E.outBack(t);return {...id(),opacity:clamp01(t*2),rot:(1-e)*-90};},
};
export const textLoop={ wave:(c:{i:number,time:number,h:number})=>({...id(),dy:-Math.sin(2*Math.PI*c.time*1.2-c.i*0.5)*0.15*c.h}) };
```
- **Out animations** reuse the in preset with `t' = 1 - t`, optionally reversing the unit order.
- In/out duration defaults to 0.5 s. Loop animations use `time`.

**Rendering**
- Lay out glyphs with Canvas2D `measureText`, kept per unit.
- Draw each unit around its own centre with `ctx.translate/rotate/scale`, `globalAlpha` and `ctx.filter='blur(px)'`.
- Upload the canvas to a texture once per frame; at 1080p this is cheap.
- Alternative: an SDF glyph atlas drawn as instanced quads with per-instance transform and alpha.
- Stroke, shadow and the background box are drawn in Canvas2D before upload.

### 12.10 Keyframe easing
```ts
const c1=1.70158,c2=c1*1.525,c3=c1+1,c4=2*Math.PI/3,c5=2*Math.PI/4.5;
const outBounce=(x:number)=>{const n=7.5625,d=2.75;
  if(x<1/d) return n*x*x; if(x<2/d) return n*(x-=1.5/d)*x+.75; if(x<2.5/d) return n*(x-=2.25/d)*x+.9375; return n*(x-=2.625/d)*x+.984375;};
export const E={
  linear:(x:number)=>x,
  inCubic:(x:number)=>x*x*x, outCubic:(x:number)=>1-Math.pow(1-x,3),
  inOutCubic:(x:number)=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2,
  inBack:(x:number)=>c3*x*x*x-c1*x*x, outBack:(x:number)=>1+c3*Math.pow(x-1,3)+c1*Math.pow(x-1,2),
  inOutBack:(x:number)=>x<.5?(Math.pow(2*x,2)*((c2+1)*2*x-c2))/2:(Math.pow(2*x-2,2)*((c2+1)*(x*2-2)+c2)+2)/2,
  outBounce, inBounce:(x:number)=>1-outBounce(1-x),
  inOutBounce:(x:number)=>x<.5?(1-outBounce(1-2*x))/2:(1+outBounce(2*x-1))/2,
  inElastic:(x:number)=>x===0?0:x===1?1:-Math.pow(2,10*x-10)*Math.sin((x*10-10.75)*c4),
  outElastic:(x:number)=>x===0?0:x===1?1:Math.pow(2,-10*x)*Math.sin((x*10-.75)*c4)+1,
  inOutElastic:(x:number)=>x===0?0:x===1?1:x<.5?-(Math.pow(2,20*x-10)*Math.sin((20*x-11.125)*c5))/2:(Math.pow(2,-20*x+10)*Math.sin((20*x-11.125)*c5))/2+1,
};
export function cubicBezier(x1:number,y1:number,x2:number,y2:number){ // CSS-style, Newton + bisection
  const cx=3*x1,bx=3*(x2-x1)-cx,ax=1-cx-bx, cy=3*y1,by=3*(y2-y1)-cy,ay=1-cy-by;
  const sx=(t:number)=>((ax*t+bx)*t+cx)*t, sy=(t:number)=>((ay*t+by)*t+cy)*t, dx=(t:number)=>(3*ax*t+2*bx)*t+cx;
  return (x:number)=>{ if(x<=0) return 0; if(x>=1) return 1; let t=x;
    for(let i=0;i<8;i++){const e=sx(t)-x; if(Math.abs(e)<1e-6) return sy(t); const d=dx(t); if(Math.abs(d)<1e-6) break; t-=e/d;}
    let lo=0,hi=1; t=x; for(let i=0;i<40;i++){ if(sx(t)<x) lo=t; else hi=t; t=(lo+hi)/2; } return sy(t); };
}
// CSS presets: ease(.25,.1,.25,1) easeIn(.42,0,1,1) easeOut(0,0,.58,1) easeInOut(.42,0,.58,1)
```

**Keyframe evaluation** (on the CPU, once per frame; results are pushed as uniforms):
1. Find the keys k0 ≤ t < k1.
2. `u=(t-t0)/(t1-t0)`.
3. `v = v0 + (v1-v0)*ease_k0(u)`.

- The easing lives on the **outgoing** key, and `hold` means a step.
- Positions interpolate per axis; a spatial Bézier path is optional.
- Colours interpolate in linear or OKLab. Rotation interpolates in raw degrees.
- Interpolated values drive both clip transforms and effect uniforms (`uAmt`, progress).

**GLSL easing for in-shader use:** `float eio(float x){return x<.5?4.*x*x*x:1.-pow(-2.*x+2.,3.)/2.;}`. The other easings use the same constants as the TS.

---

## 13. Build tooling and packaging

### 13.1 Build tooling
- **Option A: electron-vite 6.0.0** (Vite 8, rolldown).
  - The v5 changes still apply: `build.externalizeDeps` is on by default (the plugin is deprecated), `build.bytecode` replaces `bytecodePlugin`, and nested config must be static objects.
  ```ts
  // electron.vite.config.ts
  import { defineConfig } from 'electron-vite';
  import react from '@vitejs/plugin-react';
  export default defineConfig({
    main:    { build: { externalizeDeps: true, rollupOptions: { input: { index: 'electron/main/index.ts' } } } },
    preload: { build: { externalizeDeps: true, rollupOptions: { input: { index: 'electron/preload/index.ts' }, output: { format: 'cjs' } } } },
    renderer:{ root: '.', plugins: [react()], build: { rollupOptions: { input: 'index.html' } } },
  });
  ```
- **Option B (what the repo does now, and what we keep): plain Vite for the renderer plus esbuild for main and preload** (`scripts/build-electron.mjs`, `scripts/dev.mjs`).
  - Bundle the preload as **CJS** (`format:'cjs'`, `platform:'node'`, `external:['electron']`), because sandboxed preloads cannot be ESM.
  - Main can be ESM (`"type":"module"`).
  - Dev loads `http://localhost:5199` (the repo's vite.config pins port 5199). Production loads `app://ui/index.html` through `protocol.handle('app', …)` serving `dist/`.
- **Option C:** vite-plugin-electron 1.2.0, which requires vite ≥ 8.

**Typed IPC pattern** (contextIsolation plus sandbox). Electron 45 sandboxed preloads have **no Buffer**, so use `Uint8Array`/`ArrayBuffer`.
```ts
// shared/ipc.ts
export interface Api {
  probe(path: string): Promise<ProbeResult>;
  importFiles(): Promise<{ id: string; path: string; url: string }[]>;
  pathForFile(f: File): string;
  thumbnails(id: string, opts: { every: number }): Promise<string[]>;
  peaks(id: string): Promise<Int8Array>;
  export: { start(o: ExportOpts): Promise<string>; frame(job: string, px: Uint8Array): Promise<void>; finish(job: string): Promise<void>; cancel(job: string): void };
  onProgress(cb: (e: { job: string; t: number; kind: string }) => void): () => void;
}
// preload/index.ts
import { contextBridge, ipcRenderer, webUtils } from 'electron';
const api: Api = {
  probe: p => ipcRenderer.invoke('probe', p),
  importFiles: () => ipcRenderer.invoke('import'),
  pathForFile: f => webUtils.getPathForFile(f),
  thumbnails: (id, o) => ipcRenderer.invoke('thumbs', id, o),
  peaks: id => ipcRenderer.invoke('peaks', id),
  export: { start: o => ipcRenderer.invoke('exp:start', o), frame: (j, px) => ipcRenderer.invoke('exp:frame', j, px),
            finish: j => ipcRenderer.invoke('exp:finish', j), cancel: j => ipcRenderer.send('exp:cancel', j) },
  onProgress: cb => { const h = (_: unknown, e: any) => cb(e); ipcRenderer.on('progress', h); return () => ipcRenderer.off('progress', h); },
};
contextBridge.exposeInMainWorld('api', api);
// renderer/global.d.ts
declare global { interface Window { api: import('../shared/ipc').Api } }
```
- In every main handler, check that `event.senderFrame.url` starts with `app://` or the dev URL.
- webPreferences: `{ contextIsolation: true, sandbox: true, nodeIntegration: false, preload }`. The repo currently has `sandbox: false`; switch it to `true` for the editor window.
- CSP: `default-src 'self' app:; media-src media: blob:; img-src 'self' media: data: blob:; worker-src blob: 'self'`.

### 13.2 Packaging: AppImage and .deb (electron-builder 26.18)
The behaviour below comes from reading the installed electron-builder templates.
- **deb:**
  - `after-install.tpl` sets `chrome-sandbox` to 4755 only if `unshare --user true` fails, otherwise 0755.
  - It **installs an AppArmor profile** at `/etc/apparmor.d/<executable>`: `abi <abi/4.0>, profile "<exe>" "/opt/<Product>/<exe>" flags=(unconfined) { userns, }`, loaded with `apparmor_parser --replace`.
  - Result: **the .deb runs with the full sandbox on 24.04. Ship it as the primary package.**
- **AppImage:**
  - The generated AppRun adds `--no-sandbox` when `unshare -Ur true` fails, which it does on 24.04 because of the AppArmor userns restriction.
  - The legacy runtime puts `--no-sandbox` in the desktop entry (`executableArgs` overrides it).
  - Result: it runs, but unsandboxed. It also needs `libfuse2t64` on 24.04.
- **ffmpeg bundling:**
  - **ffmpeg-static 5.3.0:** ffmpeg 6.1.1 from johnvansickle's static builds (GPL). It **lacks VAAPI and probably NVENC**, so it is unsuitable.
  - **BtbN FFmpeg-Builds `linux64-gpl`** (static, glibc ≥ 2.28): includes ffnvcodec (NVENC/NVDEC/CUDA loaded at runtime from the driver), vaapi, vulkan/libplacebo, x264, x265, libass, rubberband, zimg, dav1d, svtav1, vidstab and whisper. **This is the best binary to bundle.** It is ~120 MB; pin a dated release tag. `linux64-gpl-shared` ships the libs separately.
  - **System ffmpeg (Ubuntu 6.1):** has everything, but versions vary across distros.
  - **Resolve order:** user setting → bundled `process.resourcesPath/ffmpeg/ffmpeg` → `/usr/bin/ffmpeg`. Probe at startup (`-encoders`, `-hwaccels`, a 1-frame NVENC trial) and cache the result.
  - **Licensing:** the app is MIT. Bundling a GPL ffmpeg as a separate executable is mere aggregation, but we must ship the GPL text and offer the source for that build.

```jsonc
// electron-builder.json
{
  "appId": "io.lincut.app", "productName": "LinCut",
  "files": ["dist/**", "dist-electron/**", "package.json"],
  "asar": true,
  "extraResources": [{ "from": "vendor/ffmpeg/linux-x64/", "to": "ffmpeg/", "filter": ["ffmpeg", "ffprobe", "LICENSE*"] }],
  "linux": {
    "target": ["AppImage", "deb"], "category": "AudioVideo;Video;AudioVideoEditing",
    "icon": "build/icons", "executableName": "lincut",
    "mimeTypes": ["application/x-lincut-project"],
    "fileAssociations": [{ "ext": "lincut", "name": "LinCut Project", "mimeType": "application/x-lincut-project" }],
    "desktop": { "entry": { "StartupWMClass": "lincut" } }
  },
  "deb": { "depends": ["libgtk-3-0", "libnss3", "libxss1", "libasound2t64 | libasound2", "libnotify4", "xdg-utils"], "recommends": ["ffmpeg"] }
}
```
```ts
const bundled = path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg');
export const FFMPEG = app.isPackaged && fs.existsSync(bundled) ? bundled : (process.env.LINCUT_FFMPEG || '/usr/bin/ffmpeg');
```
- Use `extraResources`, not asar, because Electron 45 asar fds cannot be used by child processes. `asarUnpack` also works with ffmpeg-static: `require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked')`.
- After copying, `chmod 755` the binaries and verify them in `afterPack`.
- Set `StartupWMClass` so the Wayland app_id matches the .desktop file and the dock icon groups correctly.

---

## 14. Licensing summary

| Component | License | Use |
|---|---|---|
| LinCut | MIT | — |
| mediabunny 1.66 | MPL-2.0 (file-level copyleft) | OK as an unmodified dependency |
| gl-transitions | MIT (261 files) / BSD-2 (StereoViewer) / BSD-3 (InvertedPageCurl) | keep headers + THIRD_PARTY_NOTICES |
| glfx.js weights, Hoskins hash | MIT | notice |
| OBS chroma shader | GPL-2.0 | **method only, no code** |
| Shadertoy code | CC BY-NC-SA default | **do not copy** |
| easings.net site code | GPL | formulas only |
| ffmpeg (bundled BtbN gpl build) | GPL | separate executable; ship the license and a source offer |
| whisper.cpp | MIT | bundle the CPU binary |
| Piper (old) | MIT; piper1-gpl is GPL-3 | subprocess only |
| sherpa-onnx | Apache-2.0 | OK |
| Kokoro-82M | Apache-2.0 | OK |
| MediaPipe tasks-vision + models | Apache-2.0 | OK |
| MODNet | Apache-2.0 | OK |
| RobustVideoMatting | GPL-3.0 | optional plugin only |
| BiRefNet_lite | MIT | OK |
| RMBG-1.4/2.0 | non-commercial | **avoid** |
| @imgly/background-removal, ISNet | AGPL | **avoid** |
| essentia.js | AGPL-3.0 | **avoid** |
| aubio | GPL-3 | subprocess only |
| arnndn models | no claim ("not creative works") | bundle |
| rife-ncnn-vulkan | MIT | optional download |
| web-audio-beat-detector, Meyda, signalsmith-stretch, Tone.js | MIT | OK |
| @soundtouchjs/audio-worklet | MPL-2.0 | OK |
| rubberband-web | GPL-2.0+ | **avoid** |
| Diffusion Studio Core | watermark/commercial | **cannot depend on it** |
| Inter, Noto (incl. Noto Color Emoji) | OFL | bundle / system |
| Lucide icons | ISC/MIT | OK |
| Twemoji graphics / OpenMoji | CC-BY / CC-BY-SA | attribution needed if used |

---

## 15. Sources

### CapCut features and UI
- https://github.com/GuanYixuan/pyCapCut (pycapcut/metadata/*.py, keyframe.py; via raw.githubusercontent.com)
- https://cdn.jsdelivr.net/npm/capcut-cli-david@1.14.1/docs/draft-schema/03-keyframes-and-animations.md
- https://cdn.jsdelivr.net/npm/capcut-cli-david@2.5.0/docs/draft-schema/README.md
- https://cdn.jsdelivr.net/npm/capcut-cli-david@2.5.0/docs/draft-schema/01-tracks-and-segments.md
- https://cdn.jsdelivr.net/npm/capcut-cli-david@2.5.0/docs/draft-schema/03-keyframes-and-animations.md
- https://cdn.jsdelivr.net/npm/capcut-cli-david@2.5.0/docs/draft-schema/04-effects-filters-stickers.md
- https://litcommerce.com/wp-content/uploads/2026/03/CapCut-ToolCheat-Sheet.pdf
- https://www.capcut.com/help, https://www.capcut.com/help/export-videos-in-capcut, https://www.capcut.com/help/chroma-key-feature, https://www.capcut.com/help/keyframes-in-capcut-pc, https://www.capcut.com/help/bilingual-subtitles, https://www.capcut.com/help/why-do-i-have-to-pay-for-auto-reframe, https://www.capcut.com/help/recommended-alternative-effects, https://www.capcut.com/help/video-quality-change-after-exporting, https://www.capcut.com/help/delete-history-task, https://www.capcut.com/help/capcut-transitions
- https://www.capcut.com/resource/how-to-use-capcut, https://www.capcut.com/resource/how-to-use-capcut-on-pc, https://www.capcut.com/resource/capcut-tutorial-for-beginners, https://www.capcut.com/resource/capcut-stabilizer, https://www.capcut.com/resource/optical-flow-in-capcut, https://www.capcut.com/resource/how-to-change-your-voice, https://www.capcut.com/resource/how-to-remove-background-in-capcut, https://www.capcut.com/resource/how-to-remove-green-screen-in-capcut, https://www.capcut.com/resource/tiktok-thumbnails, https://www.capcut.com/resource/how-to-do-velocity-on-capcut, https://www.capcut.com/resource/video-effects-guidance, https://www.capcut.com/resource/capcut-ai-filter, https://www.capcut.com/resource/best-film-transitions, https://www.capcut.com/resource/instagram-story-effects
- https://capcut.com/resource/pc-professional-video-editor, https://capcut.com/resource/create-curved-text, https://www.capcut.com/tools/speed-ramp, https://www.capcut.com/tools/filler-words, https://capcut.com/desktop/long-video-to-shorts, https://www.capcut.com/create/audio-ducking-for-clear-dialogue-in-video
- https://capcutguide.com/capcut-ai-tools/, https://capcutguide.com/capcut-auto-captions.md, https://capcutguide.com/capcut-auto-reframe/, https://capcutguide.com/capcut-proxy-editing/, https://capcutguide.com/capcut-keyboard-shortcuts/, https://capcutguide.com/capcut-stop-motion/
- https://kunver.dev/blog/capcut-export-settings-explained/, https://www.miracamp.com/learn/capcut/how-to-only-export-audio, https://www.miracamp.com/learn/capcut/whats-the-best-color-space, https://www.miracamp.com/learn/capcut/how-to-export-high-quality-videos, https://aifordigitalmarketing.com/blog/capcut-best-codec, https://www.createthat.ai/blog/how-to-add-luts-to-capcut, https://shotkit.com/velocity-capcut/, https://nerdschalk.com/?p=316755, https://resources.oreateai.com/resources/how-to-edit-blend-modes-in-capcut-pc-for-cinematic-video-overlays, https://recapio.com/digest/how-to-blur-the-background-of-a-video-that-doesn-t-fit-the-canvas-in-capcut-for-windows-pc-or-mac-by, https://markets.financialcontent.com/stocks/article/abnewswire-2025-10-16-the-simplest-way-to-sync-music-beats-and-clips-in-capcut-desktop-video-editor, https://filmora.wondershare.com/video-editor-review/capcut-for-pc.html
- https://tutorialtactic.com/blog/capcut-shortcuts/, https://fastshortcuts.com/shortcuts/capcut/, https://www.skillademia.com/shortcuts/capcut-shortcuts/, https://primalvideo.com/video-creation/editing/capcut-for-pc-mac-tutorial/, https://filmora.wondershare.com/advanced-video-editing/capcut-timeline.html, https://www.cloudspress.com/?p=629105, https://readray.ai/hi/notes/capcut-video-editing-20260203/capcut-video-editing-mac-pc, https://videohighlight.com/v/gERszKkxZOw, https://www.lilachbullock.com/?p=143037, https://autoae.online/blog/how-to-do-text-animation-in-capcut-pc, https://saminaimarketinghub.com/best-export-settings-in-capcut-pc/, https://www.lilachbullock.com/how-to-export-capcut-video/, https://www.tourboxtech.com/en/news/how-to-change-aspect-ratio-capcut.html, https://www.tourboxtech.com/en/news/what-is-free-layer-in-capcut.html, https://www.letsplayindex.com/video/how-to-turn-off-auto-snapping-on-capcut-htg-how-to-geek-azOfUclqBkU, https://cursa.app/en/page/capcut-desktop-mobile-workspace-projects-media-and-cross-device-setup, https://dev.to/gaokehe/how-to-batch-rename-projects-in-capcut-desktop-only-dcb, https://www.tourboxtech.com/en/news/how-to-freeze-a-frame-in-capcut-pc.html, https://apps.apple.com/story/id1665659859

### Open-source NLEs and web media
- https://github.com/OpenCut-app/OpenCut, https://github.com/OpenCut-app/opencut-classic, https://github.com/OpenCut-app/opencut-classic/blob/main/docs/effects-renderer.md, https://github.com/OpenCut-app/opencut-classic/blob/main/docs/keyframes.md, OpenCut issues #881 #914 #912 #718 #637 #580, PR #460
- https://github.com/omni-media/omniclip, https://github.com/diffusionstudio/core, https://github.com/mifi/editly
- https://www.remotion.dev/docs/offthreadvideo, https://www.remotion.dev/docs/media/support, https://www.remotion.dev/docs/client-side-rendering/how-it-works, https://www.remotion.dev/docs/client-side-rendering/limitations, https://www.remotion.dev/docs/editor-starter, https://www.remotion.dev/docs/editor-starter/tracks-items-assets, https://www.remotion.dev/docs/mediabunny/webcodecs-bugs, https://www.remotion.dev/docs/whisper-webgpu
- https://mediabunny.dev/guide/media-sinks
- https://www.mltframework.org/docs/framework/, https://www.mltframework.org/docs/mltxml/, https://kdenlive.org/?p=2115, https://bugs.kde.org/show_bug.cgi?id=493342, https://forum.shotcut.org/t/convert-to-edit-friendly-dialog/47720, https://shotcut.org/blog/new-release-1712/, https://en.wikipedia.org/wiki/Olive_(software), https://lists.cinelerra-gg.org/pipermail/cin/2025-April/009526.html
- https://opentimelineio.readthedocs.io/en/latest/tutorials/otio-timeline-structure.html
- https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API/Codec_selection, https://web.dev/articles/requestvideoframecallback-rvfc, https://developer.chrome.com/blog/new-in-webgpu-116, https://bugs.webkit.org/show_bug.cgi?id=235002, https://web.dev/coop-coep, https://web.dev/articles/sw-range-requests
- https://www.vmeg.ai/research/avoiding-oom-in-long-video-filtergraphs/, https://trac.ffmpeg.org/ticket/2469, https://github.com/JuanIrache/canvas-stream-test

### Electron, Chromium, Linux and packaging
- https://releases.electronjs.org/pr/52923, https://releases.electronjs.org/release?channel=stable, https://releases.electronjs.org/releases.json
- https://www.electronjs.org/docs/latest/tutorial/multithreading, https://www.electronjs.org/docs/latest/api/context-bridge, https://www.electronjs.org/docs/latest/api/utility-process, https://www.electronjs.org/docs/tutorial/message-ports, https://www.electronjs.org/docs/latest/api/protocol, https://www.electronjs.org/blog/electron-45-0, https://electronjs.org/blog/tech-talk-wayland
- https://www.github.com/electron/electron/issues/40447, https://gist.github.com/mafintosh/ee3d5db011a7d3035aa47f43e7452c5f, https://ayakael.net/mirrors/electron/commit/b9ceaabb857e0ec55c81b464facea77ebdddad44
- https://chromium.googlesource.com/chromium/src/+/HEAD/docs/gpu/vaapi.md, https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md
- https://phoronix.com/news/NVIDIA-VA-API-Driver-0.0.18, https://ubuntuhandbook.org/index.php/2026/09/nvidia-va-api-driver-0-0-18-chromium/, https://ubuntuhandbook.org/index.php/2026/09/enable-video-acceleration-chromium-nvidia/, https://community.brave.app/t/has-something-changed-with-hevc-support/648927, https://forum.endeavouros.com/t/hevc-hardware-acceleration-in-chrome-brave-chromium/79113, https://github.com/StaZhu/enable-chromium-hevc-hardware-decoding, https://bugzilla.mozilla.org/show_bug.cgi?id=1894818, https://niri-wm.github.io/niri/Application-Issues.html
- https://developer.chrome.com/blog/new-in-webgpu-144, https://developer.chrome.com/blog/new-in-webgpu-147-148
- https://electron-vite.org/guide/migration, https://vite.dev/blog/announcing-vite8, https://github.com/eugeneware/ffmpeg-static, https://github.com/BtbN/FFmpeg-Builds
- https://discourse.ubuntu.com/t/problem-runing-appimage-files-without-no-sandbox/78361, https://kicey.github.io/blog/2025/06/04/fix-the-electron-fiddle-issue-about-user-namespace-privileges-on-ubuntu-2404
- Local: node_modules/app-builder-lib/templates/linux/after-install.tpl, apparmor-profile.tpl, app-builder-lib/out/targets/appimage/appImageUtil.js (electron-builder 26.18.0)

### Local AI
- https://github.com/ggml-org/whisper.cpp, https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/examples/cli/cli.cpp, https://github.com/ggml-org/whisper.cpp/releases, https://huggingface.co/ggerganov/whisper.cpp/tree/main, https://huggingface.co/ggml-org/whisper-vad
- https://ffmpeg.org/doxygen/8.0/af__whisper_8c.html, https://rendi.dev/blog/ffmpeg-8-0-part-1-using-whisper-for-native-video-transcription-in-ffmpeg
- https://huggingface.co/docs/transformers.js/guides/webgpu, https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.1.0/types/pipelines/automatic-speech-recognition.d.ts, https://github.com/huggingface/transformers.js/issues/1358, https://huggingface.co/blog/transformersjs-v4, https://huggingface.co/onnx-community/whisper-base_timestamped, https://huggingface.co/onnx-community/whisper-large-v3-turbo_timestamped
- https://github.com/SYSTRAN/faster-whisper
- https://github.com/rhasspy/piper, https://github.com/OHF-Voice/piper1-gpl, https://raw.githubusercontent.com/OHF-Voice/piper1-gpl/main/docs/CLI.md, https://raw.githubusercontent.com/OHF-Voice/piper1-gpl/main/docs/API_HTTP.md, https://raw.githubusercontent.com/OHF-Voice/piper1-gpl/main/src/piper/__main__.py, https://huggingface.co/rhasspy/piper-voices
- https://k2-fsa.github.io/sherpa/onnx/tts/index.html, https://csukuangfj.github.io/sherpa/onnx/javascript-api/examples/tts_vits_piper_en.html, https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX
- https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter, https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter/web_js, https://www.npmjs.com/package/@mediapipe/tasks-vision
- https://huggingface.co/Xenova/modnet, https://huggingface.co/onnx-community/BiRefNet_lite-ONNX, https://huggingface.co/briaai/RMBG-1.4, https://github.com/PeterL1n/RobustVideoMatting, https://app.unpkg.com/onnxruntime-node@1.21.1/files/script/install.js, https://onnxruntime.ai/docs/execution-providers/CUDA-ExecutionProvider.html
- https://ffmpeg.org/ffmpeg-filters.html, https://github.com/richardpl/arnndn-models, https://github.com/GregorR/rnnoise-models, https://github.com/georgmartius/vid.stab
- https://github.com/chrisguttandin/web-audio-beat-detector, https://aubio.org/manual/latest/cli.html, https://github.com/wyattblue/auto-editor, https://www.rendi.dev/docs/silence-detection-removal
- https://github.com/nihui/rife-ncnn-vulkan, https://github.com/TNTwise/rife-ncnn-vulkan

### Shaders and effects
- https://github.com/gl-transitions/gl-transitions, https://raw.githubusercontent.com/gl-transitions/gl-transitions/master/LICENSE, and transitions/{Directional, DirectionalWipe, CircleOpen, Cube, BurnThrough, Ripple, Pixelize, FadeColor, FlashFade, RotateScaleFade, ZoomInOut, SimpleZoom, CrossZoom, GlitchMemories, GlitchDisplace, DefocusBlur, Swirl, HeartWipe, StarWipe, WhipPan, CrossWarp}.glsl
- https://raw.githubusercontent.com/obsproject/obs-studio/master/plugins/obs-filters/data/chroma_key_filter_v2.effect, https://raw.githubusercontent.com/obsproject/obs-studio/master/plugins/obs-filters/chroma-key-filter.c
- https://www.w3.org/TR/compositing-1/, https://iquilezles.org/articles/distfunctions2d

### Local verification this session
- ffmpeg 6.1.1-3ubuntu5 `-filters`, `-encoders`, `-h filter=…`, and test runs of silencedetect, loudnorm, vidstab, arnndn, rubberband, afftfilt, flite, sendcmd crop, minterpolate, vidstab and deshake.
- Node 22 pipe benchmarks: `/tmp/claude-1000/-home-ahmad-Downloads-projects-video-editor/0220bc51-0ad0-4fa5-99d4-c46584624763/scratchpad/bench/pipe.mjs` and `/tmp/claude-1000/-home-ahmad-Downloads-projects-video-editor/0220bc51-0ad0-4fa5-99d4-c46584624763/scratchpad/js/pipe.mjs`.
- Electron 45.3.2 / Chromium 156.0.8078.100 tests: `/tmp/claude-1000/-home-ahmad-Downloads-projects-video-editor/0220bc51-0ad0-4fa5-99d4-c46584624763/scratchpad/etest/`.
- npm view, PyPI, the GitHub API and the HF API for version and size metadata.
- `fc-list` (Inter and Noto Color Emoji present); `npm view mediabunny` (1.66.0, MPL-2.0).
- Fixture probes in `tests/fixtures/`:
  - `clip_1080p30.mp4`: H.264 1920×1080 30 fps, AAC 48k mono, 6.0 s.
  - `vertical_25fps.mp4`: H.264 1080×1920 25 fps, AAC 44.1k mono, 5.0 s, no rotation flag.
  - `noaudio.webm`: VP9 1280×720 24 fps, 4.0 s.
  - `prores.mov`: ProRes 4444 yuv444p12le 1280×720 30 fps, 3.0 s.
  - `music.mp3`: 44.1k mono, 8.046 s.
  - `photo.png`: 1600×1200 RGBA.
