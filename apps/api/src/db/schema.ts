/** Database schema; after changing it, run `pnpm run db:generate` and commit `apps/api/drizzle/`. */
import {
  ACCOUNT_TOKEN_PURPOSES,
  CONTENT_KINDS,
  GROUP_ACCESS_RIGHTS,
  SESSION_KINDS,
  SHARE_RELATIONS,
  USER_ROLES,
  VERSION_TRIGGERS,
} from '@edulab/protocol';
import type { StoredSimLayout } from '@edulab/protocol';
import { isNotNull, isNull, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Binary data, e.g. gzipped JSON. */
const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => 'bytea',
  // PGlite returns a Uint8Array, node-postgres a Buffer.
  fromDriver: (value) => (Buffer.isBuffer(value) ? value : Buffer.from(value)),
});

const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull();

export const userRole = pgEnum('user_role', USER_ROLES);

/** `'scrypt'`, or `'scrypt-over-sha1'` for migrated accounts not upgraded on login yet. */
export const passwordHashAlgorithm = pgEnum('password_hash_algorithm', [
  'scrypt',
  'scrypt-over-sha1',
]);

export const groupAccessRight = pgEnum('group_access_right', GROUP_ACCESS_RIGHTS);
export const shareRelation = pgEnum('share_relation', SHARE_RELATIONS);
export const sessionKind = pgEnum('session_kind', SESSION_KINDS);
export const contentKind = pgEnum('content_kind', CONTENT_KINDS);
export const versionTrigger = pgEnum('version_trigger', VERSION_TRIGGERS);
export const accountTokenPurpose = pgEnum('account_token_purpose', ACCOUNT_TOKEN_PURPOSES);

/** Accounts: own ones (no group), and members of a teacher's group. */
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /** Legacy `USER.ID` of a migrated account. */
    legacyId: integer('legacy_id'),
    /** The login name; unique among own accounts, and within a group among its members. */
    account: text('account').notNull(),
    /** For group members: the scrypt hash of their picture password. */
    passwordHash: text('password_hash').notNull(),
    /** For group members: their picture password, encrypted with the server's picture key. */
    pictureSecret: text('picture_secret'),
    /** Salt of a legacy `<salt>:<sha1>` password, until the account is upgraded on login. */
    legacySaltHex: text('legacy_salt_hex'),
    hashAlgorithm: passwordHashAlgorithm('hash_algorithm').notNull().default('scrypt'),
    email: text('email'),
    /** When `email` was confirmed; groups and password resets need it. */
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    userName: text('user_name').notNull().default(''),
    role: userRole('role').notNull().default('STUDENT'),
    /** The group this account is a member of; members exist only in their group. */
    userGroupId: uuid('user_group_id').references((): AnyPgColumn => userGroups.id, {
      onDelete: 'cascade',
    }),
    /** The user said they are 16 or older, which allows an email address. */
    ageConfirmed16: boolean('age_confirmed_16').notNull().default(false),
    /** Legacy `YOUNGER_THEN_14` of a migrated account. */
    youngerThan14: boolean('younger_than_14').notNull().default(false),
    createdAt: createdAt(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    /** The last day the account was used, for pruning unused accounts. */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('users_account_unique')
      .on(sql`lower(${t.account})`)
      .where(isNull(t.userGroupId)),
    uniqueIndex('users_group_account_unique')
      .on(t.userGroupId, sql`lower(${t.account})`)
      .where(isNotNull(t.userGroupId)),
  ],
);

/** A teacher's student group, found by its class code. */
export const userGroups = pgTable(
  'user_groups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    ownerId: uuid('owner_id')
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: 'cascade' }),
    /** Globally unique, e.g. `FXK427`; shown as `FXK-427`. */
    classCode: text('class_code').notNull().unique(),
    /** The robot the group works with, if the teacher chose one. */
    robot: text('robot'),
    accessRight: groupAccessRight('access_right').notNull().default('ADMIN_READ'),
    createdAt: createdAt(),
  },
  (t) => [index('user_groups_owner_id_idx').on(t.ownerId)],
);

/** Class codes ever used, so a deleted group's code is never handed out again. */
export const usedClassCodes = pgTable('used_class_codes', {
  classCode: text('class_code').primaryKey(),
});

/** Login sessions; the cookie holds the token, the table only its SHA-256. */
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: sessionKind('kind').notNull(),
    /** Whether the cookie outlives the browser ("Remember me"). */
    persistent: boolean('persistent').notNull(),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId)],
);

/** Email verification links and password reset links and codes, stored as SHA-256 hashes. */
export const accountTokens = pgTable(
  'account_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: accountTokenPurpose('purpose').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    /** The reset code's hash, typed in the open tab instead of following the link. */
    codeHash: text('code_hash'),
    /** The address being verified. */
    email: text('email'),
    /** Wrong codes so far; the code stops working after a few. */
    attempts: integer('attempts').notNull().default(0),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('account_tokens_user_id_idx').on(t.userId)],
);

/**
 * Programs and configurations in canonical form, shared by all users and never changed: equal
 * documents are stored once, under the SHA-256 of their canonical JSON.
 */
export const contents = pgTable('contents', {
  hash: text('hash').primaryKey(),
  kind: contentKind('kind').notNull(),
  robot: text('robot').notNull(),
  /** The canonical JSON, gzipped. */
  content: bytea('content').notNull(),
  byteSize: integer('byte_size').notNull(),
  blockCount: integer('block_count').notNull().default(0),
  /** Unreferenced contents are deleted only some time after this, see `content_sweep.ts`. */
  createdAt: createdAt(),
});

/** Users' programs: a name, the current draft, and its versions. */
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
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    /** Counts saves of the draft; a save names the revision it changes. */
    revision: integer('revision').notNull().default(0),
    /** The open program as the lab left it (block IDs, positions, sim start), gzipped JSON. */
    draft: bytea('draft').notNull(),
    tags: text('tags').notNull().default(''),
    iconNumber: integer('icon_number').notNull().default(0),
    galleryHits: integer('gallery_hits').notNull().default(0),
    galleryLikes: integer('gallery_likes').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('programs_owner_robot_name_unique').on(t.ownerId, t.robot, t.name)],
);

/** Versions of a program, added when it runs changed; all are kept. */
export const programVersions = pgTable(
  'program_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /** Orders versions, even those created in the same millisecond. */
    seq: integer('seq').generatedAlwaysAsIdentity(),
    programId: uuid('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    contentHash: text('content_hash')
      .notNull()
      .references(() => contents.hash, { onDelete: 'restrict' }),
    trigger: versionTrigger('trigger').notNull(),
    label: text('label'),
    /** The simulation scene, which is not part of the content; older rows may hold a robot pose. */
    simLayout: jsonb('sim_layout').$type<StoredSimLayout>(),
    createdAt: createdAt(),
  },
  (t) => [
    index('program_versions_program_id_idx').on(t.programId, t.seq),
    index('program_versions_content_hash_idx').on(t.contentHash),
  ],
);

/** Users' named robot configurations. */
export const configurations = pgTable(
  'configurations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    robot: text('robot').notNull(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contentHash: text('content_hash')
      .notNull()
      .references(() => contents.hash, { onDelete: 'restrict' }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('configurations_owner_robot_name_unique').on(t.ownerId, t.robot, t.name),
    index('configurations_content_hash_idx').on(t.contentHash),
  ],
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

/** Programs a teacher offers their group as templates. */
export const userGroupPrograms = pgTable(
  'user_group_programs',
  {
    userGroupId: uuid('user_group_id')
      .notNull()
      .references(() => userGroups.id, { onDelete: 'cascade' }),
    programId: uuid('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userGroupId, t.programId] })],
);

/** Configurations a teacher offers their group as templates. */
export const userGroupConfigurations = pgTable(
  'user_group_configurations',
  {
    userGroupId: uuid('user_group_id')
      .notNull()
      .references(() => userGroups.id, { onDelete: 'cascade' }),
    configurationId: uuid('configuration_id')
      .notNull()
      .references(() => configurations.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userGroupId, t.configurationId] })],
);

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
