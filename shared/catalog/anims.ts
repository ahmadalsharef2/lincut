// shared/catalog/anims.ts — W3. Text/sticker animation presets (SPEC §15.4, R§12.9).
// Evaluation lives in shared/render/plan/anim.ts (whole-layer) and shared/render/text (per-unit).
import type { AnimDef, AnimPhase } from './types.ts';

const TS: AnimDef['targets'] = ['text', 'sticker', 'video', 'image'];
const TEXT: AnimDef['targets'] = ['text'];

export const ANIMS: readonly AnimDef[] = [
  // In (14)
  { id: 'fade-in', name: 'Fade', phase: 'in', unit: 'none', spread: 0, targets: TS },
  { id: 'typewriter', name: 'Typewriter', phase: 'in', unit: 'char', spread: 0, targets: TEXT },
  { id: 'slide-up', name: 'Rise', phase: 'in', unit: 'none', spread: 0, targets: TS },
  { id: 'slide-down', name: 'Drop', phase: 'in', unit: 'none', spread: 0, targets: TS },
  { id: 'slide-left', name: 'Enter Left', phase: 'in', unit: 'none', spread: 0, targets: TS },
  { id: 'slide-right', name: 'Enter Right', phase: 'in', unit: 'none', spread: 0, targets: TS },
  { id: 'pop', name: 'Pop', phase: 'in', unit: 'none', spread: 0, targets: TS },
  { id: 'bounce', name: 'Bounce', phase: 'in', unit: 'none', spread: 0, targets: TS },
  { id: 'zoom-in', name: 'Zoom', phase: 'in', unit: 'none', spread: 0, targets: TS },
  { id: 'blur-in', name: 'Focus', phase: 'in', unit: 'none', spread: 0, targets: TS },
  { id: 'spin-in', name: 'Spin', phase: 'in', unit: 'none', spread: 0, targets: TS },
  { id: 'wipe-right', name: 'Reveal', phase: 'in', unit: 'line', spread: 0, targets: TEXT },
  { id: 'word-fade', name: 'Words', phase: 'in', unit: 'word', spread: 0.8, targets: TEXT },
  { id: 'letter-rise', name: 'Letters', phase: 'in', unit: 'char', spread: 0.8, targets: TEXT },
  // Out (10): mirrors (t' = 1 − t) of an in preset
  { id: 'fade-out', name: 'Fade', phase: 'out', unit: 'none', spread: 0, mirrorOf: 'fade-in', targets: TS },
  { id: 'slide-up-out', name: 'Rise', phase: 'out', unit: 'none', spread: 0, mirrorOf: 'slide-down', targets: TS },
  { id: 'slide-down-out', name: 'Sink', phase: 'out', unit: 'none', spread: 0, mirrorOf: 'slide-up', targets: TS },
  { id: 'slide-left-out', name: 'Exit Left', phase: 'out', unit: 'none', spread: 0, mirrorOf: 'slide-left', targets: TS },
  { id: 'slide-right-out', name: 'Exit Right', phase: 'out', unit: 'none', spread: 0, mirrorOf: 'slide-right', targets: TS },
  { id: 'zoom-out', name: 'Zoom', phase: 'out', unit: 'none', spread: 0, mirrorOf: 'zoom-in', targets: TS },
  { id: 'blur-out', name: 'Defocus', phase: 'out', unit: 'none', spread: 0, mirrorOf: 'blur-in', targets: TS },
  { id: 'typewriter-out', name: 'Typewriter', phase: 'out', unit: 'char', spread: 0, mirrorOf: 'typewriter', targets: TEXT },
  { id: 'pop-out', name: 'Pop', phase: 'out', unit: 'none', spread: 0, mirrorOf: 'pop', targets: TS },
  { id: 'letter-fall', name: 'Letters', phase: 'out', unit: 'char', spread: 0.8, mirrorOf: 'letter-rise', reverseOrder: true, targets: TEXT },
  // Loop (6)
  { id: 'wave', name: 'Wave', phase: 'loop', unit: 'char', spread: 0, targets: TEXT },
  { id: 'pulse', name: 'Pulse', phase: 'loop', unit: 'none', spread: 0, targets: TS },
  { id: 'shake', name: 'Jitter', phase: 'loop', unit: 'none', spread: 0, targets: TS },
  { id: 'float', name: 'Float', phase: 'loop', unit: 'none', spread: 0, targets: TS },
  { id: 'flicker', name: 'Flicker', phase: 'loop', unit: 'none', spread: 0, targets: TS },
  { id: 'swing', name: 'Swing', phase: 'loop', unit: 'none', spread: 0, targets: TS },
];

export const ANIM_IDS: readonly string[] = ANIMS.map((a) => a.id);
export const IN_ANIMS = ANIMS.filter((a) => a.phase === 'in');
export const OUT_ANIMS = ANIMS.filter((a) => a.phase === 'out');
export const LOOP_ANIMS = ANIMS.filter((a) => a.phase === 'loop');
const byId = new Map(ANIMS.map((a) => [a.id, a] as const));
export const getAnim = (id: string): AnimDef | undefined => byId.get(id);
export const animsFor = (phase: AnimPhase, target: AnimDef['targets'][number]): AnimDef[] =>
  ANIMS.filter((a) => a.phase === phase && a.targets.includes(target));
export const DEFAULT_ANIM_SEC = 0.5;
