/** Request limits in sliding windows, counted in memory under keys that hide the IP. */
import * as crypto from 'node:crypto';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MAX_THROTTLE_KEYS = 50_000;

export interface WindowLimit {
  perMinute: number;
  perHour: number;
}

/** Sliding windows of request times per key, for a minute and an hour. */
export class SlidingWindows {
  private readonly times = new Map<string, number[]>();
  private lastPruneAt = 0;

  /** The seconds until the key may send again, or 0 if it may now. */
  retryAfter(key: string, limit: WindowLimit, now: number): number {
    const existing = this.times.get(key);
    if (!existing) return 0;
    const times = existing.filter((t) => t > now - HOUR_MS);
    if (times.length === 0) {
      this.times.delete(key);
      return 0;
    }
    this.times.set(key, times);
    const lastMinute = times.filter((t) => t > now - MINUTE_MS);
    if (lastMinute.length >= limit.perMinute) {
      return Math.ceil(((lastMinute[0] ?? now) + MINUTE_MS - now) / 1000);
    }
    if (times.length >= limit.perHour) return Math.ceil(((times[0] ?? now) + HOUR_MS - now) / 1000);
    return 0;
  }

  record(key: string, now: number): void {
    const existing = this.times.get(key);
    if (existing) {
      existing.push(now);
      return;
    }
    if (this.times.size >= MAX_THROTTLE_KEYS) {
      this.prune(now);
      // Prefer evicting an IP key so IP rotation cannot evict an account lockout counter.
      if (this.times.size >= MAX_THROTTLE_KEYS) {
        let victim: string | undefined;
        for (const candidate of this.times.keys()) {
          if (candidate.includes('ip:') || candidate.includes('ip48:')) {
            victim = candidate;
            break;
          }
        }
        victim ??= this.times.keys().next().value;
        if (victim !== undefined) this.times.delete(victim);
      }
    }
    this.times.set(key, [now]);
  }

  /** Removes one recorded entry matching `timestamp`, e.g. when a reserved login succeeds. */
  unrecord(key: string, timestamp: number): void {
    const existing = this.times.get(key);
    if (!existing) return;
    const idx = existing.lastIndexOf(timestamp);
    if (idx < 0) return;
    existing.splice(idx, 1);
    if (existing.length === 0) this.times.delete(key);
  }

  /** Drops the keys without a request in the last hour. */
  prune(now: number): void {
    this.lastPruneAt = now;
    for (const [key, times] of this.times) {
      if (!times.some((t) => t > now - HOUR_MS)) this.times.delete(key);
    }
  }

  /** Prunes at most once per minute to avoid O(N) Map scans on every request. */
  maybePrune(now: number): void {
    if (now - this.lastPruneAt >= MINUTE_MS) this.prune(now);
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

/** Coarser network prefix to curb IPv6 /56 or IPv4 /24 rotation: IPv4 /24, IPv6 /48. */
export function coarseNetworkOf(ip: string): string {
  const net = networkOf(ip);
  if (net.includes(':')) return net.split(':').slice(0, 3).join(':');
  const octets = net.split('.');
  return octets.length === 4 ? octets.slice(0, 3).join('.') : net;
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

  private ensureFresh(now: number): void {
    const day = Math.floor(now / DAY_MS);
    if (day !== this.secretDay) {
      this.secret = crypto.randomBytes(32);
      this.secretDay = day;
      this.onRotate();
    }
  }

  key(ip: string, now: number): string {
    this.ensureFresh(now);
    return `ip:${crypto.createHmac('sha256', this.secret).update(networkOf(ip)).digest('hex')}`;
  }

  coarseKey(ip: string, now: number): string {
    this.ensureFresh(now);
    return `ip48:${crypto.createHmac('sha256', this.secret).update(coarseNetworkOf(ip)).digest('hex')}`;
  }
}

/** Limits requests under several keys at once, e.g. per account and per IP. */
export class Throttle {
  private readonly windows = new SlidingWindows();
  private readonly byteWindows = new Map<string, Array<{ at: number; bytes: number }>>();
  private lastBytePruneAt = 0;
  private readonly ipKeys: IpKeys;

  constructor(private readonly clock: () => number = Date.now) {
    // Old IP keys can never match again.
    this.ipKeys = new IpKeys(clock, () => this.windows.prune(Number.POSITIVE_INFINITY));
  }

  /** The key under which `ip` is counted. */
  ipKey(ip: string): string {
    return this.ipKeys.key(ip, this.clock());
  }

  /** Coarser /24 (IPv4) or /48 (IPv6) key to bound subnet-wide bursts. */
  coarseIpKey(ip: string): string {
    return this.ipKeys.coarseKey(ip, this.clock());
  }

  /** The seconds until all keys may send again, or 0 if they may, in which case it is counted. */
  check(keys: Array<[string, WindowLimit]>): number {
    const wait = this.peek(keys);
    if (wait > 0) return wait;
    this.record(keys.map(([key]) => key));
    return 0;
  }

  /**
   * Synchronously checks and records all keys before an async check (e.g. scrypt) so parallel
   * requests cannot bypass the limit. Call `release()` if the attempt succeeds and should stay free.
   */
  reserve(keys: Array<[string, WindowLimit]>): { wait: number; release: () => void } {
    const wait = this.peek(keys);
    if (wait > 0) return { wait, release: () => undefined };
    const now = this.clock();
    const names = keys.map(([key]) => key);
    for (const key of names) this.windows.record(key, now);
    let released = false;
    return {
      wait: 0,
      release: () => {
        if (released) return;
        released = true;
        for (const key of names) this.windows.unrecord(key, now);
      },
    };
  }

  /** The seconds until all keys may send again, without counting. */
  peek(keys: Array<[string, WindowLimit]>): number {
    const now = this.clock();
    this.windows.maybePrune(now);
    return Math.max(0, ...keys.map(([key, limit]) => this.windows.retryAfter(key, limit, now)));
  }

  /** Counts a request, e.g. a failed login, under each key. */
  record(keys: string[]): void {
    const now = this.clock();
    for (const key of keys) this.windows.record(key, now);
  }

  /**
   * Checks and records a sliding 1-hour byte budget for `key`; returns seconds until capacity
   * frees up, or 0 when `bytes` fits within `maxBytesPerHour`.
   */
  checkBytes(key: string, bytes: number, maxBytesPerHour: number): number {
    const now = this.clock();
    if (now - this.lastBytePruneAt >= MINUTE_MS) {
      this.lastBytePruneAt = now;
      for (const [k, list] of this.byteWindows) {
        if (!list.some((e) => e.at > now - HOUR_MS)) this.byteWindows.delete(k);
      }
    }
    const recent = (this.byteWindows.get(key) ?? []).filter((e) => e.at > now - HOUR_MS);
    const used = recent.reduce((sum, e) => sum + e.bytes, 0);
    if (used + bytes > maxBytesPerHour) {
      if (recent.length === 0) return Math.ceil(HOUR_MS / 1000);
      this.byteWindows.set(key, recent);
      return Math.max(1, Math.ceil((recent[0].at + HOUR_MS - now) / 1000));
    }
    if (!this.byteWindows.has(key) && this.byteWindows.size >= MAX_THROTTLE_KEYS) {
      const oldest = this.byteWindows.keys().next().value;
      if (oldest !== undefined) this.byteWindows.delete(oldest);
    }
    recent.push({ at: now, bytes });
    this.byteWindows.set(key, recent);
    return 0;
  }
}
