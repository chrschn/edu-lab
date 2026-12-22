import { migrateLegacyXml } from '@edulab/core-ast';
import { getDefaultPlatformId, getPlatformManifest } from '@edulab/platforms';
import type { FastifyInstance } from 'fastify';
import { LegacyImportRequestSchema } from '@edulab/protocol';
import { sendError } from '../auth/session.js';
import type { WindowLimit } from '../auth/throttle.js';
import type { RouteContext } from './route_context.js';

const LEGACY_MIGRATE_BODY_LIMIT = 524_288;
const LEGACY_MIGRATE_LIMIT: WindowLimit = { perMinute: 30, perHour: 300 };

/** Imports legacy XML on the fly (`/api/legacy/migrate-xml`). */
export function registerLegacyRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post(
    '/api/legacy/migrate-xml',
    { bodyLimit: LEGACY_MIGRATE_BODY_LIMIT },
    async (request, reply) => {
      const wait = ctx.throttle.check([
        [`legacy:${ctx.throttle.ipKey(request.ip)}`, LEGACY_MIGRATE_LIMIT],
      ]);
      if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
      const body = LegacyImportRequestSchema.parse(request.body);
      const robot = getPlatformManifest(body.robot ?? '')?.id ?? getDefaultPlatformId();
      const migrated = migrateLegacyXml(body.xml, robot);
      await ctx.telemetry.recordEvent('legacy_xml_migrated', robot);
      return {
        rc: 'ok',
        ...migrated,
      };
    },
  );
}
