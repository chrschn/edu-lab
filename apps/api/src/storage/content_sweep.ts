/** Deletes stored contents that no version or configuration refers to any more. */
import { sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Contents younger than this stay, since their reference may still be on its way. */
export const SWEEP_GRACE_MS = DAY_MS;

const BATCH_SIZE = 1000;

/** Any number, the same in every API instance, so only one of them sweeps at a time. */
const SWEEP_LOCK_ID = 7_310_442;

export interface SweepResult {
  rows: number;
  bytes: number;
  /** False if another instance was sweeping. */
  ran: boolean;
}

/** Deletes unreferenced contents created before `now - graceMs`, in batches. */
export async function sweepContents(
  db: AppDatabase,
  now: Date = new Date(),
  graceMs: number = SWEEP_GRACE_MS,
): Promise<SweepResult> {
  const cutoff = new Date(now.getTime() - graceMs).toISOString();
  return db.transaction(async (tx) => {
    const lock = await tx.execute<{ locked: boolean }>(
      sql`SELECT pg_try_advisory_xact_lock(${SWEEP_LOCK_ID}) AS locked`,
    );
    if (!lock.rows[0]?.locked) return { rows: 0, bytes: 0, ran: false };
    const result: SweepResult = { rows: 0, bytes: 0, ran: true };
    for (;;) {
      // A reference inserted meanwhile holds a lock on its content, so RESTRICT keeps it.
      const deleted = await tx.execute<{ byte_size: number }>(sql`
        DELETE FROM contents WHERE hash IN (
          SELECT c.hash FROM contents c
          WHERE c.created_at < ${cutoff}
            AND NOT EXISTS (SELECT 1 FROM program_versions v WHERE v.content_hash = c.hash)
            AND NOT EXISTS (SELECT 1 FROM configurations k WHERE k.content_hash = c.hash)
          LIMIT ${BATCH_SIZE}
        ) RETURNING byte_size`);
      result.rows += deleted.rows.length;
      result.bytes += deleted.rows.reduce((sum, row) => sum + Number(row.byte_size), 0);
      if (deleted.rows.length < BATCH_SIZE) return result;
    }
  });
}
