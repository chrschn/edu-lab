/** Offline IP-to-country lookup backed by a cached MMDB file; raw IPs are never stored. */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CountryResponse } from 'mmdb-lib';
import { Reader } from 'mmdb-lib';

const ISO_COUNTRY = /^[A-Z]{2}$/;
const IPV4_MAPPED = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

const RELEASE_BASE_URL = 'https://github.com/sapics/ip-location-db/releases';
export const GEOIP_FILE_URL = `${RELEASE_BASE_URL}/download/latest/user-country.mmdb`;
export const GEOIP_SUM_URL = `${RELEASE_BASE_URL}/download/checksum/user-country.mmdb.sha256`;

const FETCH_TIMEOUT_MS = 30_000;
const MAX_MMDB_BYTES = 32 * 1024 * 1024;
const MAX_SUM_BYTES = 1024;
const STARTUP_CHECK_DELAY_MS = 60_000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

type CountryRecord = CountryResponse & { country_code?: string };

let cachedReader: Reader<CountryRecord> | null | undefined;
let cachedPath: string | undefined;

function bundledMmdbPath(): string {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(dir, '../../resources/geoip/user-country.mmdb');
}

function configuredMmdbPath(): string | undefined {
  return process.env.EDU_LAB_GEOIP_MMDB?.trim() || undefined;
}

function loadReaderFromFile(filePath: string): Reader<CountryRecord> {
  return new Reader<CountryRecord>(fs.readFileSync(filePath));
}

function getReader(): Reader<CountryRecord> | null {
  if (cachedReader !== undefined) return cachedReader;
  const configured = configuredMmdbPath();
  const candidates = configured ? [configured, bundledMmdbPath()] : [bundledMmdbPath()];
  for (const filePath of candidates) {
    try {
      cachedReader = loadReaderFromFile(filePath);
      cachedPath = filePath;
      return cachedReader;
    } catch {
      // Try the next candidate before falling back to 'XX'.
    }
  }
  console.error(
    `GeoIP database unavailable (checked ${candidates.join(', ')}); recording country as "XX". Run "pnpm --filter @edulab/api run geoip:fetch" to download it.`,
  );
  cachedReader = null;
  return cachedReader;
}

/** Normalizes zone IDs and IPv4-mapped IPv6 addresses before lookup. */
function normalizeIp(ip: string): string {
  const withoutZone = ip.trim().replace(/%.*$/, '');
  const mapped = IPV4_MAPPED.exec(withoutZone);
  return mapped?.[1] ?? withoutZone;
}

/** Whether an IPv4 or IPv6 address is loopback, private, link-local, or unspecified. */
function isPrivateOrReservedIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower.includes(':')) {
    return (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb')
    );
  }
  const parts = lower.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a = -1, b = -1] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/** Returns the 2-letter ISO country code for an IPv4 or IPv6 address, or `'XX'` if unknown. */
export function countryOfIp(ip: string): string {
  const normalized = normalizeIp(ip);
  if (isPrivateOrReservedIp(normalized)) return 'XX';
  const reader = getReader();
  if (!reader) return 'XX';
  try {
    const record = reader.get(normalized);
    const code = (record?.country?.iso_code ?? record?.country_code ?? '').toUpperCase();
    return ISO_COUNTRY.test(code) ? code : 'XX';
  } catch {
    return 'XX';
  }
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Buffer> {
  const length = Number(response.headers.get('content-length') ?? 0);
  if (Number.isFinite(length) && length > maxBytes) {
    throw new Error(`Response exceeded ${maxBytes} byte limit.`);
  }
  if (!response.body) {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > maxBytes) throw new Error(`Response exceeded ${maxBytes} byte limit.`);
    return buf;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Response exceeded ${maxBytes} byte limit.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export interface RefreshGeoipOptions {
  fetchImpl?: typeof fetch;
  targetPath?: string;
  fileUrl?: string;
  sumUrl?: string;
}

/**
 * Downloads a fresh MMDB, verifies its SHA-256 and parses it before replacing the active reader
 * and atomically updating `targetPath`. Keeps the existing database on any failure.
 */
export async function refreshGeoipDatabase(options: RefreshGeoipOptions = {}): Promise<boolean> {
  const fetchFn = options.fetchImpl ?? fetch;
  const targetPath = options.targetPath ?? configuredMmdbPath() ?? bundledMmdbPath();
  const fileUrl = options.fileUrl ?? GEOIP_FILE_URL;
  const sumUrl = options.sumUrl ?? GEOIP_SUM_URL;

  try {
    const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    const [sumRes, fileRes] = await Promise.all([
      fetchFn(sumUrl, { signal }),
      fetchFn(fileUrl, { signal }),
    ]);
    if (!sumRes.ok) throw new Error(`Checksum download failed (HTTP ${sumRes.status}).`);
    if (!fileRes.ok) throw new Error(`GeoIP download failed (HTTP ${fileRes.status}).`);

    const sumText = (await readBoundedBytes(sumRes, MAX_SUM_BYTES)).toString('utf8').trim();
    const expectedHash = /^([0-9a-fA-F]{64})\b/.exec(sumText)?.[1]?.toLowerCase();
    if (!expectedHash) throw new Error('Invalid GeoIP SHA-256 checksum format.');

    const data = await readBoundedBytes(fileRes, MAX_MMDB_BYTES);
    const actualHash = crypto.createHash('sha256').update(data).digest('hex');
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    const actualBuf = Buffer.from(actualHash, 'hex');
    if (
      expectedBuf.length !== actualBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, actualBuf)
    ) {
      throw new Error('GeoIP SHA-256 checksum mismatch.');
    }

    // Parse before persisting or swapping so a corrupt payload never replaces a working DB.
    const nextReader = new Reader<CountryRecord>(data);

    try {
      const dir = path.dirname(targetPath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = path.join(dir, `.user-country.mmdb.${process.pid}.${Date.now()}.tmp`);
      fs.writeFileSync(tmpPath, data);
      fs.renameSync(tmpPath, targetPath);
      cachedPath = targetPath;
    } catch (error) {
      console.error(`GeoIP refreshed in memory, but failed to persist to ${targetPath}:`, error);
    }

    cachedReader = nextReader;
    return true;
  } catch (error) {
    console.error('GeoIP refresh failed; keeping existing database:', error);
    return false;
  }
}

function isDatabaseStale(filePath: string, now: number): boolean {
  try {
    return now - fs.statSync(filePath).mtimeMs >= WEEK_MS;
  } catch {
    return true;
  }
}

/** Refreshes the GeoIP database weekly, and shortly after startup if missing or stale. */
export function scheduleGeoipRefresh(): () => void {
  const runIfNeeded = async (force: boolean) => {
    const activePath = configuredMmdbPath() ?? cachedPath ?? bundledMmdbPath();
    if (!force && !isDatabaseStale(activePath, Date.now())) return;
    const updated = await refreshGeoipDatabase({ targetPath: activePath });
    if (updated) console.log(`GeoIP database refreshed (${activePath}).`);
  };
  const first = setTimeout(() => void runIfNeeded(false), STARTUP_CHECK_DELAY_MS);
  const weekly = setInterval(() => void runIfNeeded(true), WEEK_MS);
  first.unref();
  weekly.unref();
  return () => {
    clearTimeout(first);
    clearInterval(weekly);
  };
}
