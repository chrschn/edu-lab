import { SaveConfigurationRequestSchema, SavedItemsQuerySchema } from '@edulab/protocol';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { configurations } from '../db/schema.js';
import type { RouteContext } from './route_context.js';
import {
  configurationHash,
  isLoadableRobot,
  loadableRobotIds,
  userExists,
  unknownRobotReply,
} from './route_context.js';

/** Robot configurations saved in the cloud (`/api/configurations`). */
export function registerConfigurationRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/configurations', async (request) => {
    const query = SavedItemsQuerySchema.parse(request.query);
    const filtered = await ctx.db
      .select()
      .from(configurations)
      .where(
        and(
          inArray(configurations.robot, loadableRobotIds()),
          query.ownerId ? eq(configurations.ownerId, query.ownerId) : undefined,
          query.robot ? eq(configurations.robot, query.robot) : undefined,
        ),
      );
    return { rc: 'ok', configurations: filtered };
  });

  app.post('/api/configurations', async (request, reply) => {
    const body = SaveConfigurationRequestSchema.parse(request.body);
    if (!isLoadableRobot(body.robot)) {
      return reply.status(404).send(unknownRobotReply(body.robot));
    }
    if (!(await userExists(ctx, body.ownerId))) {
      return reply.status(404).send({ rc: 'error', message: 'Unknown owner' });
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
