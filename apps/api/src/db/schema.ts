/** Database schema; after changing it, run `pnpm run db:generate` and commit `apps/api/drizzle/`. */
import {
  ACCOUNT_TOKEN_PURPOSES,
  BROWSER_FAMILIES,
  CHAT_BLOCKS_STATES,
  CHAT_FEEDBACK_REF_KINDS,
  COMPILE_TELEMETRY_OUTCOMES,
  COMPILE_TELEMETRY_WORKFLOWS,
  CONTENT_KINDS,
  DSL_ERROR_KINDS,
  DSL_ERROR_PHASES,
  GROUP_ACCESS_RIGHTS,
  OS_FAMILIES,
  ROBOT_LINK_TELEMETRY_EVENTS,
  SESSION_KINDS,
  SHARE_RELATIONS,
  TELEMETRY_ENTRY_KINDS,
  TELEMETRY_EVENTS,
  TELEMETRY_SESSION_KINDS,
  USER_ROLES,
  VERSION_TRIGGERS,
} from '@edulab/protocol';
import type { LocaleCode, StoredSimLayout } from '@edulab/protocol';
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
export const telemetrySessionKind = pgEnum('telemetry_session_kind', TELEMETRY_SESSION_KINDS);
export const telemetryEntryKind = pgEnum('telemetry_entry_kind', TELEMETRY_ENTRY_KINDS);
export const browserFamily = pgEnum('browser_family', BROWSER_FAMILIES);
export const osFamily = pgEnum('os_family', OS_FAMILIES);
export const telemetryTier = pgEnum('telemetry_tier', ['beginner', 'expert'] as const);
export const compileTelemetryWorkflow = pgEnum(
  'compile_telemetry_workflow',
  COMPILE_TELEMETRY_WORKFLOWS,
);
export const compileTelemetryOutcome = pgEnum(
  'compile_telemetry_outcome',
  COMPILE_TELEMETRY_OUTCOMES,
);
export const robotLinkTelemetryEvent = pgEnum(
  'robot_link_telemetry_event',
  ROBOT_LINK_TELEMETRY_EVENTS,
);
export const telemetryEvent = pgEnum('telemetry_event', TELEMETRY_EVENTS);
export const chatBlocksState = pgEnum('chat_blocks_state', CHAT_BLOCKS_STATES);
export const chatFeedbackRefKind = pgEnum('chat_feedback_ref_kind', CHAT_FEEDBACK_REF_KINDS);
export const dslErrorPhase = pgEnum('dsl_error_phase', DSL_ERROR_PHASES);
export const dslErrorKind = pgEnum('dsl_error_kind', DSL_ERROR_KINDS);
export const inactivityWarning = pgEnum('inactivity_warning', ['30d', '7d']);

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
    /** Last inactivity warning email sent before 36-month deletion; reset on activity. */
    inactivityWarning: inactivityWarning('inactivity_warning'),
    /** Last UI language seen on login or activity, used for inactivity warning emails. */
    locale: text('locale').$type<LocaleCode>(),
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

/** Daily SPA entry counts from `/api/account/me`. */
export const telemetryEntries = pgTable(
  'telemetry_entries',
  {
    day: text('day').notNull(),
    entryKind: telemetryEntryKind('entry_kind').notNull(),
    locale: text('locale').notNull(),
    sessionKind: telemetrySessionKind('session_kind').notNull(),
    isBot: boolean('is_bot').notNull(),
    loads: integer('loads').default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.entryKind, t.locale, t.sessionKind, t.isBot] })],
);

/** Daily client environment counts derived from IP (discarded) and User-Agent (discarded). */
export const telemetryClientEnv = pgTable(
  'telemetry_client_env',
  {
    day: text('day').notNull(),
    country: text('country').notNull(),
    browser: browserFamily('browser').notNull(),
    os: osFamily('os').notNull(),
    isBot: boolean('is_bot').notNull(),
    loads: integer('loads').default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.country, t.browser, t.os, t.isBot] })],
);

/** Daily lab platform loads from `/api/init`. */
export const telemetryLabLoads = pgTable(
  'telemetry_lab_loads',
  {
    day: text('day').notNull(),
    robot: text('robot').notNull(),
    preset: text('preset').notNull(),
    tier: telemetryTier('tier').notNull(),
    locale: text('locale').notNull(),
    sessionKind: telemetrySessionKind('session_kind').notNull(),
    isBot: boolean('is_bot').notNull(),
    loads: integer('loads').default(0).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.robot, t.preset, t.tier, t.locale, t.sessionKind, t.isBot] }),
  ],
);

/** Daily server compile attempts, outcomes, and durations per platform and workflow. */
export const telemetryCompiles = pgTable(
  'telemetry_compiles',
  {
    day: text('day').notNull(),
    robot: text('robot').notNull(),
    workflow: compileTelemetryWorkflow('workflow').notNull(),
    outcome: compileTelemetryOutcome('outcome').notNull(),
    sessionKind: telemetrySessionKind('session_kind').notNull(),
    attempts: integer('attempts').default(0).notNull(),
    totalDurationMs: integer('total_duration_ms').default(0).notNull(),
    maxDurationMs: integer('max_duration_ms').default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.robot, t.workflow, t.outcome, t.sessionKind] })],
);

/** Daily configured hardware component counts across server compiles. */
export const telemetryCompileComponents = pgTable(
  'telemetry_compile_components',
  {
    day: text('day').notNull(),
    robot: text('robot').notNull(),
    componentType: text('component_type').notNull(),
    compiles: integer('compiles').default(0).notNull(),
    instances: integer('instances').default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.robot, t.componentType] })],
);

/** Daily token-daemon pairing, download, and exit-status counts. */
export const telemetryRobotLinks = pgTable(
  'telemetry_robot_links',
  {
    day: text('day').notNull(),
    robot: text('robot').notNull(),
    event: robotLinkTelemetryEvent('event').notNull(),
    occurrences: integer('occurrences').default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.robot, t.event] })],
);

/** Daily account, classroom, cloud program, configuration, and XML migration event counts. */
export const telemetryEvents = pgTable(
  'telemetry_events',
  {
    day: text('day').notNull(),
    event: telemetryEvent('event').notNull(),
    robot: text('robot').notNull(),
    occurrences: integer('occurrences').default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.event, t.robot] })],
);

/** Chat buddy tokens, requests, and structural answer counters per day, model, prompt, and robot. */
export const chatUsage = pgTable(
  'chat_usage',
  {
    /** `YYYY-MM-DD` in UTC. */
    day: text('day').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    robot: text('robot').notNull(),
    requests: integer('requests').default(0).notNull(),
    inputTokens: integer('input_tokens').default(0).notNull(),
    cachedInputTokens: integer('cached_input_tokens').default(0).notNull(),
    outputTokens: integer('output_tokens').default(0).notNull(),
    answersWithBlocks: integer('answers_with_blocks').default(0).notNull(),
    answersWithBlockRef: integer('answers_with_block_ref').default(0).notNull(),
    reasked: integer('reasked').default(0).notNull(),
    droppedSnippets: integer('dropped_snippets').default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.model, t.promptVersion, t.robot] })],
);

/** Daily DSL parser error counts per platform, model, prompt version, phase, and error kind. */
export const chatDslErrors = pgTable(
  'chat_dsl_errors',
  {
    day: text('day').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    robot: text('robot').notNull(),
    phase: dslErrorPhase('phase').notNull(),
    errorKind: dslErrorKind('error_kind').notNull(),
    answers: integer('answers').default(0).notNull(),
    occurrences: integer('occurrences').default(0).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.model, t.promptVersion, t.robot, t.phase, t.errorKind] }),
  ],
);

/** Chat buddy ratings per day, model, prompt version, robot, block state, and block-ref flag. */
export const chatFeedback = pgTable(
  'chat_feedback',
  {
    day: text('day').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    robot: text('robot').notNull(),
    blocks: chatBlocksState('blocks').notNull(),
    hasBlockRef: boolean('has_block_ref').notNull(),
    up: integer('up').default(0).notNull(),
    down: integer('down').default(0).notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.day, t.model, t.promptVersion, t.robot, t.blocks, t.hasBlockRef],
    }),
  ],
);

/** Daily marginal rating counts per UI element or toolbox category referenced in rated answers. */
export const chatFeedbackRefs = pgTable(
  'chat_feedback_refs',
  {
    day: text('day').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    robot: text('robot').notNull(),
    kind: chatFeedbackRefKind('kind').notNull(),
    target: text('target').notNull(),
    up: integer('up').default(0).notNull(),
    down: integer('down').default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.model, t.promptVersion, t.robot, t.kind, t.target] })],
);
