// System font families via `fc-list : family style` (SPEC §10.6).
import fs from 'node:fs';
import path from 'node:path';
import type { FontFamily } from '../../../shared/ipc.ts';
import { run } from './ffmpeg.ts';
import { rendererDistDir } from '../paths.ts';

let cache: FontFamily[] | null = null;

export function parseFcList(text: string): FontFamily[] {
  const map = new Map<string, Set<string>>();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const [famPart, stylePart = ''] = line.split(':style=');
    const family = famPart.replace(/^:/, '').split(',')[0]?.trim();
    if (!family) continue;
    const styles = map.get(family) ?? new Set<string>();
    const style = stylePart.split(',')[0]?.trim();
    if (style) styles.add(style);
    map.set(family, styles);
  }
  return [...map.entries()]
    .map(([family, styles]) => ({ family, styles: [...styles].sort(), source: 'system' as const }))
    .sort((a, b) => a.family.localeCompare(b.family));
}

/** Bundled OFL fonts (assets/fonts/<Family>-<Style>.woff2) shipped next to the renderer, when present. */
function bundledFonts(): FontFamily[] {
  const dirs = [path.resolve(rendererDistDir, '../assets/fonts'), path.join(rendererDistDir, 'assets/fonts')];
  const map = new Map<string, Set<string>>();
  for (const dir of dirs) {
    let names: string[] = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const n of names) {
      const m = /^(.+?)(?:-([A-Za-z]+))?\.(woff2|ttf|otf)$/.exec(n);
      if (!m) continue;
      const family = m[1].replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
      const set = map.get(family) ?? new Set<string>();
      set.add(m[2] ?? 'Regular');
      map.set(family, set);
    }
  }
  return [...map.entries()].map(([family, s]) => ({ family, styles: [...s].sort(), source: 'bundled' as const }));
}

export async function listFonts(): Promise<FontFamily[]> {
  if (cache) return cache;
  let system: FontFamily[] = [];
  try {
    const r = await run('fc-list', [':', 'family', 'style'], { timeoutMs: 15_000 });
    if (r.code === 0) system = parseFcList(r.stdout.toString('utf8'));
  } catch { /* fontconfig missing */ }
  const bundled = bundledFonts();
  const names = new Set(bundled.map((f) => f.family));
  cache = [...bundled, ...system.filter((f) => !names.has(f.family))];
  return cache;
}
