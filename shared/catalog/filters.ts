// shared/catalog/filters.ts — W3. 27 colour presets in uber-shader units (SPEC §15.1, R§12.3).
import type { FilterCategory, FilterDef } from './types.ts';

type Rgb = [number, number, number];
const split = (sh: Rgb, hi: Rgb, amt: number) => ({ splitSh: sh, splitHi: hi, splitAmt: amt });

export const FILTER_CATEGORIES: readonly FilterCategory[] = ['Featured', 'Portrait', 'Cinematic', 'Retro', 'Mono', 'Cool'];

export const FILTERS: readonly FilterDef[] = [
  // Featured
  { id: 'vivid', name: 'Vivid', category: 'Featured', params: { contrast: 0.15, saturation: 1.35, vibrance: 0.3 }, swatch: ['#ff3d6e', '#ffd23d'] },
  { id: 'fresh', name: 'Fresh', category: 'Featured', params: { exposure: 0.15, saturation: 1.2, vibrance: 0.3, temp: 0.1, contrast: 0.05 }, swatch: ['#7be0a8', '#fff3a0'] },
  { id: 'golden-hour', name: 'Golden Hour', category: 'Featured', params: { exposure: 0.1, temp: 0.5, tint: 0.1, saturation: 1.15, ...split([0.4, 0.3, 0.2], [1, 0.75, 0.35], 0.3) }, swatch: ['#ffb347', '#ff7e3d'] },
  { id: 'dreamy', name: 'Dreamy', category: 'Featured', params: { brightness: 0.2, contrast: -0.15, saturation: 1.05, highlights: -0.1, fade: 0.15, tint: 0.08 }, bloom: 0.3, swatch: ['#f7c6e0', '#c6d8f7'] },
  { id: 'teal-orange', name: 'Teal & Orange', category: 'Featured', params: { contrast: 0.2, saturation: 1.1, highlights: -0.15, vignette: 0.25, ...split([0, 0.5, 0.6], [1, 0.6, 0.3], 0.45) }, swatch: ['#1f8a8a', '#ff8c42'] },
  // Portrait
  { id: 'warm', name: 'Warm', category: 'Portrait', params: { temp: 0.35, tint: 0.05, saturation: 1.05 }, swatch: ['#ffb070', '#ffe0b0'] },
  { id: 'pastel', name: 'Pastel', category: 'Portrait', params: { brightness: 0.25, contrast: -0.25, saturation: 0.7, fade: 0.25, tint: 0.1, highlights: -0.1 }, swatch: ['#f6d5e8', '#d5e8f6'] },
  { id: 'instant', name: 'Instant', category: 'Portrait', params: { temp: 0.15, contrast: -0.05, fade: 0.2, vignette: 0.2, ...split([0, 0.3, 0.4], [1, 0.9, 0.7], 0.25) }, swatch: ['#e8d8b0', '#7ab0b8'] },
  { id: 'soft-cyan', name: 'Soft Cyan', category: 'Portrait', params: { temp: -0.1, tint: -0.05, contrast: -0.1, saturation: 0.8, highlights: 0.1, fade: 0.2, ...split([0.2, 0.5, 0.5], [1, 0.95, 0.9], 0.2) }, swatch: ['#a8e0e0', '#f0f0e8'] },
  { id: 'forest', name: 'Forest', category: 'Portrait', params: { tint: -0.2, saturation: 1.1, contrast: 0.1, ...split([0.1, 0.4, 0.2], [1, 0.95, 0.7], 0.3) }, swatch: ['#2e6b3a', '#c8e08a'] },
  // Cinematic
  { id: 'film', name: 'Film', category: 'Cinematic', params: { contrast: 0.12, saturation: 0.9, temp: 0.1, shadows: 0.1, fade: 0.12, grain: 0.2, ...split([0, 0.45, 0.5], [1, 0.75, 0.5], 0.2) }, swatch: ['#3a6a70', '#e8b880'] },
  { id: 'moody', name: 'Moody', category: 'Cinematic', params: { exposure: -0.3, contrast: 0.2, saturation: 0.7, shadows: -0.2, temp: -0.1, vignette: 0.35, ...split([0.1, 0.3, 0.35], [1, 0.9, 0.8], 0.3) }, swatch: ['#1e2a30', '#6a7a80'] },
  { id: 'bleach', name: 'Bleach Bypass', category: 'Cinematic', params: { saturation: 0.45, contrast: 0.4, highlights: -0.1 }, swatch: ['#9aa0a0', '#e0e0d8'] },
  { id: 'blue-hour', name: 'Blue Hour', category: 'Cinematic', params: { exposure: -0.2, temp: -0.45, tint: 0.05, contrast: 0.15, saturation: 0.8 }, swatch: ['#1e3a6e', '#6e8ad0'] },
  { id: 'cyber', name: 'Neon City', category: 'Cinematic', params: { temp: -0.3, tint: 0.45, contrast: 0.25, saturation: 1.3, vignette: 0.2, ...split([0, 0.6, 1], [1, 0.2, 0.8], 0.5) }, swatch: ['#00b4ff', '#ff2ecc'] },
  // Retro
  { id: 'vintage', name: 'Vintage', category: 'Retro', params: { temp: 0.2, saturation: 0.75, contrast: -0.1, fade: 0.35, vignette: 0.3, grain: 0.2, ...split([0.2, 0.35, 0.45], [1, 0.85, 0.6], 0.3) }, swatch: ['#b89a70', '#6a7a70'] },
  { id: 'retro', name: 'Retro', category: 'Retro', params: { temp: 0.25, tint: 0.1, hueDeg: -5, saturation: 0.85, contrast: 0.1, fade: 0.2, grain: 0.25, ...split([0.55, 0.35, 0.6], [1, 0.85, 0.6], 0.3) }, swatch: ['#c87a5a', '#8a5a90'] },
  { id: 'matte', name: 'Matte', category: 'Retro', params: { fade: 0.5, contrast: -0.15, saturation: 0.85 }, swatch: ['#8a8a80', '#c8c0b0'] },
  { id: 'toy-cam', name: 'Toy Cam', category: 'Retro', params: { contrast: 0.35, saturation: 1.3, shadows: -0.15, vignette: 0.7, ...split([0, 0.3, 0.6], [1, 0.9, 0.4], 0.3) }, swatch: ['#1a3a8a', '#ffe060'] },
  { id: 'y2k', name: 'Y2K', category: 'Retro', params: { saturation: 1.25, contrast: 0.15, tint: 0.2, grain: 0.1, ...split([0.3, 0.2, 0.5], [1, 0.7, 1], 0.25) }, bloom: 0.2, swatch: ['#b070ff', '#ff9ae0'] },
  { id: 'sunset', name: 'Sunset', category: 'Retro', params: { temp: 0.45, tint: 0.2, hueDeg: -8, saturation: 1.2, ...split([0.3, 0.1, 0.3], [1, 0.5, 0.3], 0.3) }, swatch: ['#ff6a3d', '#8a2a6a'] },
  // Mono
  { id: 'bw', name: 'B&W', category: 'Mono', params: { mono: 1, contrast: 0.12 }, swatch: ['#202020', '#e0e0e0'] },
  { id: 'noir', name: 'Noir', category: 'Mono', params: { mono: 1, contrast: 0.45, shadows: -0.25, highlights: 0.1, vignette: 0.5, grain: 0.15 }, swatch: ['#000000', '#c0c0c0'] },
  { id: 'sepia', name: 'Sepia', category: 'Mono', params: { sepia: 1, contrast: 0.05, fade: 0.1, vignette: 0.2 }, swatch: ['#704a2a', '#e0c8a0'] },
  { id: 'warm-mono', name: 'Warm Mono', category: 'Mono', params: { mono: 1, fade: 0.3, ...split([0.3, 0.25, 0.2], [1, 0.9, 0.75], 0.35) }, swatch: ['#4a4038', '#e8dcc8'] },
  // Cool
  { id: 'cool', name: 'Cool', category: 'Cool', params: { temp: -0.35, tint: -0.03, highlights: 0.05 }, swatch: ['#70a8ff', '#d0e8ff'] },
  { id: 'arctic', name: 'Arctic', category: 'Cool', params: { temp: -0.5, saturation: 0.7, brightness: 0.1, highlights: 0.1, fade: 0.1 }, swatch: ['#b0d8ff', '#ffffff'] },
];

export const FILTER_IDS: readonly string[] = FILTERS.map((f) => f.id);
const byId = new Map(FILTERS.map((f) => [f.id, f] as const));
export const getFilter = (id: string): FilterDef | undefined => byId.get(id);
export const filtersInCategory = (c: FilterCategory): FilterDef[] => FILTERS.filter((f) => f.category === c);
export const DEFAULT_FILTER_INTENSITY = 0.8;
