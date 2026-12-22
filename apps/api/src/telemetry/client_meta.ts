/** Extracts bounded, non-identifying metadata from HTTP headers without storing raw values. */
import { findSupportedLocale } from '@edulab/i18n';
import type { LocaleCode } from '@edulab/protocol';
import { getDefaultPlatformId, getPlatformManifest } from '@edulab/platforms';
import type { BrowserFamily, OsFamily, RobotId, TelemetryEntryKind, Tier } from '@edulab/protocol';
import { TierSchema, toRobotId } from '@edulab/protocol';

const MAX_UA_CHARS = 512;
const MAX_REFERER_CHARS = 2048;

const BOT_MARKERS: readonly string[] = [
  'bot',
  'crawler',
  'spider',
  'headlesschrome',
  'playwright',
  'puppeteer',
  'lighthouse',
  'curl/',
  'wget/',
  'python-requests',
  'axios/',
  'undici',
];

export interface UserAgentInfo {
  browser: BrowserFamily;
  os: OsFamily;
  isBot: boolean;
}

/** Classifies a User-Agent header into closed browser/OS families and a bot flag. */
export function classifyUserAgent(uaHeader: string | undefined): UserAgentInfo {
  const raw = (uaHeader ?? '').slice(0, MAX_UA_CHARS);
  const lower = raw.toLowerCase();
  const isBot = BOT_MARKERS.some((marker) => lower.includes(marker));

  let browser: BrowserFamily = 'other';
  if (lower.includes('samsungbrowser/')) browser = 'samsung';
  else if (lower.includes('edg/') || lower.includes('edgios/') || lower.includes('edga/')) {
    browser = 'edge';
  } else if (lower.includes('opr/') || lower.includes('opera/')) {
    browser = 'opera';
  } else if (lower.includes('fxios/') || lower.includes('firefox/')) {
    browser = 'firefox';
  } else if (lower.includes('crios/') || lower.includes('chrome/') || lower.includes('chromium/')) {
    browser = 'chrome';
  } else if (lower.includes('safari/') && lower.includes('version/')) {
    browser = 'safari';
  }

  let os: OsFamily = 'other';
  if (lower.includes('cros')) os = 'chromeos';
  else if (lower.includes('android')) os = 'android';
  else if (lower.includes('ipad')) os = 'ipados';
  else if (lower.includes('iphone') || lower.includes('ipod')) os = 'ios';
  else if (lower.includes('windows')) os = 'windows';
  else if (lower.includes('macintosh') || lower.includes('mac os x')) os = 'macos';
  else if (lower.includes('linux') || lower.includes('x11')) os = 'linux';

  return { browser, os, isBot };
}

export interface RefererContext {
  entryKind: TelemetryEntryKind;
  robot: RobotId;
  /** Validated preset ID from the robot manifest, or `''` if unset or unknown. */
  preset: string;
  tier: Tier;
  locale: LocaleCode;
}

/** Extracts validated platform, preset, tier, locale and entry kind from a same-origin Referer. */
export function extractRefererContext(
  refererHeader: string | undefined,
  acceptLanguageLocale: LocaleCode,
): RefererContext {
  const defaultRobot = getDefaultPlatformId();
  const fallback: RefererContext = {
    entryKind: 'other',
    robot: defaultRobot,
    preset: '',
    tier: 'beginner',
    locale: acceptLanguageLocale,
  };
  if (!refererHeader) return fallback;
  let url: URL;
  try {
    url = new URL(refererHeader.slice(0, MAX_REFERER_CHARS));
  } catch {
    return fallback;
  }
  const sys = toRobotId(url.searchParams.get('loadSystem') ?? '');
  const manifest = sys ? getPlatformManifest(sys) : undefined;
  const entryKind: TelemetryEntryKind = manifest
    ? 'robot_param'
    : url.pathname === '/'
      ? 'landing'
      : 'other';
  const robot = manifest?.id ?? defaultRobot;
  const rawPreset = url.searchParams.get('loadConfig')?.trim().toLowerCase() ?? '';
  const presetMatch =
    manifest && rawPreset
      ? manifest.presetConfigurations.find((p) => p.id.toLowerCase() === rawPreset)?.id
      : undefined;
  const parsedTier = TierSchema.safeParse(url.searchParams.get('tier')?.trim().toLowerCase());
  const urlLang = url.searchParams.get('lang');
  const locale = (urlLang ? findSupportedLocale(urlLang) : undefined) ?? acceptLanguageLocale;
  return {
    entryKind,
    robot,
    preset: presetMatch ?? '',
    tier: parsedTier.success ? parsedTier.data : 'beginner',
    locale,
  };
}
