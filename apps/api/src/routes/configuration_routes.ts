import { ConfigurationModelSchema } from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { configurations } from '../db/schema.js';
import type { RouteContext } from './route_context.js';
import { configurationHash, isLoadableRobot, unknownRobotReply } from './route_context.js';

/** Robot configurations saved in the cloud (`/api/configurations`). */
export function registerConfigurationRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/configurations', async (request) => {
    const query = request.query as { ownerId?: string; robot?: string };
    const rows = await ctx.db.select().from(configurations);
    const filtered = rows.filter(
      (r) =>
        isLoadableRobot(r.robot) &&
        (!query.ownerId || r.ownerId === query.ownerId) &&
        (!query.robot || r.robot === query.robot),
    );
    return { rc: 'ok', configurations: filtered };
  });

  app.post('/api/configurations', async (request, reply) => {
    const schema = z.object({
      ownerId: z.string().uuid(),
      name: z.string().min(1),
      robot: z.string().min(1),
      configuration: ConfigurationModelSchema,
    });
    const body = schema.parse(request.body);
    if (!isLoadableRobot(body.robot)) {
      return reply.status(404).send(unknownRobotReply(body.robot));
    }
    const configHash = configurationHash(body.configuration);

    const [saved] = await ctx.db
      .insert(configurations)
      .values({
        ownerId: body.ownerId,
        name: body.name,
        robot: body.robot,
        configHash,
        configurationJson: body.configuration,
      })
      .returning();

    return { rc: 'ok', configuration: saved };
  });
}
