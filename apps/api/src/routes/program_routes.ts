import { workspaceFromCanonical } from '@edulab/core-ast';
import type {
  ProgramDocument,
  ProgramDraft,
  ProgramSummary,
  ProgramVersion,
  TemplateSummary,
} from '@edulab/protocol';
import {
  AddVersionRequestSchema,
  CopyProgramRequestSchema,
  CreateProgramRequestSchema,
  ProgramDocumentSchema,
  ProgramDraftSchema,
  StoredSimLayoutSchema,
  ProgramListQuerySchema,
  numberedProgramName,
  RenameProgramRequestSchema,
  SaveDraftRequestSchema,
} from '@edulab/protocol';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { AuthUser } from '../auth/session.js';
import { requireUser, sendError } from '../auth/session.js';
import type { WindowLimit } from '../auth/throttle.js';
import {
  contents,
  programVersions,
  programs,
  userGroupPrograms,
  userGroups,
  users,
} from '../db/schema.js';
import type { Queryable } from '../storage/content_store.js';
import {
  packJson,
  readContent,
  storeProgramContent,
  unpackJson,
  writeWithContent,
} from '../storage/content_store.js';
import type { RouteContext } from './route_context.js';
import { isLoadableRobot, loadableRobotIds } from './route_context.js';

/** Saves and versions per user; autosave and runs stay far below. */
export const WRITE_LIMIT: WindowLimit = { perMinute: 60, perHour: 1500 };

/** The largest draft or version: a big program and its configuration. */
const PROGRAM_BODY_LIMIT = 1024 * 1024;
const MAX_PROGRAMS_PER_USER = 200;
const MAX_VERSIONS_PER_PROGRAM = 100;
/** Extra versions dropped when pruning so subsequent saves do not prune on every request. */
const VERSION_PRUNE_HEADROOM = 5;
const MAX_STORAGE_BYTES_PER_USER = 50 * 1024 * 1024;

const IdParamsSchema = z.object({ id: z.uuid() });
const VersionParamsSchema = z.object({ id: z.uuid(), versionId: z.uuid() });

type ProgramRow = typeof programs.$inferSelect;

/** The number of versions of a program, as a column; table names are spelled out, since Drizzle leaves them off inside `sql`. */
const versionCount = sql<number>`(SELECT count(*) FROM program_versions v WHERE v.program_id = programs.id)::int`;

function summary(row: ProgramRow, versions: number, owner?: string): ProgramSummary {
  return {
    id: row.id,
    name: row.name,
    robot: row.robot,
    revision: row.revision,
    updatedAt: row.updatedAt.toISOString(),
    versionCount: versions,
    ...(owner !== undefined ? { owner } : {}),
  };
}

function versionOf(row: typeof programVersions.$inferSelect, blockCount: number): ProgramVersion {
  return {
    id: row.id,
    trigger: row.trigger,
    label: row.label,
    blockCount,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Whether `user` may read `program`'s version history: owner or teacher with `ADMIN_READ`. */
async function canReadProgramHistory(
  ctx: RouteContext,
  user: AuthUser,
  program: ProgramRow,
): Promise<boolean> {
  if (program.ownerId === user.id) return true;
  const [teacherOf] = await ctx.db
    .select({ id: userGroups.id })
    .from(users)
    .innerJoin(userGroups, eq(userGroups.id, users.userGroupId))
    .where(
      and(
        eq(users.id, program.ownerId),
        eq(userGroups.ownerId, user.id),
        eq(userGroups.accessRight, 'ADMIN_READ'),
      ),
    );
  return teacherOf !== undefined;
}

/** Whether `user` may read `program`: their own, a template of their group, or a member's. */
export async function canReadProgram(
  ctx: RouteContext,
  user: AuthUser,
  program: ProgramRow,
): Promise<boolean> {
  if (await canReadProgramHistory(ctx, user, program)) return true;
  if (user.group) {
    const [template] = await ctx.db
      .select()
      .from(userGroupPrograms)
      .where(
        and(
          eq(userGroupPrograms.userGroupId, user.group.id),
          eq(userGroupPrograms.programId, program.id),
        ),
      );
    if (template) return true;
  }
  return false;
}

/** The program `id` if `user` has the requested access, or undefined after replying 404. */
async function findProgram(
  ctx: RouteContext,
  user: AuthUser,
  id: string,
  reply: FastifyReply,
  access: 'read' | 'own' | 'history',
): Promise<ProgramRow | undefined> {
  const [program] = await ctx.db.select().from(programs).where(eq(programs.id, id));
  const allowed =
    program &&
    (access === 'own'
      ? program.ownerId === user.id
      : access === 'history'
        ? await canReadProgramHistory(ctx, user, program)
        : await canReadProgram(ctx, user, program));
  if (allowed) return program;
  // Programs of others are as unknown as missing ones.
  sendError(reply, 404, 'not_found');
  return undefined;
}

/** Whether `name` is free among the user's programs for `robot`. */
async function nameIsFree(
  db: Queryable,
  ownerId: string,
  robot: string,
  name: string,
): Promise<boolean> {
  const found = await db
    .select({ id: programs.id })
    .from(programs)
    .where(and(eq(programs.ownerId, ownerId), eq(programs.robot, robot), eq(programs.name, name)));
  return found.length === 0;
}

/** `name`, or `name (2)`, `name (3)`, … if the user has a program of that name. */
async function freeName(db: Queryable, ownerId: string, robot: string, name: string) {
  const existing = await db
    .select({ name: programs.name })
    .from(programs)
    .where(and(eq(programs.ownerId, ownerId), eq(programs.robot, robot)));
  const taken = new Set(existing.map((row) => row.name));
  let candidate = name;
  for (let n = 2; taken.has(candidate); n++) {
    candidate = numberedProgramName(name, n);
  }
  return candidate;
}

/** Checks per-user program count and total draft+content storage quotas. */
async function checkUserProgramQuota(
  db: Queryable,
  ownerId: string,
  opts: { creating?: boolean; additionalBytes?: number } = {},
): Promise<boolean> {
  const [stats] = await db
    .select({
      count: sql<number>`count(*)::int`,
      draftBytes: sql<number>`coalesce(sum(octet_length(${programs.draft})), 0)::int`,
    })
    .from(programs)
    .where(eq(programs.ownerId, ownerId));
  if (opts.creating && (stats?.count ?? 0) >= MAX_PROGRAMS_PER_USER) return false;
  const [contentStats] = await db
    .select({
      versionBytes: sql<number>`coalesce(sum(${contents.byteSize}), 0)::int`,
    })
    .from(programVersions)
    .innerJoin(programs, eq(programs.id, programVersions.programId))
    .innerJoin(contents, eq(contents.hash, programVersions.contentHash))
    .where(eq(programs.ownerId, ownerId));
  const totalBytes =
    (stats?.draftBytes ?? 0) + (contentStats?.versionBytes ?? 0) + (opts.additionalBytes ?? 0);
  return totalBytes <= MAX_STORAGE_BYTES_PER_USER;
}

/** The latest version of a program, or undefined if it has none. */
async function latestVersion(db: Queryable, programId: string) {
  const [latest] = await db
    .select()
    .from(programVersions)
    .where(eq(programVersions.programId, programId))
    .orderBy(desc(programVersions.seq))
    .limit(1);
  return latest;
}

/** Creates a program of `ownerId` with a draft and, if given, a first version's content. */
async function createProgram(
  ctx: RouteContext,
  options: {
    ownerId: string;
    authorId: string | null;
    name: string;
    draft: ProgramDraft;
    firstVersion?: { contentHash: string; trigger: 'save' };
  },
): Promise<ProgramRow> {
  const [created] = await ctx.db
    .insert(programs)
    .values({
      name: options.name,
      robot: options.draft.robot,
      ownerId: options.ownerId,
      authorId: options.authorId,
      draft: packJson(options.draft),
    })
    .returning();
  if (options.firstVersion) {
    await ctx.db.insert(programVersions).values({ programId: created.id, ...options.firstVersion });
  }
  return created;
}

/** Cloud programs with drafts and versions (`/api/programs`). */
export function registerProgramRoutes(app: FastifyInstance, ctx: RouteContext): void {
  const writeThrottled = (user: AuthUser, reply: FastifyReply): FastifyReply | undefined => {
    const wait = ctx.throttle.check([[`write:${user.id}`, WRITE_LIMIT]]);
    return wait > 0 ? sendError(reply, 429, 'too_many_requests', wait) : undefined;
  };

  app.get('/api/programs', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const query = ProgramListQuerySchema.parse(request.query);
    const robots = query.robot ? [query.robot] : loadableRobotIds();
    const own = await ctx.db
      .select({ program: programs, versions: versionCount })
      .from(programs)
      .where(and(eq(programs.ownerId, user.id), inArray(programs.robot, robots)))
      .orderBy(desc(programs.updatedAt));
    const group = user.group;
    const templates: TemplateSummary[] = group
      ? (
          await ctx.db
            .select({ program: programs })
            .from(userGroupPrograms)
            .innerJoin(programs, eq(programs.id, userGroupPrograms.programId))
            .where(
              and(eq(userGroupPrograms.userGroupId, group.id), inArray(programs.robot, robots)),
            )
            .orderBy(programs.name)
        ).map(({ program }) => ({
          id: program.id,
          name: program.name,
          robot: program.robot,
          group,
        }))
      : [];
    return {
      rc: 'ok',
      programs: own.map((row) => summary(row.program, row.versions)),
      templates,
    };
  });

  app.post('/api/programs', { bodyLimit: PROGRAM_BODY_LIMIT }, async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const body = CreateProgramRequestSchema.parse(request.body);
    if (!isLoadableRobot(body.draft.robot)) return sendError(reply, 400, 'invalid_request');
    const limited = writeThrottled(user, reply);
    if (limited) return limited;
    if (!(await nameIsFree(ctx.db, user.id, body.draft.robot, body.name))) {
      return sendError(reply, 409, 'name_taken');
    }
    const packedSize = packJson(body.draft).byteLength;
    if (
      !(await checkUserProgramQuota(ctx.db, user.id, {
        creating: true,
        additionalBytes: packedSize,
      }))
    ) {
      return sendError(reply, 403, 'forbidden');
    }
    const created = await createProgram(ctx, {
      ownerId: user.id,
      authorId: user.id,
      name: body.name,
      draft: body.draft,
    });
    return { rc: 'ok', program: summary(created, 0), draft: body.draft };
  });

  app.get('/api/programs/:id', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id } = IdParamsSchema.parse(request.params);
    const program = await findProgram(ctx, user, id, reply, 'read');
    if (!program) return reply;
    const [counted] = await ctx.db
      .select({ versions: versionCount })
      .from(programs)
      .where(eq(programs.id, id));
    const [owner] = await ctx.db
      .select({ account: users.account })
      .from(users)
      .where(eq(users.id, program.ownerId));
    return {
      rc: 'ok',
      program: summary(
        program,
        counted?.versions ?? 0,
        program.ownerId === user.id ? undefined : owner?.account,
      ),
      draft: ProgramDraftSchema.parse(unpackJson(program.draft)),
    };
  });

  app.put('/api/programs/:id/draft', { bodyLimit: PROGRAM_BODY_LIMIT }, async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id } = IdParamsSchema.parse(request.params);
    const body = SaveDraftRequestSchema.parse(request.body);
    const limited = writeThrottled(user, reply);
    if (limited) return limited;
    const packedDraft = packJson(body.draft);
    if (
      !(await checkUserProgramQuota(ctx.db, user.id, { additionalBytes: packedDraft.byteLength }))
    ) {
      return sendError(reply, 403, 'forbidden');
    }
    // Only a save of the latest revision wins; another tab's save makes this one a conflict.
    const updated = await ctx.db
      .update(programs)
      .set({
        draft: packedDraft,
        revision: body.revision + 1,
        updatedAt: new Date(ctx.clock()),
      })
      .where(
        and(
          eq(programs.id, id),
          eq(programs.ownerId, user.id),
          eq(programs.revision, body.revision),
          eq(programs.robot, body.draft.robot),
        ),
      )
      .returning({ revision: programs.revision });
    if (updated[0]) return { rc: 'ok', revision: updated[0].revision };
    const program = await findProgram(ctx, user, id, reply, 'own');
    if (!program) return reply;
    if (program.robot !== body.draft.robot) return sendError(reply, 400, 'invalid_request');
    return sendError(reply, 409, 'conflict');
  });

  app.patch('/api/programs/:id', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id } = IdParamsSchema.parse(request.params);
    const { name } = RenameProgramRequestSchema.parse(request.body);
    const program = await findProgram(ctx, user, id, reply, 'own');
    if (!program) return reply;
    if (name !== program.name && !(await nameIsFree(ctx.db, user.id, program.robot, name))) {
      return sendError(reply, 409, 'name_taken');
    }
    const [renamed] = await ctx.db
      .update(programs)
      .set({ name, updatedAt: new Date(ctx.clock()) })
      .where(eq(programs.id, id))
      .returning();
    return { rc: 'ok', program: summary(renamed, 0) };
  });

  // Copies a program the user may read: their own, a template, or a member's.
  app.post('/api/programs/:id/copy', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id } = IdParamsSchema.parse(request.params);
    const body = CopyProgramRequestSchema.parse(request.body ?? {});
    const program = await findProgram(ctx, user, id, reply, 'read');
    if (!program) return reply;
    const limited = writeThrottled(user, reply);
    if (limited) return limited;
    if (!(await checkUserProgramQuota(ctx.db, user.id, { creating: true }))) {
      return sendError(reply, 403, 'forbidden');
    }
    const latest = await latestVersion(ctx.db, program.id);
    const draft = ProgramDraftSchema.parse(unpackJson(program.draft));
    const created = await createProgram(ctx, {
      ownerId: user.id,
      authorId: program.authorId,
      name: await freeName(ctx.db, user.id, program.robot, body.name ?? program.name),
      draft,
      // The copy starts with the original's content, which is stored only once.
      ...(latest ? { firstVersion: { contentHash: latest.contentHash, trigger: 'save' } } : {}),
    });
    return { rc: 'ok', program: summary(created, latest ? 1 : 0), draft };
  });

  app.delete('/api/programs/:id', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id } = IdParamsSchema.parse(request.params);
    const program = await findProgram(ctx, user, id, reply, 'own');
    if (!program) return reply;
    // Its versions go too; contents no one refers to any more are swept later.
    await ctx.db.delete(programs).where(eq(programs.id, id));
    return { rc: 'ok' };
  });

  app.post(
    '/api/programs/:id/versions',
    { bodyLimit: PROGRAM_BODY_LIMIT },
    async (request, reply) => {
      const user = requireUser(request, reply);
      if (!user) return reply;
      const { id } = IdParamsSchema.parse(request.params);
      const body = AddVersionRequestSchema.parse(request.body);
      const program = await findProgram(ctx, user, id, reply, 'own');
      if (!program) return reply;
      if (program.robot !== body.program.robot) return sendError(reply, 400, 'invalid_request');
      const limited = writeThrottled(user, reply);
      if (limited) return limited;
      if (!(await checkUserProgramQuota(ctx.db, user.id))) {
        return sendError(reply, 403, 'forbidden');
      }

      const version = await writeWithContent(ctx.db, async (tx) => {
        const { hash, blockCount } = await storeProgramContent(tx, body.program);
        const latest = await latestVersion(tx, id);
        const simLayout = body.program.sim ?? null;
        // An unchanged program adds nothing, even if the robot moved; a label names the latest
        // version.
        if (latest?.contentHash === hash) {
          if (!body.label) return null;
          const [labelled] = await tx
            .update(programVersions)
            .set({ label: body.label })
            .where(eq(programVersions.id, latest.id))
            .returning();
          return versionOf(labelled, blockCount);
        }
        // When at or above the cap, prune the oldest versions below MAX_VERSIONS_PER_PROGRAM - VERSION_PRUNE_HEADROOM.
        const [verCount] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(programVersions)
          .where(eq(programVersions.programId, id));
        const count = verCount?.count ?? 0;
        if (count >= MAX_VERSIONS_PER_PROGRAM) {
          const toDelete = count - (MAX_VERSIONS_PER_PROGRAM - VERSION_PRUNE_HEADROOM - 1);
          const oldest = tx
            .select({ id: programVersions.id })
            .from(programVersions)
            .where(eq(programVersions.programId, id))
            .orderBy(asc(programVersions.seq))
            .limit(toDelete);
          await tx.delete(programVersions).where(inArray(programVersions.id, oldest));
        }
        const [created] = await tx
          .insert(programVersions)
          .values({
            programId: id,
            contentHash: hash,
            trigger: body.trigger,
            label: body.label ?? null,
            simLayout,
            createdAt: new Date(ctx.clock()),
          })
          .returning();
        return versionOf(created, blockCount);
      });
      return { rc: 'ok', version };
    },
  );

  app.get('/api/programs/:id/versions', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id } = IdParamsSchema.parse(request.params);
    // Group members of a shared template cannot inspect its earlier versions (solutions).
    const program = await findProgram(ctx, user, id, reply, 'history');
    if (!program) return reply;
    const rows = await ctx.db
      .select({ version: programVersions, blockCount: contents.blockCount })
      .from(programVersions)
      .innerJoin(contents, eq(contents.hash, programVersions.contentHash))
      .where(eq(programVersions.programId, id))
      .orderBy(desc(programVersions.seq));
    return { rc: 'ok', versions: rows.map((row) => versionOf(row.version, row.blockCount)) };
  });

  app.get('/api/programs/:id/versions/:versionId', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id, versionId } = VersionParamsSchema.parse(request.params);
    const program = await findProgram(ctx, user, id, reply, 'history');
    if (!program) return reply;
    const [row] = await ctx.db
      .select({ version: programVersions, blockCount: contents.blockCount })
      .from(programVersions)
      .innerJoin(contents, eq(contents.hash, programVersions.contentHash))
      .where(and(eq(programVersions.id, versionId), eq(programVersions.programId, id)));
    if (!row) return sendError(reply, 404, 'not_found');
    const document: ProgramDocument = ProgramDocumentSchema.parse(
      await readContent(ctx.db, row.version.contentHash),
    );
    const restored: ProgramDraft = {
      ...document,
      program: { ...workspaceFromCanonical(document.program) },
      ...(row.version.simLayout ? { sim: StoredSimLayoutSchema.parse(row.version.simLayout) } : {}),
    };
    return { rc: 'ok', version: versionOf(row.version, row.blockCount), program: restored };
  });
}
