// shared/model/ids.ts — W1. Model ids: nanoid(12) over an alphanumeric alphabet
// (no '-'/'_' so ids are safe inside `effect.<id>.<param>` paths, CSS selectors and file names).
import { customAlphabet } from 'nanoid';
import type { ID } from './types.ts';

const gen = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', 12);

export const newId = (): ID => gen();
