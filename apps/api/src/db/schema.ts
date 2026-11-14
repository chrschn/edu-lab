/** Database schema; after changing it, run `pnpm run db:generate` and commit `apps/api/drizzle/`. */
import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** User accounts (legacy `USER` table). */
export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  /** Legacy `USER.ID` of a migrated account. */
  legacyId: integer('legacy_id'),
  account: text('account').notNull(),
  passwordHash: text('password_hash').notNull(),
  /** Salt of a legacy `<salt>:<sha1>` password, until the account is upgraded on login. */
  legacySaltHex: text('legacy_salt_hex'),
  /** `'scrypt'`, or `'scrypt-over-sha1'` for migrated accounts not yet upgraded. */
  hashAlgorithm: text('hash_algorithm').notNull().default('scrypt'),
  email: text('email'),
  userName: text('user_name').notNull().default(''),
  role: text('role').notNull().default('STUDENT'),
  userGroupId: uuid('user_group_id'),
  isActivated: boolean('is_activated').notNull().default(false),
  youngerThan14: boolean('younger_than_14').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
});

/** Student groups of a user (legacy `USERGROUP` table). */
export const userGroups = pgTable('user_groups', {
  id: uuid('id').defaultRandom().primaryKey(),
  /** Legacy `USERGROUP.ID` of a migrated group. */
  legacyId: integer('legacy_id'),
  name: text('name').notNull(),
  ownerId: uuid('owner_id').notNull(),
  accessRight: text('access_right').notNull().default('READ'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Saved robot configurations (legacy `CONFIGURATION` and `CONFIGURATION_DATA` tables). */
export const configurations = pgTable('configurations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  robot: text('robot').notNull(),
  ownerId: uuid('owner_id').notNull(),
  /** Legacy `CONFIGURATION_HASH`, or the SHA-256 of `configurationJson`. */
  configHash: text('config_hash').notNull(),
  /** The `ConfigurationModel` as JSON. */
  configurationJson: jsonb('configuration_json').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Programs and gallery entries (legacy `PROGRAM` table, likes from `USER_PROGRAM_LIKE`). */
export const programs = pgTable('programs', {
  id: uuid('id').defaultRandom().primaryKey(),
  /** Legacy `PROGRAM.ID` of a migrated program. */
  legacyId: integer('legacy_id'),
  name: text('name').notNull(),
  robot: text('robot').notNull(),
  ownerId: uuid('owner_id').notNull(),
  authorId: uuid('author_id').notNull(),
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
});

/** Programs shared with users (legacy `USER_PROGRAM` table). */
export const programShares = pgTable('program_shares', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull(),
  programId: uuid('program_id').notNull(),
  relation: text('relation').notNull().default('READ'),
});

/** Programs shared with groups (legacy `USERGROUP_PROGRAM` table). */
export const userGroupPrograms = pgTable('user_group_programs', {
  id: uuid('id').defaultRandom().primaryKey(),
  userGroupId: uuid('user_group_id').notNull(),
  programId: uuid('program_id').notNull(),
  relation: text('relation').notNull().default('READ'),
});

/** Account activation tokens (legacy `PENDING_EMAIL_CONFIRMATIONS` table). */
export const pendingConfirmations = pgTable('pending_confirmations', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull(),
  urlPostfix: text('url_postfix').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Password reset tokens (legacy `LOST_PASSWORD` table). */
export const lostPasswords = pgTable('lost_passwords', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull(),
  urlPostfix: text('url_postfix').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
