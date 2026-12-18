import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres';
import { migrate as migrateNodePg } from 'drizzle-orm/node-postgres/migrator';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import * as schema from './schema.js';

export type AppDatabase = PgliteDatabase<typeof schema>;

const PG_UNIQUE_VIOLATION = '23505';

/** Whether `error` is a PostgreSQL `unique_violation` (`23505`), directly or wrapped by Drizzle. */
export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ('code' in error && error.code === PG_UNIQUE_VIOLATION) return true;
  if ('cause' in error && typeof error.cause === 'object' && error.cause !== null) {
    return 'code' in error.cause && error.cause.code === PG_UNIQUE_VIOLATION;
  }
  return false;
}

const MIGRATIONS_FOLDER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../drizzle',
);

export interface DatabaseConnection {
  db: AppDatabase;
  close(): Promise<void>;
}

/** Connects to PostgreSQL or an embedded PGlite and applies the pending migrations. */
export async function createDatabaseClient(
  connectionStringOrDir = process.env.DATABASE_URL || 'memory://',
): Promise<DatabaseConnection> {
  if (
    connectionStringOrDir.startsWith('postgres://') ||
    connectionStringOrDir.startsWith('postgresql://')
  ) {
    const pool = new pg.Pool({ connectionString: connectionStringOrDir });
    const pgDb = drizzleNodePg(pool, { schema });
    await migrateNodePg(pgDb, { migrationsFolder: MIGRATIONS_FOLDER });
    return {
      db: pgDb as unknown as AppDatabase,
      close: () => pool.end(),
    };
  }

  if (connectionStringOrDir === 'memory://') {
    return openPglite(new PGlite());
  }
  // PGlite creates only the data directory itself, not its parents.
  if (!/^[a-z]+:\/\//.test(connectionStringOrDir)) {
    fs.mkdirSync(path.dirname(path.resolve(connectionStringOrDir)), { recursive: true });
  }
  return openPglite(new PGlite(connectionStringOrDir));
}

async function openPglite(pglite: PGlite): Promise<DatabaseConnection> {
  const db = drizzlePglite(pglite, { schema });
  await migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return {
    db,
    close: () => pglite.close(),
  };
}
