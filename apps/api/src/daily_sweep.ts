/** The daily cleanup: unreferenced contents, expired sessions and account tokens. */
import type { AppDatabase } from './db/client.js';
import { purgeExpiredLogins } from './auth/session.js';
import { takeContentStats } from './storage/content_store.js';
import { sweepContents } from './storage/content_sweep.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Sweeps once a day, starting an hour after the start, and logs what it deleted. */
export function scheduleDailySweep(db: AppDatabase): () => void {
  const run = async () => {
    try {
      const result = await sweepContents(db);
      const stats = takeContentStats();
      const total = stats.created + stats.reused;
      const reuse = total > 0 ? Math.round((100 * stats.reused) / total) : 0;
      // Only the instance that got the sweep's lock purges, so the others don't repeat it.
      if (!result.ran) return;
      console.log(
        `Content sweep: ${result.rows} unreferenced contents (${result.bytes} bytes) deleted; ` +
          `${stats.created} new and ${stats.reused} reused contents since the last sweep (${reuse} % reused).`,
      );
      const purged = await purgeExpiredLogins(db);
      console.log(
        `Login purge: ${purged.sessions} expired sessions and ${purged.tokens} expired account tokens deleted.`,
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
