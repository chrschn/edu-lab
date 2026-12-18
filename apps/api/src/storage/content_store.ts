/** Programs and configurations stored once per canonical content, under its SHA-256. */
import * as crypto from 'node:crypto';
import * as util from 'node:util';
import * as zlib from 'node:zlib';
import { canonicalJson, canonicalProgramDocument, countBlocks } from '@edulab/core-ast';
import type {
  ConfigurationModel,
  ContentKind,
  ProgramDocument,
  SharedProgram,
} from '@edulab/protocol';
import { eq, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { configurations, contents, programVersions, programs } from '../db/schema.js';

const gzipAsync = util.promisify(zlib.gzip);
const gunzipAsync = util.promisify(zlib.gunzip);

/** Hard cap on decompressed JSON payloads read from the database. */
const MAX_UNPACKED_BYTES = 2 * 1024 * 1024;

export const MAX_PROGRAMS_PER_USER = 200;
export const MAX_CONFIGURATIONS_PER_USER = 100;
export const MAX_STORAGE_BYTES_PER_USER = 50 * 1024 * 1024;
/** Hourly per-user byte-write budget to bound unreferenced `contents` churn between sweeps. */
export const MAX_WRITE_BYTES_PER_HOUR = 50 * 1024 * 1024;

/** A database or an open transaction on it. */
export type Queryable = AppDatabase | Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

export interface PreparedCanonicalContent {
  kind: ContentKind;
  robot: string;
  json: string;
  hash: string;
  byteSize: number;
  blockCount: number;
}

/** Returns `value` as gzipped JSON without blocking the event loop. */
export async function packJson(value: unknown): Promise<Buffer> {
  return gzipAsync(JSON.stringify(value));
}

/** Returns the value of gzipped JSON, enforcing a maximum uncompressed byte length. */
export async function unpackJson(packed: Buffer): Promise<unknown> {
  const raw = await gunzipAsync(packed, { maxOutputLength: MAX_UNPACKED_BYTES });
  return JSON.parse(raw.toString('utf8'));
}

function prepareCanonical(
  kind: ContentKind,
  robot: string,
  value: unknown,
  blockCount: number,
): PreparedCanonicalContent {
  const json = canonicalJson(value);
  const hash = crypto.createHash('sha256').update(json).digest('hex');
  return {
    kind,
    robot,
    json,
    hash,
    byteSize: Buffer.byteLength(json, 'utf8'),
    blockCount,
  };
}

/** Prepares canonical program metadata and byte size before acquiring a DB quota lock. */
export function prepareProgramContent(
  program: SharedProgram | ProgramDocument,
): PreparedCanonicalContent {
  const document = canonicalProgramDocument(program);
  const blockCount = countBlocks(document.program);
  return prepareCanonical('program', document.robot, document, blockCount);
}

/** Prepares canonical configuration metadata and byte size before acquiring a DB quota lock. */
export function prepareConfigurationContent(
  robot: string,
  configuration: ConfigurationModel,
): PreparedCanonicalContent {
  return prepareCanonical('configuration', robot, configuration, 0);
}

/** Persists a prepared canonical entry unless it already exists. */
export async function storePreparedContent(
  db: Queryable,
  prepared: PreparedCanonicalContent,
): Promise<string> {
  const compressed = await gzipAsync(prepared.json);
  await db
    .insert(contents)
    .values({
      hash: prepared.hash,
      kind: prepared.kind,
      robot: prepared.robot,
      content: compressed,
      byteSize: prepared.byteSize,
      blockCount: prepared.blockCount,
    })
    .onConflictDoNothing();
  return prepared.hash;
}

/** Stores the canonical form of a program and returns its hash and block count. */
export async function storeProgramContent(
  db: Queryable,
  program: SharedProgram | ProgramDocument,
): Promise<{ hash: string; blockCount: number; byteSize: number }> {
  const prepared = prepareProgramContent(program);
  await storePreparedContent(db, prepared);
  return { hash: prepared.hash, blockCount: prepared.blockCount, byteSize: prepared.byteSize };
}

/** Stores a configuration and returns its hash. */
export async function storeConfigurationContent(
  db: Queryable,
  robot: string,
  configuration: ConfigurationModel,
): Promise<string> {
  const prepared = prepareConfigurationContent(robot, configuration);
  return storePreparedContent(db, prepared);
}

/** Serializes concurrent storage-quota checks and mutations for `ownerId` inside a transaction. */
export async function lockUserStorageQuota(tx: Queryable, ownerId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`);
}

/** Checks per-user program count, configuration count, and combined storage byte quotas. */
export async function checkUserStorageQuota(
  db: Queryable,
  ownerId: string,
  opts: {
    creatingProgram?: boolean;
    creatingConfiguration?: boolean;
    additionalBytes?: number;
  } = {},
): Promise<boolean> {
  const [programStats] = await db
    .select({
      count: sql<number>`count(*)::int`,
      draftBytes: sql<number>`coalesce(sum(octet_length(${programs.draft})), 0)::int`,
    })
    .from(programs)
    .where(eq(programs.ownerId, ownerId));
  if (opts.creatingProgram && (programStats?.count ?? 0) >= MAX_PROGRAMS_PER_USER) return false;

  const [configStats] = await db
    .select({
      count: sql<number>`count(*)::int`,
      configBytes: sql<number>`coalesce(sum(${contents.byteSize}), 0)::int`,
    })
    .from(configurations)
    .innerJoin(contents, eq(contents.hash, configurations.contentHash))
    .where(eq(configurations.ownerId, ownerId));
  if (opts.creatingConfiguration && (configStats?.count ?? 0) >= MAX_CONFIGURATIONS_PER_USER) {
    return false;
  }

  const [versionStats] = await db
    .select({
      versionBytes: sql<number>`coalesce(sum(${contents.byteSize}), 0)::int`,
    })
    .from(programVersions)
    .innerJoin(programs, eq(programs.id, programVersions.programId))
    .innerJoin(contents, eq(contents.hash, programVersions.contentHash))
    .where(eq(programs.ownerId, ownerId));

  const totalBytes =
    (programStats?.draftBytes ?? 0) +
    (configStats?.configBytes ?? 0) +
    (versionStats?.versionBytes ?? 0) +
    (opts.additionalBytes ?? 0);
  return totalBytes <= MAX_STORAGE_BYTES_PER_USER;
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
