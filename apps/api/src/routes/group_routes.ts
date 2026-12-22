import type { GroupSummary, MemberCard } from '@edulab/protocol';
import {
  AddMembersRequestSchema,
  ClassCodeSchema,
  CreateGroupRequestSchema,
  GroupLoginRequestSchema,
  RenameGroupRequestSchema,
  normalizeClassCode,
  toRobotId,
} from '@edulab/protocol';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { reserveClassCode } from '../auth/class_code.js';
import { verifyDummyPassword } from '../auth/password.js';
import {
  hashPicturePassword,
  openPicturePassword,
  randomPicturePassword,
  sealPicturePassword,
  verifyPicturePassword,
} from '../auth/picture_password.js';
import type { AuthUser } from '../auth/session.js';
import {
  endAllSessions,
  requireUser,
  requireGroupOwner,
  sendError,
  startSession,
} from '../auth/session.js';
import type { WindowLimit } from '../auth/throttle.js';
import { isUniqueViolation } from '../db/client.js';
import {
  configurations,
  programs,
  userGroupConfigurations,
  userGroupPrograms,
  userGroups,
  users,
} from '../db/schema.js';
import type { Queryable } from '../storage/content_store.js';
import type { RouteContext } from './route_context.js';
import { isLoadableRobot, loadableRobotIds } from './route_context.js';

/** Wrong pictures per member+IP, global distributed cap per member, and attempts per class/IP. */
const MEMBER_LOGIN_IP_LIMIT: WindowLimit = { perMinute: 5, perHour: 20 };
const MEMBER_LOGIN_GLOBAL_LIMIT: WindowLimit = { perMinute: 15, perHour: 60 };
const CLASS_LOGIN_LIMIT: WindowLimit = { perMinute: 60, perHour: 600 };
const LOOKUP_IP_LIMIT: WindowLimit = { perMinute: 120, perHour: 1000 };
const LOOKUP_NET_LIMIT: WindowLimit = { perMinute: 300, perHour: 2_500 };
const GROUP_WRITE_LIMIT: WindowLimit = { perMinute: 10, perHour: 60 };
const MAX_GROUPS_PER_USER = 50;
const MAX_MEMBERS_PER_GROUP = 100;
/** Max concurrent `scrypt` calls per bulk member batch so interactive logins never starve. */
const PREPARE_MEMBER_CONCURRENCY = 2;

const GroupParamsSchema = z.object({ id: z.uuid() });
const MemberParamsSchema = z.object({ id: z.uuid(), memberId: z.uuid() });
const CardsQuerySchema = z.object({ member: z.uuid().optional() });
const ProgramShareParamsSchema = z.object({ id: z.uuid(), programId: z.uuid() });
const ConfigurationShareParamsSchema = z.object({ id: z.uuid(), configurationId: z.uuid() });

type GroupRow = typeof userGroups.$inferSelect;

/** The number of members of a group, as a column. */
const memberCount = sql<number>`(SELECT count(*) FROM users m WHERE m.user_group_id = user_groups.id)::int`;

function summary(group: GroupRow, members: number): GroupSummary {
  return {
    id: group.id,
    name: group.name,
    classCode: group.classCode,
    robot: group.robot && isLoadableRobot(group.robot) ? group.robot : null,
    memberCount: members,
    createdAt: group.createdAt.toISOString(),
  };
}

interface PreparedMember {
  nickname: string;
  pictures: ReturnType<typeof randomPicturePassword>;
  passwordHash: string;
  pictureSecret: string;
}

/** Generates and hashes member picture passwords with bounded concurrency outside the DB transaction. */
async function prepareMembers(
  pictureKey: Buffer,
  nicknames: readonly string[],
): Promise<PreparedMember[]> {
  const prepared = new Array<PreparedMember>(nicknames.length);
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < nicknames.length) {
      const i = nextIndex++;
      const nickname = nicknames[i];
      const pictures = randomPicturePassword();
      prepared[i] = {
        nickname,
        pictures,
        passwordHash: await hashPicturePassword(pictures),
        pictureSecret: sealPicturePassword(pictures, pictureKey),
      };
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(PREPARE_MEMBER_CONCURRENCY, nicknames.length) }, () => worker()),
  );
  return prepared;
}

/** Inserts prepared members and returns their cards. */
async function insertMembers(
  db: Queryable,
  groupId: string,
  prepared: readonly PreparedMember[],
): Promise<MemberCard[]> {
  const cards: MemberCard[] = [];
  for (const item of prepared) {
    const [member] = await db
      .insert(users)
      .values({
        account: item.nickname,
        passwordHash: item.passwordHash,
        pictureSecret: item.pictureSecret,
        userGroupId: groupId,
      })
      .returning({ id: users.id });
    cards.push({ memberId: member.id, nickname: item.nickname, pictures: item.pictures });
  }
  return cards;
}

/** Whether `nicknames` has the same name twice, ignoring case. */
function hasDuplicates(nicknames: readonly string[]): boolean {
  return new Set(nicknames.map((n) => n.toLowerCase())).size !== nicknames.length;
}

/** Teachers' groups with class codes and picture passwords, and the members' login (`/api/groups`, `/api/class`). */
export function registerGroupRoutes(app: FastifyInstance, ctx: RouteContext): void {
  /** The group `id` of the teacher, or undefined after replying 404. */
  const ownGroup = async (
    user: AuthUser,
    id: string,
    reply: FastifyReply,
  ): Promise<GroupRow | undefined> => {
    const [group] = await ctx.db
      .select()
      .from(userGroups)
      .where(and(eq(userGroups.id, id), eq(userGroups.ownerId, user.id)));
    if (!group) sendError(reply, 404, 'not_found');
    return group;
  };

  /** The member of the teacher's group, or undefined after replying 404. */
  const ownMember = async (
    user: AuthUser,
    groupId: string,
    memberId: string,
    reply: FastifyReply,
  ) => {
    const group = await ownGroup(user, groupId, reply);
    if (!group) return undefined;
    const [member] = await ctx.db
      .select()
      .from(users)
      .where(and(eq(users.id, memberId), eq(users.userGroupId, group.id)));
    if (!member) sendError(reply, 404, 'not_found');
    return member;
  };

  /** The nicknames of a group's members, lower case. */
  const nicknamesOf = async (groupId: string): Promise<Set<string>> => {
    const rows = await ctx.db
      .select({ account: users.account })
      .from(users)
      .where(eq(users.userGroupId, groupId));
    return new Set(rows.map((row) => row.account.toLowerCase()));
  };

  app.get('/api/groups', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const rows = await ctx.db
      .select({ group: userGroups, members: memberCount })
      .from(userGroups)
      .where(eq(userGroups.ownerId, user.id))
      .orderBy(desc(userGroups.createdAt));
    return { rc: 'ok', groups: rows.map((row) => summary(row.group, row.members)) };
  });

  app.post('/api/groups', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const body = CreateGroupRequestSchema.parse(request.body);
    if (body.robot && !isLoadableRobot(body.robot)) {
      return sendError(reply, 400, 'invalid_request');
    }
    const wait = ctx.throttle.check([[`groupwrite:${user.id}`, GROUP_WRITE_LIMIT]]);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    if (hasDuplicates(body.members)) return sendError(reply, 400, 'name_taken');
    const [existingGroups] = await ctx.db
      .select({ count: sql<number>`count(*)::int` })
      .from(userGroups)
      .where(eq(userGroups.ownerId, user.id));
    if ((existingGroups?.count ?? 0) >= MAX_GROUPS_PER_USER) {
      return sendError(reply, 403, 'forbidden');
    }
    const prepared = await prepareMembers(ctx.pictureKey, body.members);
    try {
      const result = await ctx.db.transaction(async (tx) => {
        const classCode = await reserveClassCode(tx);
        const [group] = await tx
          .insert(userGroups)
          .values({ name: body.name, ownerId: user.id, classCode, robot: body.robot ?? null })
          .returning();
        const cards = await insertMembers(tx, group.id, prepared);
        return { group: summary(group, cards.length), cards };
      });
      await ctx.telemetry.recordEvent('group_created', toRobotId(body.robot ?? '') ?? '');
      return { rc: 'ok', ...result };
    } catch (error) {
      if (isUniqueViolation(error)) return sendError(reply, 409, 'name_taken');
      throw error;
    }
  });

  app.get('/api/groups/:id', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id } = GroupParamsSchema.parse(request.params);
    const group = await ownGroup(user, id, reply);
    if (!group) return reply;
    const members = await ctx.db
      .select({
        id: users.id,
        nickname: users.account,
        lastLoginAt: users.lastLoginAt,
        programCount: sql<number>`(SELECT count(*) FROM programs p WHERE p.owner_id = users.id)::int`,
      })
      .from(users)
      .where(eq(users.userGroupId, id))
      .orderBy(users.account);
    const robots = loadableRobotIds();
    const sharedPrograms =
      robots.length === 0
        ? []
        : await ctx.db
            .select({
              id: programs.id,
              name: programs.name,
              robot: programs.robot,
              sharedAt: userGroupPrograms.createdAt,
            })
            .from(userGroupPrograms)
            .innerJoin(programs, eq(programs.id, userGroupPrograms.programId))
            .where(and(eq(userGroupPrograms.userGroupId, id), inArray(programs.robot, robots)))
            .orderBy(desc(userGroupPrograms.createdAt));
    const sharedConfigurations =
      robots.length === 0
        ? []
        : await ctx.db
            .select({
              id: configurations.id,
              name: configurations.name,
              robot: configurations.robot,
              sharedAt: userGroupConfigurations.createdAt,
            })
            .from(userGroupConfigurations)
            .innerJoin(
              configurations,
              eq(configurations.id, userGroupConfigurations.configurationId),
            )
            .where(
              and(
                eq(userGroupConfigurations.userGroupId, id),
                inArray(configurations.robot, robots),
              ),
            )
            .orderBy(desc(userGroupConfigurations.createdAt));
    const shared = <T extends { sharedAt: Date }>(item: T) => ({
      ...item,
      sharedAt: item.sharedAt.toISOString(),
    });
    return {
      rc: 'ok',
      group: {
        ...summary(group, members.length),
        members: members.map((m) => ({ ...m, lastLoginAt: m.lastLoginAt?.toISOString() ?? null })),
        programs: sharedPrograms.map(shared),
        configurations: sharedConfigurations.map(shared),
      },
    };
  });

  app.patch('/api/groups/:id', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id } = GroupParamsSchema.parse(request.params);
    const { name } = RenameGroupRequestSchema.parse(request.body);
    const group = await ownGroup(user, id, reply);
    if (!group) return reply;
    await ctx.db.update(userGroups).set({ name }).where(eq(userGroups.id, id));
    return { rc: 'ok' };
  });

  app.delete('/api/groups/:id', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id } = GroupParamsSchema.parse(request.params);
    const group = await ownGroup(user, id, reply);
    if (!group) return reply;
    // The members, their sessions and programs go with the group; its code is never reused.
    await ctx.db.delete(userGroups).where(eq(userGroups.id, id));
    return { rc: 'ok' };
  });

  app.post('/api/groups/:id/members', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id } = GroupParamsSchema.parse(request.params);
    const body = AddMembersRequestSchema.parse(request.body);
    const wait = ctx.throttle.check([[`groupwrite:${user.id}`, GROUP_WRITE_LIMIT]]);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    const group = await ownGroup(user, id, reply);
    if (!group) return reply;
    const taken = await nicknamesOf(id);
    if (taken.size + body.members.length > MAX_MEMBERS_PER_GROUP) {
      return sendError(reply, 403, 'forbidden');
    }
    if (hasDuplicates(body.members) || body.members.some((n) => taken.has(n.toLowerCase()))) {
      return sendError(reply, 409, 'name_taken');
    }
    const prepared = await prepareMembers(ctx.pictureKey, body.members);
    try {
      const cards = await ctx.db.transaction((tx) => insertMembers(tx, id, prepared));
      return { rc: 'ok', group: summary(group, taken.size + cards.length), cards };
    } catch (error) {
      if (isUniqueViolation(error)) return sendError(reply, 409, 'name_taken');
      throw error;
    }
  });

  // The cards of all members, or of `member`; without the key they were sealed with, a member
  // needs a new card.
  app.get('/api/groups/:id/cards', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id } = GroupParamsSchema.parse(request.params);
    const { member } = CardsQuerySchema.parse(request.query);
    const group = await ownGroup(user, id, reply);
    if (!group) return reply;
    const rows = await ctx.db
      .select({ id: users.id, nickname: users.account, secret: users.pictureSecret })
      .from(users)
      .where(eq(users.userGroupId, id))
      .orderBy(users.account);
    const cards: MemberCard[] = [];
    const missing: string[] = [];
    for (const row of rows) {
      if (member && row.id !== member) continue;
      const pictures = row.secret ? openPicturePassword(row.secret, ctx.pictureKey) : undefined;
      if (pictures) cards.push({ memberId: row.id, nickname: row.nickname, pictures });
      else missing.push(row.nickname);
    }
    await ctx.telemetry.recordEvent('group_cards_fetched');
    return { rc: 'ok', group: summary(group, rows.length), cards, missing };
  });

  // A new card: new pictures, and the member's open sessions end.
  app.post('/api/groups/:id/members/:memberId/reset', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id, memberId } = MemberParamsSchema.parse(request.params);
    const wait = ctx.throttle.check([[`groupwrite:${user.id}`, GROUP_WRITE_LIMIT]]);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    const member = await ownMember(user, id, memberId, reply);
    if (!member) return reply;
    const pictures = randomPicturePassword();
    await ctx.db
      .update(users)
      .set({
        passwordHash: await hashPicturePassword(pictures),
        pictureSecret: sealPicturePassword(pictures, ctx.pictureKey),
      })
      .where(eq(users.id, memberId));
    await endAllSessions(ctx.db, memberId);
    await ctx.telemetry.recordEvent('group_member_reset');
    const [group] = await ctx.db
      .select({ group: userGroups, members: memberCount })
      .from(userGroups)
      .where(eq(userGroups.id, id));
    return {
      rc: 'ok',
      group: summary(group.group, group.members),
      cards: [{ memberId, nickname: member.account, pictures }],
    };
  });

  app.delete('/api/groups/:id/members/:memberId', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id, memberId } = MemberParamsSchema.parse(request.params);
    const member = await ownMember(user, id, memberId, reply);
    if (!member) return reply;
    await ctx.db.delete(users).where(eq(users.id, memberId));
    return { rc: 'ok' };
  });

  app.get('/api/groups/:id/members/:memberId/programs', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id, memberId } = MemberParamsSchema.parse(request.params);
    const member = await ownMember(user, id, memberId, reply);
    if (!member) return reply;
    const robots = loadableRobotIds();
    const rows =
      robots.length === 0
        ? []
        : await ctx.db
            .select({
              program: programs,
              versions: sql<number>`(SELECT count(*) FROM program_versions v WHERE v.program_id = programs.id)::int`,
            })
            .from(programs)
            .where(and(eq(programs.ownerId, memberId), inArray(programs.robot, robots)))
            .orderBy(desc(programs.updatedAt));
    return {
      rc: 'ok',
      programs: rows.map(({ program, versions }) => ({
        id: program.id,
        name: program.name,
        robot: program.robot,
        revision: program.revision,
        updatedAt: program.updatedAt.toISOString(),
        versionCount: versions,
        owner: member.account,
      })),
      templates: [],
    };
  });

  // Templates: the teacher offers their own programs and configurations to a group.
  app.put('/api/groups/:id/programs/:programId', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id, programId } = ProgramShareParamsSchema.parse(request.params);
    const group = await ownGroup(user, id, reply);
    if (!group) return reply;
    const [program] = await ctx.db
      .select({ id: programs.id, robot: programs.robot })
      .from(programs)
      .where(and(eq(programs.id, programId), eq(programs.ownerId, user.id)));
    if (!program || !isLoadableRobot(program.robot)) return sendError(reply, 404, 'not_found');
    await ctx.db
      .insert(userGroupPrograms)
      .values({ userGroupId: id, programId })
      .onConflictDoNothing();
    await ctx.telemetry.recordEvent('template_shared_program', toRobotId(program.robot) ?? '');
    return { rc: 'ok' };
  });

  app.delete('/api/groups/:id/programs/:programId', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id, programId } = ProgramShareParamsSchema.parse(request.params);
    const group = await ownGroup(user, id, reply);
    if (!group) return reply;
    await ctx.db
      .delete(userGroupPrograms)
      .where(
        and(eq(userGroupPrograms.userGroupId, id), eq(userGroupPrograms.programId, programId)),
      );
    return { rc: 'ok' };
  });

  app.put('/api/groups/:id/configurations/:configurationId', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id, configurationId } = ConfigurationShareParamsSchema.parse(request.params);
    const group = await ownGroup(user, id, reply);
    if (!group) return reply;
    const [configuration] = await ctx.db
      .select({ id: configurations.id, robot: configurations.robot })
      .from(configurations)
      .where(and(eq(configurations.id, configurationId), eq(configurations.ownerId, user.id)));
    if (!configuration || !isLoadableRobot(configuration.robot)) {
      return sendError(reply, 404, 'not_found');
    }
    await ctx.db
      .insert(userGroupConfigurations)
      .values({ userGroupId: id, configurationId })
      .onConflictDoNothing();
    await ctx.telemetry.recordEvent('template_shared_config', toRobotId(configuration.robot) ?? '');
    return { rc: 'ok' };
  });

  app.delete('/api/groups/:id/configurations/:configurationId', async (request, reply) => {
    const user = requireGroupOwner(request, reply);
    if (!user) return reply;
    const { id, configurationId } = ConfigurationShareParamsSchema.parse(request.params);
    const group = await ownGroup(user, id, reply);
    if (!group) return reply;
    await ctx.db
      .delete(userGroupConfigurations)
      .where(
        and(
          eq(userGroupConfigurations.userGroupId, id),
          eq(userGroupConfigurations.configurationId, configurationId),
        ),
      );
    return { rc: 'ok' };
  });

  // The groups a program or configuration is offered to, for the share dialog.
  app.get('/api/programs/:id/groups', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id } = GroupParamsSchema.parse(request.params);
    const rows = await ctx.db
      .select({ groupId: userGroupPrograms.userGroupId })
      .from(userGroupPrograms)
      .innerJoin(userGroups, eq(userGroups.id, userGroupPrograms.userGroupId))
      .where(and(eq(userGroupPrograms.programId, id), eq(userGroups.ownerId, user.id)));
    return { rc: 'ok', groupIds: rows.map((row) => row.groupId) };
  });

  app.get('/api/configurations/:id/groups', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    const { id } = GroupParamsSchema.parse(request.params);
    const rows = await ctx.db
      .select({ groupId: userGroupConfigurations.userGroupId })
      .from(userGroupConfigurations)
      .innerJoin(userGroups, eq(userGroups.id, userGroupConfigurations.userGroupId))
      .where(and(eq(userGroupConfigurations.configurationId, id), eq(userGroups.ownerId, user.id)));
    return { rc: 'ok', groupIds: rows.map((row) => row.groupId) };
  });

  /** The group with a typed class code, or undefined. */
  const groupByCode = async (typed: string): Promise<GroupRow | undefined> => {
    const code = ClassCodeSchema.safeParse(normalizeClassCode(typed));
    if (!code.success) return undefined;
    const [group] = await ctx.db
      .select()
      .from(userGroups)
      .where(eq(userGroups.classCode, code.data));
    return group;
  };

  // What a student sees after typing or scanning the class code: the members to pick from.
  app.get('/api/class/:code', async (request, reply) => {
    const { code } = z.object({ code: z.string().max(20) }).parse(request.params);
    const wait = ctx.throttle.check([
      [`class:${ctx.throttle.ipKey(request.ip)}`, LOOKUP_IP_LIMIT],
      [`class:${ctx.throttle.coarseIpKey(request.ip)}`, LOOKUP_NET_LIMIT],
    ]);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    const group = await groupByCode(code);
    if (!group) {
      await ctx.telemetry.recordEvent('class_lookup_not_found');
      return sendError(reply, 404, 'not_found');
    }
    await ctx.telemetry.recordEvent('class_lookup_ok');
    const members = await ctx.db
      .select({ nickname: users.account })
      .from(users)
      .where(eq(users.userGroupId, group.id))
      .orderBy(users.account);
    return {
      rc: 'ok',
      group: { name: group.name, classCode: group.classCode },
      members: members.map((m) => m.nickname),
    };
  });

  app.post('/api/class/login', async (request, reply) => {
    const body = GroupLoginRequestSchema.parse(request.body);
    const ipKey = ctx.throttle.ipKey(request.ip);
    const lowerNickname = body.nickname.toLowerCase();
    const codeKey = normalizeClassCode(body.classCode).slice(0, 20);
    const ipReservation = ctx.throttle.reserve([
      [`classlogin:${ipKey}`, CLASS_LOGIN_LIMIT],
      [`classlogin:${ctx.throttle.coarseIpKey(request.ip)}`, { perMinute: 300, perHour: 2_000 }],
      [`member_code:${codeKey}:${lowerNickname}:${ipKey}`, MEMBER_LOGIN_IP_LIMIT],
    ]);
    if (ipReservation.wait > 0) {
      return sendError(reply, 429, 'too_many_requests', ipReservation.wait);
    }

    const group = await groupByCode(body.classCode);
    if (!group) {
      await verifyDummyPassword();
      await ctx.telemetry.recordEvent('login_group_failed');
      return sendError(reply, 401, 'invalid_credentials');
    }
    const keys: Array<[string, WindowLimit]> = [
      [`member_global:${group.id}:${lowerNickname}`, MEMBER_LOGIN_GLOBAL_LIMIT],
      [`classlogin:${group.id}:${ipKey}`, CLASS_LOGIN_LIMIT],
    ];
    // Reserve before awaiting scrypt so parallel bursts cannot bypass the limit.
    const reservation = ctx.throttle.reserve(keys);
    if (reservation.wait > 0) return sendError(reply, 429, 'too_many_requests', reservation.wait);
    const [member] = await ctx.db
      .select()
      .from(users)
      .where(
        and(
          eq(users.userGroupId, group.id),
          sql`lower(${users.account}) = lower(${body.nickname})`,
        ),
      );
    if (!member) {
      // Avoid timing side-channel attacks: spend the same time for non-existing users.
      await verifyDummyPassword();
      await ctx.telemetry.recordEvent('login_group_failed');
      return sendError(reply, 401, 'invalid_credentials');
    }
    if (!(await verifyPicturePassword(body.pictures, member.passwordHash))) {
      await ctx.telemetry.recordEvent('login_group_failed');
      return sendError(reply, 401, 'invalid_credentials');
    }
    ipReservation.release();
    reservation.release();
    await startSession(ctx.db, reply, {
      userId: member.id,
      kind: 'group',
      persistent: false,
      now: ctx.clock(),
      secure: ctx.secureCookies,
      previousSessionHash: request.user?.sessionHash,
    });
    await ctx.telemetry.recordEvent('login_group_ok');
    return {
      rc: 'ok',
      user: {
        id: member.id,
        account: member.account,
        kind: 'group',
        email: null,
        emailVerified: false,
        ageConfirmed16: false,
        group: { id: group.id, name: group.name, classCode: group.classCode },
      },
    };
  });
}
