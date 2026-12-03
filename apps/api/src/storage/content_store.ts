/** Programs and configurations stored once per canonical content, under its SHA-256. */
import * as crypto from 'node:crypto';
import * as zlib from 'node:zlib';
import { canonicalJson, canonicalProgramDocument, countBlocks } from '@edulab/core-ast';
import type {
  ConfigurationModel,
  ContentKind,
  ProgramDocument,
  SharedProgram,
} from '@edulab/protocol';
import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { contents } from '../db/schema.js';

/** A database or an open transaction on it. */
export type Queryable = AppDatabase | Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

/** How many stored contents were new, and how many already existed, since the last reset. */
export interface ContentStats {
  created: number;
  reused: number;
}

const stats: ContentStats = { created: 0, reused: 0 };

/** Returns the counts of new and reused contents, and starts counting anew. */
export function takeContentStats(): ContentStats {
  const taken = { ...stats };
  stats.created = 0;
  stats.reused = 0;
  return taken;
}

/** Returns `value` as gzipped JSON. */
export function packJson(value: unknown): Buffer {
  return zlib.gzipSync(JSON.stringify(value));
}

/** Returns the value of gzipped JSON. */
export function unpackJson(packed: Buffer): unknown {
  return JSON.parse(zlib.gunzipSync(packed).toString('utf8'));
}

/** Stores a canonical value unless it exists, and returns its hash. */
async function storeCanonical(
  db: Queryable,
  kind: ContentKind,
  robot: string,
  value: unknown,
  blockCount: number,
): Promise<string> {
  const json = canonicalJson(value);
  const hash = crypto.createHash('sha256').update(json).digest('hex');
  const inserted = await db
    .insert(contents)
    .values({
      hash,
      kind,
      robot,
      content: zlib.gzipSync(json),
      byteSize: json.length,
      blockCount,
    })
    .onConflictDoNothing()
    .returning({ hash: contents.hash });
  if (inserted.length > 0) stats.created++;
  else stats.reused++;
  return hash;
}

/** Stores the canonical form of a program and returns its hash and block count. */
export async function storeProgramContent(
  db: Queryable,
  program: SharedProgram | ProgramDocument,
): Promise<{ hash: string; blockCount: number }> {
  const document = canonicalProgramDocument(program);
  const blockCount = countBlocks(document.program);
  const hash = await storeCanonical(db, 'program', document.robot, document, blockCount);
  return { hash, blockCount };
}

/** Stores a configuration and returns its hash. */
export function storeConfigurationContent(
  db: Queryable,
  robot: string,
  configuration: ConfigurationModel,
): Promise<string> {
  return storeCanonical(db, 'configuration', robot, configuration, 0);
}

/** Returns the stored value of `hash`, or undefined if there is none. */
export async function readContent(db: Queryable, hash: string): Promise<unknown> {
  const [row] = await db
    .select({ content: contents.content })
    .from(contents)
    .where(eq(contents.hash, hash));
  return row ? unpackJson(row.content) : undefined;
}

/** Whether `error` is PostgreSQL's foreign key violation. */
function isForeignKeyViolation(error: unknown): boolean {
  const code = (e: unknown): unknown =>
    typeof e === 'object' && e !== null && 'code' in e ? e.code : undefined;
  const cause =
    typeof error === 'object' && error !== null && 'cause' in error ? error.cause : undefined;
  return code(error) === '23503' || code(cause) === '23503';
}

/**
 * Runs `write`, which stores a content and inserts a row referencing it, in a transaction. The
 * content sweep may delete the content between the two; then the write is retried once.
 */
export async function writeWithContent<T>(
  db: AppDatabase,
  write: (tx: Queryable) => Promise<T>,
): Promise<T> {
  try {
    return await db.transaction(write);
  } catch (error) {
    if (!isForeignKeyViolation(error)) throw error;
    return db.transaction(write);
  }
}
