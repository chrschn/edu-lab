import { migrateLegacyXml } from '@edulab/core-ast';
import { getDefaultPlatformId, getPlatformManifest } from '@edulab/platforms';
import type { FastifyInstance } from 'fastify';
import { LegacyImportRequestSchema } from '@edulab/protocol';
import type { RouteContext } from './route_context.js';

/** Imports legacy XML on the fly (`/api/legacy/migrate-xml`). */
export function registerLegacyRoutes(app: FastifyInstance, _ctx: RouteContext): void {
  app.post('/api/legacy/migrate-xml', async (request) => {
    const body = LegacyImportRequestSchema.parse(request.body);
    const robot = getPlatformManifest(body.robot ?? '')?.id ?? getDefaultPlatformId();
    const migrated = migrateLegacyXml(body.xml, robot);
    return {
      rc: 'ok',
      ...migrated,
    };
  });
}
