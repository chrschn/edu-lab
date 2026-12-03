/** Class codes: short, globally unique handles of groups, never handed out twice. */
import * as crypto from 'node:crypto';
import { CLASS_CODE_ALPHABET } from '@edulab/protocol';
import type { Queryable } from '../storage/content_store.js';
import { usedClassCodes } from '../db/schema.js';

/** Returns a random code of 3 consonants and 3 digits, e.g. `FXK427`. */
export function randomClassCode(): string {
  const letters = Array.from(
    { length: 3 },
    () => CLASS_CODE_ALPHABET[crypto.randomInt(CLASS_CODE_ALPHABET.length)],
  ).join('');
  return `${letters}${String(crypto.randomInt(1000)).padStart(3, '0')}`;
}

/** Reserves a class code that no group ever had. */
export async function reserveClassCode(db: Queryable): Promise<string> {
  // 8 million codes, so a free one is found within a few tries for a long time.
  for (;;) {
    const code = randomClassCode();
    const reserved = await db
      .insert(usedClassCodes)
      .values({ classCode: code })
      .onConflictDoNothing()
      .returning();
    if (reserved.length > 0) return code;
  }
}
