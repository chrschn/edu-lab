import * as crypto from 'node:crypto';

const MAX_CONCURRENT_SCRYPT = 8;
let activeScrypt = 0;
const scryptQueue: Array<() => void> = [];

/** Derives a 64-byte scrypt key asynchronously on libuv's worker pool, with bounded concurrency. */
async function deriveScryptKey(password: string, salt: string): Promise<Buffer> {
  if (activeScrypt >= MAX_CONCURRENT_SCRYPT) {
    await new Promise<void>((resolve) => scryptQueue.push(resolve));
  } else {
    activeScrypt++;
  }
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(password, salt, 64, (err, derived) => {
        if (err) reject(err);
        else resolve(derived);
      });
    });
  } finally {
    const next = scryptQueue.shift();
    if (next) next();
    else activeScrypt--;
  }
}

/** The legacy Open Roberta password digest, `SHA1(salt || UTF8(password))` as lowercase hex. */
export function computeLegacySha1Hex(saltHex: string, plaintextPassword: string): string {
  const saltBytes = Buffer.from(saltHex, 'hex');
  const passBytes = Buffer.from(plaintextPassword, 'utf8');
  return crypto.createHash('sha1').update(saltBytes).update(passBytes).digest('hex').toLowerCase();
}

/** Hashes a password asynchronously with `scrypt`. */
export async function hashPassword(plaintextPassword: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await deriveScryptKey(plaintextPassword, salt)).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/** Wraps a legacy `<salt>:<sha1>` password entry into a `scrypt-over-sha1` hash. */
export function wrapLegacyPasswordHash(legacySaltColonSha1: string): {
  passwordHash: string;
  legacySaltHex: string;
  hashAlgorithm: 'scrypt-over-sha1';
} {
  const [rawSalt, rawSha1] = legacySaltColonSha1.split(':');
  const legacySaltHex = (rawSalt || '').toLowerCase();
  const sha1Hex = (rawSha1 || '').toLowerCase();
  // The SHA-1 digest is hashed again, so migration needs no plaintext password.
  const outerSalt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(sha1Hex, outerSalt, 64).toString('hex');
  return {
    passwordHash: `scrypt-over-sha1$${outerSalt}$${derived}`,
    legacySaltHex,
    hashAlgorithm: 'scrypt-over-sha1',
  };
}

/** Verifies a password against its stored hash, and tells whether to rehash it with `scrypt`. */
export async function verifyPassword(
  plaintextPassword: string,
  storedPasswordHash: string,
  legacySaltHex?: string | null,
): Promise<{ valid: boolean; needsRehashUpgrade: boolean }> {
  const parts = storedPasswordHash.split('$');
  const algo = parts[0];

  if (algo === 'scrypt' && parts.length === 3) {
    const [, salt, expectedHex] = parts;
    const actual = await deriveScryptKey(plaintextPassword, salt);
    const expected = Buffer.from(expectedHex, 'hex');
    const valid = actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    return { valid, needsRehashUpgrade: false };
  }

  if (algo === 'scrypt-over-sha1' && parts.length === 3 && legacySaltHex) {
    const [, outerSalt, expectedHex] = parts;
    const intermediateSha1Hex = computeLegacySha1Hex(legacySaltHex, plaintextPassword);
    const actual = await deriveScryptKey(intermediateSha1Hex, outerSalt);
    const expected = Buffer.from(expectedHex, 'hex');
    const valid = actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    // A migrated account is upgraded to plain `scrypt` on its first successful login.
    return { valid, needsRehashUpgrade: valid };
  }

  return { valid: false, needsRehashUpgrade: false };
}
