/** Picture passwords of group members: a few pictures, tapped in order. */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PictureId } from '@edulab/protocol';
import { PICTURE_IDS, PICTURE_PASSWORD_LENGTH, PicturePasswordSchema } from '@edulab/protocol';
import { hashPassword, verifyPassword } from './password.js';

/** Returns random pictures; the same picture may come more than once. */
export function randomPicturePassword(): PictureId[] {
  return Array.from(
    { length: PICTURE_PASSWORD_LENGTH },
    () => PICTURE_IDS[crypto.randomInt(PICTURE_IDS.length)],
  );
}

/** Hashes a picture password like a typed one. */
export function hashPicturePassword(pictures: readonly PictureId[]): Promise<string> {
  return hashPassword(pictures.join(' '));
}

/** Whether `pictures` match the stored hash. */
export async function verifyPicturePassword(
  pictures: readonly PictureId[],
  hash: string,
): Promise<boolean> {
  return (await verifyPassword(pictures.join(' '), hash)).valid;
}

/** Length of the AES-256-GCM key that encrypts picture passwords for reprinting cards. */
export const PICTURE_KEY_BYTES = 32;

/** Encrypts a picture password as `<iv>.<tag>.<ciphertext>`, each base64url. */
export function sealPicturePassword(pictures: readonly PictureId[], key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(pictures.join(' '), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}

/** Decrypts a sealed picture password, or returns undefined if the key doesn't fit. */
export function openPicturePassword(secret: string, key: Buffer): PictureId[] | undefined {
  const [iv, tag, data] = secret.split('.').map((part) => Buffer.from(part, 'base64url'));
  if (!iv || !tag || !data) return undefined;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const text = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const pictures = PicturePasswordSchema.safeParse(text.split(' '));
    return pictures.success ? pictures.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The picture key from `EDU_LAB_PICTURE_KEY` (base64), else from `keyFile` (created on first use
 * only when `allowCreate` is true). Keep it out of database backups.
 */
export function loadPictureKey(keyFile: string, allowCreate = true): Buffer {
  const fromEnv = process.env.EDU_LAB_PICTURE_KEY;
  if (fromEnv) {
    const key = Buffer.from(fromEnv, 'base64');
    if (key.length !== PICTURE_KEY_BYTES) {
      throw new Error(`EDU_LAB_PICTURE_KEY must be ${PICTURE_KEY_BYTES} bytes in base64.`);
    }
    return key;
  }
  if (fs.existsSync(keyFile)) {
    const key = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'base64');
    if (key.length !== PICTURE_KEY_BYTES) throw new Error(`${keyFile} holds no valid picture key.`);
    return key;
  }
  if (!allowCreate) {
    throw new Error(
      `EDU_LAB_PICTURE_KEY or an existing key file (${keyFile}) is required outside --dev.`,
    );
  }
  const key = crypto.randomBytes(PICTURE_KEY_BYTES);
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, `${key.toString('base64')}\n`, { mode: 0o600 });
  console.log(`Created the picture key in ${keyFile}.`);
  return key;
}
