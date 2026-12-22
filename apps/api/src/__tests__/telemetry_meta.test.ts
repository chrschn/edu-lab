import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { classifyUserAgent, extractRefererContext } from '../telemetry/client_meta.js';
import { countryOfIp, refreshGeoipDatabase } from '../telemetry/geoip.js';

describe('countryOfIp', () => {
  it('resolves public IPv4 addresses to ISO country codes', () => {
    expect(countryOfIp('8.8.8.8')).toBe('US');
    expect(countryOfIp('1.1.1.1')).toMatch(/^[A-Z]{2}$/);
  });

  it('resolves native IPv6 and IPv4-mapped IPv6 addresses', () => {
    expect(countryOfIp('2001:4860:4860::8888')).toBe('US');
    expect(countryOfIp('::ffff:8.8.8.8')).toBe('US');
  });

  it('returns XX for loopback, private, and invalid addresses', () => {
    expect(countryOfIp('127.0.0.1')).toBe('XX');
    expect(countryOfIp('::1')).toBe('XX');
    expect(countryOfIp('192.168.1.10')).toBe('XX');
    expect(countryOfIp('not-an-ip')).toBe('XX');
  });
});

describe('refreshGeoipDatabase', () => {
  const mmdbPath = path.resolve(import.meta.dirname, '../../resources/geoip/user-country.mmdb');

  it('persists a verified MMDB atomically and leaves the file untouched on failure', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edulab-geoip-test-'));
    const target = path.join(dir, 'user-country.mmdb');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const validBytes = fs.readFileSync(mmdbPath);
      const validSum = crypto.createHash('sha256').update(validBytes).digest('hex');
      const isSumUrl = (url: Parameters<typeof fetch>[0]) =>
        (typeof url === 'string' ? url : url instanceof URL ? url.href : url.url).endsWith(
          '.sha256',
        );

      const okFetch: typeof fetch = (url) =>
        Promise.resolve(
          new Response(isSumUrl(url) ? `${validSum}  user-country.mmdb\n` : validBytes, {
            status: 200,
          }),
        );
      expect(await refreshGeoipDatabase({ fetchImpl: okFetch, targetPath: target })).toBe(true);
      expect(fs.readFileSync(target).equals(validBytes)).toBe(true);

      // Checksum mismatch keeps existing file intact.
      const badSumFetch: typeof fetch = (url) =>
        Promise.resolve(
          new Response(isSumUrl(url) ? `${'0'.repeat(64)}  user-country.mmdb\n` : validBytes, {
            status: 200,
          }),
        );
      expect(await refreshGeoipDatabase({ fetchImpl: badSumFetch, targetPath: target })).toBe(
        false,
      );
      expect(fs.readFileSync(target).equals(validBytes)).toBe(true);

      // Corrupt MMDB even with matching checksum is rejected before replacing target.
      const corrupt = Buffer.from('not-an-mmdb-file');
      const corruptSum = crypto.createHash('sha256').update(corrupt).digest('hex');
      const corruptFetch: typeof fetch = (url) =>
        Promise.resolve(
          new Response(isSumUrl(url) ? `${corruptSum}  user-country.mmdb\n` : corrupt, {
            status: 200,
          }),
        );
      expect(await refreshGeoipDatabase({ fetchImpl: corruptFetch, targetPath: target })).toBe(
        false,
      );
      expect(fs.readFileSync(target).equals(validBytes)).toBe(true);

      // HTTP failure leaves existing file intact.
      const httpFailFetch: typeof fetch = () =>
        Promise.resolve(new Response('error', { status: 503 }));
      expect(await refreshGeoipDatabase({ fetchImpl: httpFailFetch, targetPath: target })).toBe(
        false,
      );
      expect(fs.readFileSync(target).equals(validBytes)).toBe(true);
    } finally {
      errorSpy.mockRestore();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('classifyUserAgent', () => {
  it.each([
    [
      'Chrome on Windows',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      { browser: 'chrome', os: 'windows', isBot: false },
    ],
    [
      'Edge on Windows',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      { browser: 'edge', os: 'windows', isBot: false },
    ],
    [
      'Firefox on Linux',
      'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
      { browser: 'firefox', os: 'linux', isBot: false },
    ],
    [
      'Safari on macOS',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15',
      { browser: 'safari', os: 'macos', isBot: false },
    ],
    [
      'Safari on iPadOS',
      'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15',
      { browser: 'safari', os: 'ipados', isBot: false },
    ],
    [
      'Chrome on ChromeOS',
      'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      { browser: 'chrome', os: 'chromeos', isBot: false },
    ],
    [
      'Samsung Internet on Android',
      'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
      { browser: 'samsung', os: 'android', isBot: false },
    ],
    [
      'Opera on macOS',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
      { browser: 'opera', os: 'macos', isBot: false },
    ],
    [
      'Headless Playwright bot',
      'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/131.0.0.0 Safari/537.36',
      { browser: 'chrome', os: 'linux', isBot: true },
    ],
    [
      'Oversized UA string',
      `Mozilla/5.0 ${'A'.repeat(2000)} Firefox/133.0`,
      { browser: 'other', os: 'other', isBot: false },
    ],
  ])('classifies %s', (_name, ua, expected) => {
    expect(classifyUserAgent(ua)).toEqual(expected);
  });
});

describe('extractRefererContext', () => {
  it('detects the landing page when no loadSystem parameter is set', () => {
    expect(extractRefererContext('https://lab.example.org/', 'de')).toEqual({
      entryKind: 'landing',
      robot: 'calliope2017NoBlue',
      preset: '',
      tier: 'beginner',
      locale: 'de',
    });
  });

  it('extracts valid robot, preset, tier, and locale from Referer', () => {
    const result = extractRefererContext(
      'https://lab.example.org/?loadSystem=ev3pybricks&loadConfig=ev3_standard&tier=expert&lang=de',
      'en',
    );
    expect(result.entryKind).toBe('robot_param');
    expect(result.robot).toBe('ev3pybricks');
    expect(result.tier).toBe('expert');
    expect(result.locale).toBe('de');
  });

  it('drops arbitrary unmanifested loadConfig strings and unknown robots', () => {
    expect(
      extractRefererContext(
        'https://lab.example.org/?loadSystem=ev3dev&loadConfig=student_secret_name&tier=bogus',
        'en',
      ),
    ).toEqual({
      entryKind: 'robot_param',
      robot: 'ev3dev',
      preset: '',
      tier: 'beginner',
      locale: 'en',
    });
    expect(extractRefererContext('https://lab.example.org/?loadSystem=doesNotExist', 'en')).toEqual(
      {
        entryKind: 'landing',
        robot: 'calliope2017NoBlue',
        preset: '',
        tier: 'beginner',
        locale: 'en',
      },
    );
  });
});
