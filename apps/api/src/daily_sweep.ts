/** The daily cleanup: unreferenced contents, expired sessions and account tokens. */
import type { AppDatabase } from './db/client.js';
import { purgeExpiredLogins } from './auth/session.js';
import { sweepContents } from './storage/content_sweep.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Sweeps once a day, starting an hour after the start, and logs what it deleted. */
export function scheduleDailySweep(db: AppDatabase): () => void {
  const run = async () => {
    try {
      const result = await sweepContents(db);
      // Only the instance that got the sweep's lock purges, so the others don't repeat it.
      if (!result.ran) return;
      console.log(
        `Content sweep: ${result.rows} unreferenced contents (${result.bytes} bytes) deleted.`,
      );
      const purged = await purgeExpiredLogins(db);
      console.log(
        `Login purge: ${purged.sessions} expired sessions, ${purged.tokens} expired account tokens and ${purged.unverifiedEmails} unverified emails deleted.`,
      );
    } catch (error) {
      console.error('Daily sweep failed:', error);
    }
  };
  const first = setTimeout(() => void run(), HOUR_MS);
  const daily = setInterval(() => void run(), DAY_MS);
  first.unref();
  daily.unref();
  return () => {
    clearTimeout(first);
    clearInterval(daily);
  };
}
