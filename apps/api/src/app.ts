import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import cors from '@fastify/cors';
import type { CompilerSandboxRunner } from '@edulab/compiler-workers';
import { LocalProcessCompilerRunner } from '@edulab/compiler-workers';
import { setPlatformAvailability } from '@edulab/platforms';
import type { PlatformAvailabilityConfig } from '@edulab/protocol';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import Fastify from 'fastify';
import { z } from 'zod';
import type { AppDatabase } from './db/client.js';
import { ScryptQueueFullError } from './auth/password.js';
import { PICTURE_KEY_BYTES } from './auth/picture_password.js';
import { registerSessions } from './auth/session.js';
import { Throttle } from './auth/throttle.js';
import type { ChatService } from './chat/chat_service.js';
import type { MailConfig, Mailer } from './mail/mailer.js';
import { NoopMailer } from './mail/mailer.js';
import { registerAccountRoutes } from './routes/account_routes.js';
import { registerChatRoutes } from './routes/chat_routes.js';
import { registerConfigurationRoutes } from './routes/configuration_routes.js';
import { registerDaemonRoutes } from './routes/daemon_routes.js';
import { registerGroupRoutes } from './routes/group_routes.js';
import { registerLegacyRoutes } from './routes/legacy_routes.js';
import { registerProgramRoutes } from './routes/program_routes.js';
import type { RouteContext } from './routes/route_context.js';
import { registerRobotRoutes } from './routes/robot_routes.js';
import { registerWorkflowRoutes } from './routes/workflow_routes.js';
import { RobotCommunicator } from './services/robot_communicator.js';
import { TelemetryService } from './telemetry/telemetry_service.js';

export interface BuildAppOptions {
  db: AppDatabase;
  compilerRunner?: CompilerSandboxRunner;
  robotCommunicator?: RobotCommunicator;
  platformAvailability?: PlatformAvailabilityConfig;
  /** The chat buddy; disabled without it. */
  chat?: ChatService;
  /** Which proxies to trust for the client's IP (Fastify's `trustProxy`); none without it. */
  trustProxy?: boolean | number | string[];
  /** Explicit CORS origin allowlist; disabled by default since production is same-origin. */
  corsOrigin?: boolean | string | string[];
  /** Sends the account mails; without it, they are logged. */
  mailer?: Mailer;
  /** Whether the session cookie needs HTTPS; true by default. */
  secureCookies?: boolean;
  /** Encrypts picture passwords for reprinting cards; a random one for this process without it. */
  pictureKey?: Buffer;
  /** The time, for tests. */
  clock?: () => number;
  /** Optional IP-to-country override, for tests. */
  lookupCountry?: (ip: string) => string;
}

/** Parses `TRUST_PROXY`: `true`, a hop count (`1`), or a comma-separated list of proxy IPs/CIDRs. */
export function parseTrustProxy(value: string | undefined): boolean | number | string[] {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '' || trimmed === 'false') return false;
  if (trimmed === 'true') return true;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Parses `CORS_ORIGIN` (comma-separated origins), or returns `false` when unset. */
export function parseCorsOrigin(value: string | undefined): boolean | string[] {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return false;
  const list = trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return list.length > 0 ? list : false;
}

/**
 * Validates required production settings whenever `--dev` is not passed, refusing fail-open
 * fallbacks such as embedded PGlite, `LogMailer` stdout token dumps, or ephemeral picture keys.
 */
export function validateServerStartupConfig(
  env: NodeJS.ProcessEnv,
  argv: readonly string[],
  mailConfig: MailConfig | undefined,
): { dev: boolean; trustProxy: boolean | number | string[]; pictureKeyFile: string } {
  const dev = argv.includes('--dev');
  const trustProxy = parseTrustProxy(env.TRUST_PROXY);
  const pictureKeyFile = env.EDU_LAB_PICTURE_KEY_FILE?.trim() || './.local-data/picture.key';
  if (dev) return { dev, trustProxy, pictureKeyFile };

  const dbUrl = env.DATABASE_URL?.trim() ?? '';
  if (!dbUrl.startsWith('postgres://') && !dbUrl.startsWith('postgresql://')) {
    throw new Error('DATABASE_URL (postgres://...) is required outside --dev.');
  }
  if (
    (trustProxy === false || trustProxy === true) &&
    env.EDU_LAB_ALLOW_UNSAFE_TRUST_PROXY !== 'true'
  ) {
    throw new Error(
      'TRUST_PROXY must be set to the reverse proxy IP/CIDR or hop count outside --dev.',
    );
  }
  const hasPictureKey =
    Boolean(env.EDU_LAB_PICTURE_KEY?.trim()) ||
    (Boolean(env.EDU_LAB_PICTURE_KEY_FILE?.trim()) && fs.existsSync(pictureKeyFile));
  if (!hasPictureKey) {
    throw new Error(
      'EDU_LAB_PICTURE_KEY (or an existing EDU_LAB_PICTURE_KEY_FILE) is required outside --dev.',
    );
  }
  if (!mailConfig && env.EDU_LAB_DISABLE_MAIL !== 'true') {
    throw new Error(
      'config/mail.json (or EDU_LAB_MAIL_CONFIG) is required outside --dev unless EDU_LAB_DISABLE_MAIL=true.',
    );
  }
  if (mailConfig && !env.EDU_LAB_PUBLIC_BASE_URL?.trim()) {
    throw new Error('EDU_LAB_PUBLIC_BASE_URL is required outside --dev when mail is configured.');
  }
  return { dev, trustProxy, pictureKeyFile };
}

export async function buildFastifyApp(options: BuildAppOptions): Promise<FastifyInstance> {
  if (options.platformAvailability) {
    setPlatformAvailability(options.platformAvailability);
  }
  const trustProxy = options.trustProxy ?? false;
  const serverOptions: FastifyServerOptions = {
    logger: Boolean(process.env.DEBUG),
    trustProxy: typeof trustProxy === 'number' ? (_addr, hop) => hop <= trustProxy : trustProxy,
  };
  const app = Fastify(serverOptions);
  if (options.corsOrigin) {
    await app.register(cors, { origin: options.corsOrigin });
  }
  // Prevent caches from storing personalized API replies (such as login cards and drafts).
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.url.startsWith('/api/') && !reply.getHeader('cache-control')) {
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });
  app.setErrorHandler((error, request, reply) => {
    // Malformed request bodies and queries are the client's fault.
    if (error instanceof z.ZodError) {
      return reply
        .status(400)
        .send({ rc: 'error', message: 'Invalid request', issues: error.issues });
    }
    if (error instanceof ScryptQueueFullError) {
      return reply
        .status(503)
        .header('Retry-After', '5')
        .send({ rc: 'error', message: 'service_busy' });
    }
    const status =
      typeof error === 'object' &&
      error !== null &&
      'statusCode' in error &&
      typeof error.statusCode === 'number'
        ? error.statusCode
        : 500;
    if (status >= 500) {
      request.log.error(error);
      console.error(error);
      return reply.status(status).send({ rc: 'error', message: 'Internal server error' });
    }
    const message = error instanceof Error ? error.message : 'Request failed';
    return reply.status(status).send({ rc: 'error', message });
  });

  const clock = options.clock ?? Date.now;
  const secureCookies = options.secureCookies ?? true;
  await registerSessions(app, options.db, { secureCookies, clock });

  const ctx: RouteContext = {
    db: options.db,
    mailer: options.mailer ?? new NoopMailer(),
    throttle: new Throttle(clock),
    secureCookies,
    clock,
    pictureKey: options.pictureKey ?? crypto.randomBytes(PICTURE_KEY_BYTES),
    chatAccess: options.chat?.access,
    chatDebug: options.chat?.debug,
    productionUrl: options.chat?.productionUrl,
    compiler: options.compilerRunner ?? new LocalProcessCompilerRunner(),
    communicator: options.robotCommunicator ?? new RobotCommunicator(),
    telemetry: new TelemetryService(options.db, clock, options.lookupCountry),
  };
  registerWorkflowRoutes(app, ctx);
  registerAccountRoutes(app, ctx);
  registerGroupRoutes(app, ctx);
  registerConfigurationRoutes(app, ctx);
  registerProgramRoutes(app, ctx);
  registerLegacyRoutes(app, ctx);
  registerDaemonRoutes(app, ctx);
  registerRobotRoutes(app, ctx);
  registerChatRoutes(app, options.chat, ctx.throttle);
  app.addHook('onClose', async () => {
    ctx.communicator.dispose();
  });
  return app;
}
