// shared/commands/types.ts — W1. Command contract (SPEC §6.4). Re-exported by src/store/project.ts.
import type { ID, Project } from '../model/types.ts';
import type { EditDefaults } from '../model/defaults.ts';
import { DEFAULT_EDIT_DEFAULTS } from '../model/defaults.ts';
import { newId } from '../model/ids.ts';

export interface CommandCtx {
  newId(): ID;
  now(): string;
  settings: EditDefaults;
  /** Current timeline selection (clip ids); used to resolve 'auto' targets. Filled by the store. */
  selection?: readonly ID[];
}
export interface CommandResult { ok: boolean; error?: string; createdIds?: ID[] }
export type Command<A> = (draft: Project, args: A, ctx: CommandCtx) => void | CommandResult;

export type DeepPartial<T> = T extends readonly (infer _U)[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export function defaultCtx(overrides: Partial<CommandCtx> = {}): CommandCtx {
  return { newId, now: () => new Date().toISOString(), settings: DEFAULT_EDIT_DEFAULTS, selection: [], ...overrides };
}

export const ok = (createdIds?: ID[]): CommandResult => (createdIds ? { ok: true, createdIds } : { ok: true });
export const fail = (error: string): CommandResult => ({ ok: false, error });
