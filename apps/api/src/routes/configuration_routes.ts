import type { ConfigurationSummary, GroupRef } from '@edulab/protocol';
import {
  ConfigurationModelSchema,
  ProgramListQuerySchema,
  RenameConfigurationRequestSchema,
  SaveConfigurationRequestSchema,
  toRobotId,
} from '@edulab/protocol';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, sendError } from '../auth/session.js';
import { configurations, contents, userGroupConfigurations } from '../db/schema.js';
import {
  checkUserStorageQuota,
  lockUserStorageQuota,
  MAX_WRITE_BYTES_PER_HOUR,
  prepareConfigurationContent,
  storePreparedContent,
  unpackJson,
  writeWithContent,
} from '../storage/content_store.js';
import { WRITE_LIMIT } from './program_routes.js';
import type { RouteContext } from './route_context.js';
import { isLoadableRobot, loadableRobotIds } from './route_context.js';

const CONFIGURATION_BODY_LIMIT = 64 * 1024;
const IdParamsSchema = z.object({ id: z.uuid() });

async function summary(
  row: typeof configurations.$inferSelect,
  content: Buffer,
  group?: GroupRef,
): Promise<ConfigurationSummary> {
  return {
    id: row.id,
    name: row.name,
    robot: row.robot,
    updatedAt: row.updatedAt.toISOString(),
    configuration: ConfigurationModelSchema.parse(await unpackJson(content)),
    ...(group ? { group } : {}),
  };
}

/** Named robot configurations stored in the cloud (`/api/configurations`). */
export function registerConfigurationRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/configurations', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const query = ProgramListQuerySchema.parse(request.query);
    const robots = query.robot
      ? isLoadableRobot(query.robot)
        ? [query.robot]
        : []
      : loadableRobotIds();
    if (robots.length === 0) return { rc: 'ok', configurations: [] };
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
    const [templateSummaries, ownSummaries] = await Promise.all([
      Promise.all(
        templates.map((row) => summary(row.configuration, row.content, group ?? undefined)),
      ),
      Promise.all(own.map((row) => summary(row.configuration, row.content))),
    ]);
    return {
      rc: 'ok',
      configurations: [...templateSummaries, ...ownSummaries],
    };
  });

  app.put(
    '/api/configurations',
    { bodyLimit: CONFIGURATION_BODY_LIMIT },
    async (request, reply) => {
      const user = requireUser(request, reply);
      if (!user) return reply;
      const body = SaveConfigurationRequestSchema.parse(request.body);
      if (!isLoadableRobot(body.robot)) return sendError(reply, 400, 'invalid_request');
      const prepared = prepareConfigurationContent(body.robot, body.configuration);
      const wait = ctx.throttle.check([[`write:${user.id}`, WRITE_LIMIT]]);
      if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
      const byteWait = ctx.throttle.checkBytes(
        `write_bytes:${user.id}`,
        prepared.byteSize,
        MAX_WRITE_BYTES_PER_HOUR,
      );
      if (byteWait > 0) return sendError(reply, 429, 'too_many_requests', byteWait);
      // A configuration of the same name and robot is replaced.
      const outcome = await writeWithContent(ctx.db, async (tx) => {
        await lockUserStorageQuota(tx, user.id);
        const [existing] = await tx
          .select({ id: configurations.id, byteSize: contents.byteSize })
          .from(configurations)
          .innerJoin(contents, eq(contents.hash, configurations.contentHash))
          .where(
            and(
              eq(configurations.ownerId, user.id),
              eq(configurations.robot, body.robot),
              eq(configurations.name, body.name),
            ),
          );
        const delta = prepared.byteSize - (existing?.byteSize ?? 0);
        if (
          !(await checkUserStorageQuota(tx, user.id, {
            creatingConfiguration: !existing,
            additionalBytes: delta,
          }))
        ) {
          return { kind: 'quota' as const };
        }
        const contentHash = await storePreparedContent(tx, prepared);
        const now = new Date(ctx.clock());
        const [row] = await tx
          .insert(configurations)
          .values({ name: body.name, robot: body.robot, ownerId: user.id, contentHash })
          .onConflictDoUpdate({
            target: [configurations.ownerId, configurations.robot, configurations.name],
            set: { contentHash, updatedAt: now },
          })
          .returning();
        return { kind: 'ok' as const, row, created: !existing };
      });
      if (outcome.kind === 'quota') return sendError(reply, 403, 'forbidden');
      if (outcome.created) {
        await ctx.telemetry.recordEvent('config_saved', toRobotId(outcome.row.robot) ?? '');
      }
      return {
        rc: 'ok',
        configuration: {
          id: outcome.row.id,
          name: outcome.row.name,
          robot: outcome.row.robot,
          updatedAt: outcome.row.updatedAt.toISOString(),
          configuration: body.configuration,
        },
      };
    },
  );

  app.patch('/api/configurations/:id', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id } = IdParamsSchema.parse(request.params);
    const { name } = RenameConfigurationRequestSchema.parse(request.body);
    const [own] = await ctx.db
      .select({ configuration: configurations, content: contents.content })
      .from(configurations)
      .innerJoin(contents, eq(contents.hash, configurations.contentHash))
      .where(and(eq(configurations.id, id), eq(configurations.ownerId, user.id)));
    if (!own || !isLoadableRobot(own.configuration.robot)) {
      return sendError(reply, 404, 'not_found');
    }
    const { robot } = own.configuration;
    if (name !== own.configuration.name) {
      const [taken] = await ctx.db
        .select({ id: configurations.id })
        .from(configurations)
        .where(
          and(
            eq(configurations.ownerId, user.id),
            eq(configurations.robot, robot),
            eq(configurations.name, name),
          ),
        );
      if (taken) return sendError(reply, 409, 'name_taken');
    }
    const [renamed] = await ctx.db
      .update(configurations)
      .set({ name, updatedAt: new Date(ctx.clock()) })
      .where(eq(configurations.id, id))
      .returning();
    return { rc: 'ok', configuration: await summary(renamed, own.content) };
  });

  app.delete('/api/configurations/:id', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id } = IdParamsSchema.parse(request.params);
    const robots = loadableRobotIds();
    if (robots.length === 0) return sendError(reply, 404, 'not_found');
    const deleted = await ctx.db
      .delete(configurations)
      .where(
        and(
          eq(configurations.id, id),
          eq(configurations.ownerId, user.id),
          inArray(configurations.robot, robots),
        ),
      )
      .returning({ id: configurations.id });
    if (deleted.length === 0) return sendError(reply, 404, 'not_found');
    return { rc: 'ok' };
  });
}
