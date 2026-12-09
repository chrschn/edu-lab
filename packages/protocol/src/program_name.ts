/** Program names, which also name the files generated from programs. */
import { z } from 'zod';

/** The longest program name. */
export const PROGRAM_NAME_MAX_LENGTH = 80;

/** The name of a program's files and classes while the program has no name of its own. */
export const UNTITLED_PROGRAM_NAME = 'Program';

/**
 * A program name, which also names the files generated from it: starts with a letter, `_`, `$`
 * or `€`, then letters, digits, `_`, `$`, `€`, `-`, spaces and parentheses. Trailing spaces are
 * dropped.
 */
export const ProgramNameSchema = z
  .string()
  .overwrite((name) => name.trimEnd())
  .max(PROGRAM_NAME_MAX_LENGTH)
  .regex(/^[a-zA-Z_öäüÖÄÜß$€][a-zA-Z0-9_öäüÖÄÜß$€ ()-]*$/);

/** Whether `name`, without trailing spaces, can name a program. */
export function isValidProgramName(name: string): boolean {
  return ProgramNameSchema.safeParse(name).success;
}

/** `name (n)`, with `name` shortened to keep a valid name within the length limit. */
export function numberedProgramName(name: string, n: number): string {
  const suffix = ` (${n})`;
  return `${name.slice(0, PROGRAM_NAME_MAX_LENGTH - suffix.length).trimEnd()}${suffix}`;
}

/** The base name of the files generated from a program named `name`, or from an untitled one. */
export function programFileName(name: string | null): string {
  return name ?? UNTITLED_PROGRAM_NAME;
}
