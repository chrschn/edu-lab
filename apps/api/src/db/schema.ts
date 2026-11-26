/** Database schema; after changing it, run `pnpm run db:generate` and commit `apps/api/drizzle/`. */
import { GROUP_ACCESS_RIGHTS, SHARE_RELATIONS, USER_ROLES } from '@edulab/protocol';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const userRole = pgEnum('user_role', USER_ROLES);

/** `'scrypt'`, or `'scrypt-over-sha1'` for migrated accounts not upgraded on login yet. */
export const passwordHashAlgorithm = pgEnum('password_hash_algorithm', [
  'scrypt',
  'scrypt-over-sha1',
]);

export const groupAccessRight = pgEnum('group_access_right', GROUP_ACCESS_RIGHTS);

export const shareRelation = pgEnum('share_relation', SHARE_RELATIONS);

/** User accounts (legacy `USER` table). */
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /** Legacy `USER.ID` of a migrated account. */
    legacyId: integer('legacy_id'),
    account: text('account').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    /** Salt of a legacy `<salt>:<sha1>` password, until the account is upgraded on login. */
    legacySaltHex: text('legacy_salt_hex'),
    hashAlgorithm: passwordHashAlgorithm('hash_algorithm').notNull().default('scrypt'),
    email: text('email'),
    userName: text('user_name').notNull().default(''),
    role: userRole('role').notNull().default('STUDENT'),
    /** The group whose teacher created this student account, as in the legacy lab. */
    userGroupId: uuid('user_group_id').references((): AnyPgColumn => userGroups.id, {
      onDelete: 'cascade',
    }),
    isActivated: boolean('is_activated').notNull().default(false),
    youngerThan14: boolean('younger_than_14').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  },
  (t) => [index('users_user_group_id_idx').on(t.userGroupId)],
);

/** Student groups of a teacher (legacy `USERGROUP` table). */
export const userGroups = pgTable(
  'user_groups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /** Legacy `USERGROUP.ID` of a migrated group. */
    legacyId: integer('legacy_id'),
    name: text('name').notNull(),
    ownerId: uuid('owner_id')
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: 'cascade' }),
    accessRight: groupAccessRight('access_right').notNull().default('ADMIN_READ'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('user_groups_owner_id_idx').on(t.ownerId)],
);

/** Saved robot configurations (legacy `CONFIGURATION` and `CONFIGURATION_DATA` tables). */
export const configurations = pgTable(
  'configurations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    robot: text('robot').notNull(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Legacy `CONFIGURATION_HASH`, or the SHA-256 of `configurationJson`. */
    configHash: text('config_hash').notNull(),
    /** The `ConfigurationModel` as JSON. */
    configurationJson: jsonb('configuration_json').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('configurations_owner_id_idx').on(t.ownerId, t.robot)],
);

/** Programs and gallery entries (legacy `PROGRAM` table, likes from `USER_PROGRAM_LIKE`). */
export const programs = pgTable(
  'programs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /** Legacy `PROGRAM.ID` of a migrated program. */
    legacyId: integer('legacy_id'),
    name: text('name').notNull(),
    robot: text('robot').notNull(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id),
    /** The Blockly workspace JSON. */
    programJson: jsonb('program_json').notNull(),
    configName: text('config_name'),
    /** Legacy `CONFIG_HASH`, or the SHA-256 of `configurationJson`. */
    configHash: text('config_hash'),
    configurationJson: jsonb('configuration_json'),
    numberOfBlocks: integer('number_of_blocks').notNull().default(0),
    tags: text('tags').notNull().default(''),
    iconNumber: integer('icon_number').notNull().default(0),
    galleryHits: integer('gallery_hits').notNull().default(0),
    galleryLikes: integer('gallery_likes').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
  },
  (t) => [index('programs_owner_id_idx').on(t.ownerId, t.robot)],
);

/** Programs shared with users (legacy `USER_PROGRAM` table). */
export const programShares = pgTable(
  'program_shares',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    programId: uuid('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    relation: shareRelation('relation').notNull().default('READ'),
  },
  (t) => [index('program_shares_user_id_idx').on(t.userId)],
);

/** Programs shared with groups (legacy `USERGROUP_PROGRAM` table). */
export const userGroupPrograms = pgTable(
  'user_group_programs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userGroupId: uuid('user_group_id')
      .notNull()
      .references(() => userGroups.id, { onDelete: 'cascade' }),
    programId: uuid('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    relation: shareRelation('relation').notNull().default('READ'),
  },
  (t) => [index('user_group_programs_group_id_idx').on(t.userGroupId)],
);

/** Account activation tokens (legacy `PENDING_EMAIL_CONFIRMATIONS` table). */
export const pendingConfirmations = pgTable('pending_confirmations', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  urlPostfix: text('url_postfix').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Password reset tokens (legacy `LOST_PASSWORD` table). */
export const lostPasswords = pgTable('lost_passwords', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  urlPostfix: text('url_postfix').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Chat buddy tokens and requests per day, for the budget; no content and no users. */
export const chatUsage = pgTable('chat_usage', {
  /** `YYYY-MM-DD` in UTC. */
  day: text('day').primaryKey(),
  inputTokens: integer('input_tokens').default(0).notNull(),
  outputTokens: integer('output_tokens').default(0).notNull(),
  requests: integer('requests').default(0).notNull(),
});

/** Chat buddy ratings per day, model and prompt version; only counts. */
export const chatFeedback = pgTable(
  'chat_feedback',
  {
    day: text('day').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    up: integer('up').default(0).notNull(),
    down: integer('down').default(0).notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.model, table.promptVersion] })],
);
