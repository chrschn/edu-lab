import type { CompilerSandboxRunner } from '@edulab/compiler-workers';
import { findSupportedLocale } from '@edulab/i18n';
import { getLoadablePlatforms, getPlatformManifest } from '@edulab/platforms';
import type { LocaleCode, RobotId } from '@edulab/protocol';
import type { FastifyRequest } from 'fastify';
import type { Throttle } from '../auth/throttle.js';
import type { AppDatabase } from '../db/client.js';
import type { Mailer } from '../mail/mailer.js';
import type { RobotCommunicator } from '../services/robot_communicator.js';
import type { TelemetryService } from '../telemetry/telemetry_service.js';

/** The services that the route handlers use. */
export interface RouteContext {
  db: AppDatabase;
  compiler: CompilerSandboxRunner;
  communicator: RobotCommunicator;
  telemetry: TelemetryService;
  /** Who may use the chat buddy, or undefined if it is disabled. */
  chatAccess?: 'anonymous' | 'login';
  /** Whether the server runs with AI chat debug logging enabled (test instance). */
  chatDebug?: boolean;
  /** Production EDU Lab URL linked from test-instance notices. */
  productionUrl?: string;
  mailer: Mailer;
  /** Limits logins, sign-ups, resets and saves. */
  throttle: Throttle;
  /** Whether cookies need HTTPS. */
  secureCookies: boolean;
  /** The AES-256-GCM key of the members' stored picture passwords. */
  pictureKey: Buffer;
  clock: () => number;
}

/** The UI language the client asked for, for mails; English by default. */
export function requestLocale(request: FastifyRequest): LocaleCode {
  const header = request.headers['accept-language'] ?? '';
  for (const part of header.split(',')) {
    const locale = findSupportedLocale(part.split(';')[0] ?? '');
    if (locale) return locale;
  }
  return 'en';
}

/** The reply to a request for a robot that doesn't exist or is disabled. */
export function unknownRobotReply(robot: string): {
  rc: 'error';
  message: string;
  diagnostics: [];
} {
  return { rc: 'error', message: `Unknown robot platform "${robot}".`, diagnostics: [] };
}

/** Whether a robot exists and is not disabled. */
export function isLoadableRobot(robot: string): boolean {
  return getPlatformManifest(robot) !== undefined;
}

/** The robots that exist and are not disabled. */
export function loadableRobotIds(): RobotId[] {
  return getLoadablePlatforms().map((m) => m.id);
}
