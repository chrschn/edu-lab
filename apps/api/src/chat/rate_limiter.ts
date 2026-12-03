/** Per-session and per-IP request limits of the chat. */
import type { WindowLimit } from '../auth/throttle.js';
import { Throttle } from '../auth/throttle.js';

export { networkOf } from '../auth/throttle.js';

/** Limits chat requests per session and per IP. */
export class ChatRateLimiter {
  private readonly throttle: Throttle;

  constructor(
    private readonly limits: { session: WindowLimit; ip: WindowLimit },
    clock: () => number = Date.now,
  ) {
    this.throttle = new Throttle(clock);
  }

  /** The seconds until the request may be sent, or 0 if it may, in which case it is counted. */
  check(sessionId: string, ip: string): number {
    return this.throttle.check([
      [`session:${sessionId}`, this.limits.session],
      [this.throttle.ipKey(ip), this.limits.ip],
    ]);
  }
}
