# LinCut

LinCut is an open-source video editor for Linux. It is built with Electron, React, TypeScript, and FFmpeg, with a native desktop workflow for organizing media, editing a timeline, previewing a project, and exporting video.

> [!WARNING]
> LinCut is under active development. Features and project compatibility may change, and it is not yet intended for production work. Back up project files and media.

## Features

- Desktop project library and project save/load
- Media import, preview, and a multitrack timeline
- Editing tools, keyboard shortcuts, and undo/redo
- GPU encoder detection with software encoding fallback
- Local rendering and media processing through FFmpeg

The feature set is evolving. See [`docs/SPEC.md`](docs/SPEC.md) for the product scope and [`docs/CHANGES.md`](docs/CHANGES.md) for frozen contract changes.

## Requirements

- Linux
- Node.js 22 or newer and npm
- FFmpeg and FFprobe available on `PATH` for media processing and export

## Run from source

```bash
git clone https://github.com/ahmadalsharef2/lincut.git
cd lincut
npm install
npm run dev
```

To create a production build and launch it:

```bash
npm start
```

To build Linux AppImage and Debian packages:

```bash
npm run dist
```

Hardware encoding depends on the FFmpeg build and available GPU drivers. LinCut detects supported encoders and can fall back to software encoding.

## Development commands

```bash
npm run typecheck
npm test
npm run test:e2e
```

## Project structure

- `electron/` — desktop main process, media services, and IPC
- `src/` — React interface, editor, playback, timeline, and export UI
- `shared/` — project model, editing commands, render plans, and FFmpeg arguments
- `docs/` — design specifications and research

