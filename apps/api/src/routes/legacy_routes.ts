import { migrateLegacyXml } from '@edulab/core-ast';
import { getDefaultPlatformId, getPlatformManifest } from '@edulab/platforms';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { RouteContext } from './route_context.js';

/** Imports legacy XML on the fly (`/api/legacy/migrate-xml`). */
export function registerLegacyRoutes(app: FastifyInstance, _ctx: RouteContext): void {
  app.post('/api/legacy/migrate-xml', async (request) => {
    const schema = z.object({
      xml: z.string().min(1),
      robot: z.string().optional(),
    });
    const body = schema.parse(request.body);
    const robot = getPlatformManifest(body.robot ?? '')?.id ?? getDefaultPlatformId();
    const migrated = migrateLegacyXml(body.xml, robot);
    return {
      rc: 'ok',
      ...migrated,
    };
  });
}
