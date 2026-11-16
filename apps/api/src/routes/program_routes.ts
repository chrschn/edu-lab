import { SaveProgramRequestSchema, SavedItemsQuerySchema } from '@edulab/protocol';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { programs } from '../db/schema.js';
import type { RouteContext } from './route_context.js';
import {
  configurationHash,
  isLoadableRobot,
  loadableRobotIds,
  userExists,
  unknownRobotReply,
} from './route_context.js';

/** Programs saved in the cloud (`/api/programs`). */
export function registerProgramRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/programs', async (request) => {
    const query = SavedItemsQuerySchema.parse(request.query);
    const filtered = await ctx.db
      .select()
      .from(programs)
      .where(
        and(
          inArray(programs.robot, loadableRobotIds()),
          query.ownerId ? eq(programs.ownerId, query.ownerId) : undefined,
          query.robot ? eq(programs.robot, query.robot) : undefined,
        ),
      );
    return { rc: 'ok', programs: filtered };
  });

  app.post('/api/programs', async (request, reply) => {
    const body = SaveProgramRequestSchema.parse(request.body);
    if (!isLoadableRobot(body.robot)) {
      return reply.status(404).send(unknownRobotReply(body.robot));
    }
    if (!(await userExists(ctx, body.ownerId))) {
      return reply.status(404).send({ rc: 'error', message: 'Unknown owner' });
    }
    const configHash = configurationHash(body.configuration);

    const [saved] = await ctx.db
      .insert(programs)
      .values({
        ownerId: body.ownerId,
        authorId: body.ownerId,
        name: body.name,
        robot: body.robot,
        programJson: body.programJson,
        configName: body.configName,
        configHash,
        configurationJson: body.configuration,
        tags: body.tags,
      })
      .returning();

    return { rc: 'ok', program: saved };
  });
}
