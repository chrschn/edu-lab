/** The class codes this browser last logged in with, kept in `localStorage` for quick logins. */

import { normalizeClassCode } from '@edulab/protocol';

const STORAGE_KEY = 'edu-recent-groups';
const MAX_RECENT_GROUPS = 5;

/** `localStorage`, or undefined where the browser refuses it, e.g. in private windows. */
function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function write(codes: string[]): void {
  try {
    if (codes.length) storage()?.setItem(STORAGE_KEY, JSON.stringify(codes));
    else storage()?.removeItem(STORAGE_KEY);
  } catch {
    // Without storage, the codes are simply not remembered.
  }
}

/** The remembered class codes, normalized, most recent first. */
export function recentGroups(): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(storage()?.getItem(STORAGE_KEY) ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const codes = parsed
    .filter((code): code is string => typeof code === 'string')
    .map(normalizeClassCode)
    .filter((code) => code.length === 6);
  return [...new Set(codes)].slice(0, MAX_RECENT_GROUPS);
}

/** Puts a class code first, dropping the oldest beyond five. */
export function rememberGroup(classCode: string): string[] {
  const code = normalizeClassCode(classCode);
  const codes = [code, ...recentGroups().filter((c) => c !== code)].slice(0, MAX_RECENT_GROUPS);
  write(codes);
  return codes;
}

/** Removes a class code, e.g. one the user dismissed or that no longer exists. */
export function forgetGroup(classCode: string): string[] {
  const code = normalizeClassCode(classCode);
  const codes = recentGroups().filter((c) => c !== code);
  write(codes);
  return codes;
}
