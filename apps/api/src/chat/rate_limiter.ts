/** Per-session, per-IP, and per-subnet request limits of the chat. */
import type { WindowLimit } from '../auth/throttle.js';
import { Throttle } from '../auth/throttle.js';

export { coarseNetworkOf, networkOf } from '../auth/throttle.js';

/** Multiplier for the coarse (/24 IPv4, /48 IPv6) subnet cap relative to the /64 IP limit. */
const COARSE_SUBNET_FACTOR = 2;

/** Limits chat requests per session, per IP (/64), and per coarse subnet (/48 or /24). */
export class ChatRateLimiter {
  private readonly throttle: Throttle;
  private readonly coarseIpLimit: WindowLimit;

  constructor(
    private readonly limits: { session: WindowLimit; ip: WindowLimit },
    clock: () => number = Date.now,
  ) {
    this.throttle = new Throttle(clock);
    this.coarseIpLimit = {
      perMinute: limits.ip.perMinute * COARSE_SUBNET_FACTOR,
      perHour: limits.ip.perHour * COARSE_SUBNET_FACTOR,
    };
  }

  /**
   * The seconds until the request may be sent, or 0 if it may, in which case it is counted.
   * Anonymous session IDs are scoped to the caller's IP bucket so client-chosen UUIDs cannot
   * collide with authenticated sessions or span addresses.
   */
  check(sessionId: string, ip: string, authenticated = true): number {
    const ipKey = this.throttle.ipKey(ip);
    const sessionKey = authenticated
      ? `session:auth:${sessionId}`
      : `session:anon:${ipKey}:${sessionId}`;
    return this.throttle.check([
      [sessionKey, this.limits.session],
      [ipKey, this.limits.ip],
      [this.throttle.coarseIpKey(ip), this.coarseIpLimit],
    ]);
  }
}
