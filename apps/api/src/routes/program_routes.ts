import { ConfigurationModelSchema } from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { programs } from '../db/schema.js';
import type { RouteContext } from './route_context.js';
import { configurationHash, isLoadableRobot, unknownRobotReply } from './route_context.js';

/** Programs saved in the cloud (`/api/programs`). */
export function registerProgramRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/programs', async (request) => {
    const query = request.query as { ownerId?: string; robot?: string };
    const rows = await ctx.db.select().from(programs);
    const filtered = rows.filter(
      (r) =>
        isLoadableRobot(r.robot) &&
        (!query.ownerId || r.ownerId === query.ownerId) &&
        (!query.robot || r.robot === query.robot),
    );
    return { rc: 'ok', programs: filtered };
  });

  app.post('/api/programs', async (request, reply) => {
    const schema = z.object({
      ownerId: z.string().uuid(),
      name: z.string().min(1),
      robot: z.string().min(1),
      programJson: z.record(z.string(), z.unknown()),
      configuration: ConfigurationModelSchema,
      configName: z.string().nullable().default(null),
      tags: z.string().default(''),
    });
    const body = schema.parse(request.body);
    if (!isLoadableRobot(body.robot)) {
      return reply.status(404).send(unknownRobotReply(body.robot));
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
