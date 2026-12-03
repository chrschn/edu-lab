/** Picture passwords of group members: a few pictures, tapped in order. */
import * as crypto from 'node:crypto';
import type { PictureId } from '@edulab/protocol';
import { PICTURE_IDS, PICTURE_PASSWORD_LENGTH } from '@edulab/protocol';
import { hashPassword, verifyPassword } from './password.js';

/** Returns random pictures; the same picture may come more than once. */
export function randomPicturePassword(): PictureId[] {
  return Array.from(
    { length: PICTURE_PASSWORD_LENGTH },
    () => PICTURE_IDS[crypto.randomInt(PICTURE_IDS.length)],
  );
}

/** Hashes a picture password like a typed one. */
export function hashPicturePassword(pictures: readonly PictureId[]): string {
  return hashPassword(pictures.join(' '));
}

/** Whether `pictures` match the stored hash. */
export function verifyPicturePassword(pictures: readonly PictureId[], hash: string): boolean {
  return verifyPassword(pictures.join(' '), hash).valid;
}
