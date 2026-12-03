/** Request limits in sliding windows, counted in memory under keys that hide the IP. */
import * as crypto from 'node:crypto';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export interface WindowLimit {
  perMinute: number;
  perHour: number;
}

/** Sliding windows of request times per key, for a minute and an hour. */
export class SlidingWindows {
  private readonly times = new Map<string, number[]>();

  /** The seconds until the key may send again, or 0 if it may now. */
  retryAfter(key: string, limit: WindowLimit, now: number): number {
    const times = (this.times.get(key) ?? []).filter((t) => t > now - HOUR_MS);
    this.times.set(key, times);
    const lastMinute = times.filter((t) => t > now - MINUTE_MS);
    if (lastMinute.length >= limit.perMinute) {
      return Math.ceil(((lastMinute[0] ?? now) + MINUTE_MS - now) / 1000);
    }
    if (times.length >= limit.perHour) return Math.ceil(((times[0] ?? now) + HOUR_MS - now) / 1000);
    return 0;
  }

  record(key: string, now: number): void {
    const times = this.times.get(key) ?? [];
    times.push(now);
    this.times.set(key, times);
  }

  /** Drops the keys without a request in the last hour. */
  prune(now: number): void {
    for (const [key, times] of this.times) {
      if (!times.some((t) => t > now - HOUR_MS)) this.times.delete(key);
    }
  }
}

/** The part of an address that identifies a network: IPv6 addresses by their /64 prefix. */
export function networkOf(ip: string): string {
  const address = ip.replace(/%.*$/, '').toLowerCase();
  if (!address.includes(':')) return address;
  // An IPv4 address mapped into IPv6 counts as that IPv4 address.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped?.[1]) return mapped[1];
  const [head = '', tail] = address.split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  // `::` stands for as many zero groups as the address needs to have eight.
  const zeros =
    tail === undefined ? [] : Array<string>(Math.max(0, 8 - headGroups.length - tailGroups.length));
  const groups = [...headGroups, ...zeros.fill('0'), ...tailGroups];
  return groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group || '0', 16).toString(16))
    .join(':');
}

/**
 * Keys for IPs that can't be turned back into addresses: an HMAC with a secret that lives only in
 * memory and changes every day, so not even trying all IPv4 addresses reveals one.
 */
export class IpKeys {
  private secret = crypto.randomBytes(32);
  private secretDay: number;

  /** @param onRotate runs when the secret changes, e.g. to drop keys that can't match again. */
  constructor(
    clock: () => number,
    private readonly onRotate: () => void,
  ) {
    this.secretDay = Math.floor(clock() / DAY_MS);
  }

  key(ip: string, now: number): string {
    const day = Math.floor(now / DAY_MS);
    if (day !== this.secretDay) {
      this.secret = crypto.randomBytes(32);
      this.secretDay = day;
      this.onRotate();
    }
    return `ip:${crypto.createHmac('sha256', this.secret).update(networkOf(ip)).digest('hex')}`;
  }
}

/** Limits requests under several keys at once, e.g. per account and per IP. */
export class Throttle {
  private readonly windows = new SlidingWindows();
  private readonly ipKeys: IpKeys;

  constructor(private readonly clock: () => number = Date.now) {
    // Old IP keys can never match again.
    this.ipKeys = new IpKeys(clock, () => this.windows.prune(Number.POSITIVE_INFINITY));
  }

  /** The key under which `ip` is counted. */
  ipKey(ip: string): string {
    return this.ipKeys.key(ip, this.clock());
  }

  /** The seconds until all keys may send again, or 0 if they may, in which case it is counted. */
  check(keys: Array<[string, WindowLimit]>): number {
    const wait = this.peek(keys);
    if (wait > 0) return wait;
    this.record(keys.map(([key]) => key));
    return 0;
  }

  /** The seconds until all keys may send again, without counting. */
  peek(keys: Array<[string, WindowLimit]>): number {
    const now = this.clock();
    this.windows.prune(now);
    return Math.max(0, ...keys.map(([key, limit]) => this.windows.retryAfter(key, limit, now)));
  }

  /** Counts a request, e.g. a failed login, under each key. */
  record(keys: string[]): void {
    const now = this.clock();
    for (const key of keys) this.windows.record(key, now);
  }
}
