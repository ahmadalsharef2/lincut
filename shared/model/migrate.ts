// shared/model/migrate.ts — W1. Project file migrations (SPEC §12). v1 is the identity plus validation/repair.
import type { Project } from './types.ts';
import { SCHEMA_VERSION } from './types.ts';
import { createProject, defaultCanvas, defaultEditorPrefs } from './defaults.ts';
import { normalize } from '../commands/normalize.ts';

export class ProjectFormatError extends Error {}

/** true when the file was written by a newer LinCut (open read-only). */
export function isFutureVersion(raw: unknown): boolean {
  const v = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
  return typeof v === 'number' && v > SCHEMA_VERSION;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Parse/upgrade a raw project.json value into a valid Project. Throws ProjectFormatError when unusable.
 *  Future versions are returned unchanged (the caller opens them read-only). */
export function migrate(raw: unknown): Project {
  const obj = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
  if (!isObj(obj)) throw new ProjectFormatError('Project file is not a JSON object');
  if (isFutureVersion(obj)) return obj as unknown as Project;
  if (typeof obj.id !== 'string' || !obj.id) throw new ProjectFormatError('Project has no id');
  const version = typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 1;
  let p = obj as unknown as Project;
  // v(n) → v(n+1) steps go here as the schema evolves.
  if (version < 1) p = { ...p, schemaVersion: 1 };
  return repair(p);
}

/** Fill missing top-level fields with defaults and normalize (deep copy; the input is not mutated). */
export function repair(input: Project): Project {
  const p = JSON.parse(JSON.stringify(input)) as Project;
  const fresh = createProject({ id: p.id, name: p.name || 'Untitled', now: p.createdAt || new Date().toISOString() });
  p.schemaVersion = SCHEMA_VERSION;
  if (typeof p.name !== 'string' || !p.name) p.name = fresh.name;
  if (typeof p.createdAt !== 'string') p.createdAt = fresh.createdAt;
  if (typeof p.modifiedAt !== 'string') p.modifiedAt = p.createdAt;
  p.canvas = { ...defaultCanvas(), ...(isObj(p.canvas) ? p.canvas : {}) };
  if (!isObj(p.canvas.fps) || !(p.canvas.fps.num > 0) || !(p.canvas.fps.den > 0)) p.canvas.fps = { num: 30, den: 1 };
  if (!(p.canvas.width > 0) || !(p.canvas.height > 0)) { p.canvas.width = 1920; p.canvas.height = 1080; }
  p.editor = { ...defaultEditorPrefs(), ...(isObj(p.editor) ? p.editor : {}) };
  if (!isObj(p.assets)) p.assets = {};
  if (!isObj(p.tracks)) p.tracks = {};
  if (!isObj(p.clips)) p.clips = {};
  if (!isObj(p.transitions)) p.transitions = {};
  if (!Array.isArray(p.markers)) p.markers = [];
  if (!Array.isArray(p.visualTrackOrder)) p.visualTrackOrder = [];
  if (!Array.isArray(p.audioTrackOrder)) p.audioTrackOrder = [];
  if (p.cover === undefined) p.cover = null;
  if (p.mediaPolicy !== 'copy') p.mediaPolicy = 'reference';
  normalize(p);
  return p;
}
