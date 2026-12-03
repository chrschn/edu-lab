import type { ConfigurationSummary, GroupRef } from '@edulab/protocol';
import {
  ConfigurationModelSchema,
  ProgramListQuerySchema,
  SaveConfigurationRequestSchema,
} from '@edulab/protocol';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, sendError } from '../auth/session.js';
import { configurations, contents, userGroupConfigurations } from '../db/schema.js';
import {
  storeConfigurationContent,
  unpackJson,
  writeWithContent,
} from '../storage/content_store.js';
import { WRITE_LIMIT } from './program_routes.js';
import type { RouteContext } from './route_context.js';
import { isLoadableRobot, loadableRobotIds } from './route_context.js';

const IdParamsSchema = z.object({ id: z.uuid() });

function summary(
  row: typeof configurations.$inferSelect,
  content: Buffer,
  group?: GroupRef,
): ConfigurationSummary {
  return {
    id: row.id,
    name: row.name,
    robot: row.robot,
    updatedAt: row.updatedAt.toISOString(),
    configuration: ConfigurationModelSchema.parse(unpackJson(content)),
    ...(group ? { group } : {}),
  };
}

/** Named robot configurations stored in the cloud (`/api/configurations`). */
export function registerConfigurationRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/configurations', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const query = ProgramListQuerySchema.parse(request.query);
    const robots = query.robot ? [query.robot] : loadableRobotIds();
    const own = await ctx.db
      .select({ configuration: configurations, content: contents.content })
      .from(configurations)
      .innerJoin(contents, eq(contents.hash, configurations.contentHash))
      .where(and(eq(configurations.ownerId, user.id), inArray(configurations.robot, robots)))
      .orderBy(desc(configurations.updatedAt));
    const group = user.group;
    const templates = group
      ? await ctx.db
          .select({ configuration: configurations, content: contents.content })
          .from(userGroupConfigurations)
          .innerJoin(configurations, eq(configurations.id, userGroupConfigurations.configurationId))
          .innerJoin(contents, eq(contents.hash, configurations.contentHash))
          .where(
            and(
              eq(userGroupConfigurations.userGroupId, group.id),
              inArray(configurations.robot, robots),
            ),
          )
      : [];
    return {
      rc: 'ok',
      configurations: [
        ...templates.map((row) => summary(row.configuration, row.content, group ?? undefined)),
        ...own.map((row) => summary(row.configuration, row.content)),
      ],
    };
  });

  app.put('/api/configurations', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const body = SaveConfigurationRequestSchema.parse(request.body);
    if (!isLoadableRobot(body.robot)) return sendError(reply, 400, 'invalid_request');
    const wait = ctx.throttle.check([[`write:${user.id}`, WRITE_LIMIT]]);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    // A configuration of the same name and robot is replaced.
    const saved = await writeWithContent(ctx.db, async (tx) => {
      const contentHash = await storeConfigurationContent(tx, body.robot, body.configuration);
      const now = new Date(ctx.clock());
      const [row] = await tx
        .insert(configurations)
        .values({ name: body.name, robot: body.robot, ownerId: user.id, contentHash })
        .onConflictDoUpdate({
          target: [configurations.ownerId, configurations.robot, configurations.name],
          set: { contentHash, updatedAt: now },
        })
        .returning();
      return row;
    });
    return {
      rc: 'ok',
      configuration: {
        id: saved.id,
        name: saved.name,
        robot: saved.robot,
        updatedAt: saved.updatedAt.toISOString(),
        configuration: body.configuration,
      },
    };
  });

  app.delete('/api/configurations/:id', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id } = IdParamsSchema.parse(request.params);
    const deleted = await ctx.db
      .delete(configurations)
      .where(and(eq(configurations.id, id), eq(configurations.ownerId, user.id)))
      .returning({ id: configurations.id });
    if (deleted.length === 0) return sendError(reply, 404, 'not_found');
    return { rc: 'ok' };
  });
}
