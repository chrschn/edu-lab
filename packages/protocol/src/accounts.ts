/** Accounts, groups, and programs and configurations stored in the cloud (`/api/account`, …). */
import { z } from 'zod';
import { ConfigurationModelSchema } from './manifest.js';
import { ProgramNameSchema } from './program_name.js';
import { ROBOT_IDS } from './robots.js';
import { SharedProgramSchema, SharedSimLayoutSchema } from './shared_program.js';

/** How a session was opened: with an own account, or as a member of a group. */
export const SESSION_KINDS = ['account', 'group'] as const;
export const SessionKindSchema = z.enum(SESSION_KINDS);
export type SessionKind = z.infer<typeof SessionKindSchema>;

/** What a stored content is. */
export const CONTENT_KINDS = ['program', 'configuration'] as const;
export const ContentKindSchema = z.enum(CONTENT_KINDS);
export type ContentKind = z.infer<typeof ContentKindSchema>;

/** What made a program version: a run, an explicit save, a restore, or a legacy import. */
export const VERSION_TRIGGERS = ['run_sim', 'run_robot', 'save', 'restore', 'import'] as const;
export const VersionTriggerSchema = z.enum(VERSION_TRIGGERS);
export type VersionTrigger = z.infer<typeof VersionTriggerSchema>;

/** What an emailed link or code is for. */
export const ACCOUNT_TOKEN_PURPOSES = ['verify_email', 'reset_password'] as const;
export const AccountTokenPurposeSchema = z.enum(ACCOUNT_TOKEN_PURPOSES);
export type AccountTokenPurpose = z.infer<typeof AccountTokenPurposeSchema>;

/** Error codes of the account and storage endpoints, for the client to translate. */
export const ACCOUNT_ERROR_CODES = [
  'invalid_request',
  'not_logged_in',
  'forbidden',
  'not_found',
  'invalid_credentials',
  'account_taken',
  'name_taken',
  'email_not_verified',
  'invalid_token',
  'too_many_requests',
  'conflict',
] as const;
export const AccountErrorCodeSchema = z.enum(ACCOUNT_ERROR_CODES);
export type AccountErrorCode = z.infer<typeof AccountErrorCodeSchema>;

/** The reply of a failed account or storage request. */
export const AccountErrorResponseSchema = z.object({
  rc: z.literal('error'),
  code: AccountErrorCodeSchema,
  /** For `too_many_requests`: the seconds to wait. */
  retryAfter: z.number().int().nonnegative().optional(),
});
export type AccountErrorResponse = z.infer<typeof AccountErrorResponseSchema>;

/** A login name: letters, digits, `_`, `.` and `-`. */
export const AccountNameSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[\p{L}\p{N}_.-]+$/u);

export const PasswordSchema = z.string().min(8).max(200);

/** The name of a program, configuration or group, as shown to users. */
export const ItemNameSchema = z.string().trim().min(1).max(80);

export const SignUpRequestSchema = z.object({
  account: AccountNameSchema,
  password: PasswordSchema,
  /** The user said they are 16 or older; without it, `email` is their parents' address. */
  ageConfirmed16: z.boolean(),
  email: z.email().max(254).optional(),
});
export type SignUpRequest = z.infer<typeof SignUpRequestSchema>;

export const LoginRequestSchema = z.object({
  account: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
  /** Keep the session after the browser closes. */
  remember: z.boolean().default(true),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

/** A group as its members and its teacher see it. */
export const GroupRefSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  classCode: z.string(),
});
export type GroupRef = z.infer<typeof GroupRefSchema>;

/** The logged-in user. */
export const SessionUserSchema = z.object({
  id: z.uuid(),
  account: z.string(),
  kind: SessionKindSchema,
  email: z.string().nullable(),
  emailVerified: z.boolean(),
  ageConfirmed16: z.boolean(),
  /** The group of a group member. */
  group: GroupRefSchema.nullable(),
});
export type SessionUser = z.infer<typeof SessionUserSchema>;

/**
 * Whether a user may create groups and offer templates: an own account of 16 or older with a
 * verified address, which is then their own and not their parents'.
 */
export function canOwnGroups(
  user: Pick<SessionUser, 'kind' | 'emailVerified' | 'ageConfirmed16'>,
): boolean {
  return user.kind === 'account' && user.emailVerified && user.ageConfirmed16;
}

export const SessionResponseSchema = z.object({
  rc: z.literal('ok'),
  user: SessionUserSchema.nullable(),
  /** Whether the server runs with AI chat debug logging enabled (test instance). */
  chatDebug: z.boolean().optional(),
  /** Production EDU Lab URL offered to users declining test-instance logging or under 16. */
  productionUrl: z.url().optional(),
});
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

export const OkResponseSchema = z.object({ rc: z.literal('ok') });
export type OkResponse = z.infer<typeof OkResponseSchema>;

export const ChangeEmailRequestSchema = z.object({
  email: z.email().max(254),
  currentPassword: z.string().min(1).max(200),
  /** Confirms, once and for good, that the user is 16 or older and `email` is their own. */
  ageConfirmed16: z.literal(true).optional(),
});
export type ChangeEmailRequest = z.infer<typeof ChangeEmailRequestSchema>;

export const VerifyEmailRequestSchema = z.object({ token: z.string().min(1).max(128) });
export type VerifyEmailRequest = z.infer<typeof VerifyEmailRequestSchema>;

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: PasswordSchema,
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const ForgotPasswordRequestSchema = z.object({
  account: z.string().trim().min(1).max(100),
});
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

/** Sets a new password with the emailed link's token, or with the account and the emailed code. */
export const ResetPasswordRequestSchema = z.union([
  z.object({ token: z.string().min(1).max(128), password: PasswordSchema }),
  z.object({
    account: z.string().trim().min(1).max(100),
    code: z.string().regex(/^\d{6}$/),
    password: PasswordSchema,
  }),
]);
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const DeleteAccountRequestSchema = z.object({ password: z.string().min(1).max(200) });
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequestSchema>;

/** The pictures of picture passwords. */
export const PICTURE_IDS = [
  'fox',
  'elephant',
  'owl',
  'frog',
  'fish',
  'bee',
  'ball',
  'cherry',
  'carrot',
  'rocket',
  'car',
  'boat',
  'bike',
  'sun',
  'house',
  'tree',
] as const;
export const PictureIdSchema = z.enum(PICTURE_IDS);
export type PictureId = z.infer<typeof PictureIdSchema>;

/** How many pictures a picture password has. */
export const PICTURE_PASSWORD_LENGTH = 4;

export const PicturePasswordSchema = z.array(PictureIdSchema).length(PICTURE_PASSWORD_LENGTH);

/** Consonants that can't be mistaken for digits, so no words and no 0/O, 1/I mix-ups. */
const CLASS_CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';

/** A class code without its dash: 3 consonants and 3 digits, e.g. `FXK427`. */
export const ClassCodeSchema = z.string().regex(new RegExp(`^[${CLASS_CODE_LETTERS}]{3}[0-9]{3}$`));

/** The letters a class code may use. */
export const CLASS_CODE_ALPHABET = CLASS_CODE_LETTERS;

/** Returns a typed class code without spaces, dashes or lower case, e.g. `fxk 427` → `FXK427`. */
export function normalizeClassCode(typed: string): string {
  return typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Returns a class code for display, e.g. `FXK427` → `FXK-427`. */
export function formatClassCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)}-${code.slice(3)}` : code;
}

/** A member's nickname: no real names needed. */
export const NicknameSchema = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .regex(/^[\p{L}\p{N} _.-]+$/u);

export const CreateGroupRequestSchema = z.object({
  name: ItemNameSchema,
  robot: z.enum(ROBOT_IDS).optional(),
  members: z.array(NicknameSchema).min(1).max(60),
});
export type CreateGroupRequest = z.infer<typeof CreateGroupRequestSchema>;

export const AddMembersRequestSchema = z.object({
  members: z.array(NicknameSchema).min(1).max(60),
});
export type AddMembersRequest = z.infer<typeof AddMembersRequestSchema>;

/** A member's login card; the pictures exist only in the reply that creates them. */
export const MemberCardSchema = z.object({
  memberId: z.uuid(),
  nickname: z.string(),
  pictures: PicturePasswordSchema,
});
export type MemberCard = z.infer<typeof MemberCardSchema>;

export const GroupMemberSchema = z.object({
  id: z.uuid(),
  nickname: z.string(),
  lastLoginAt: z.string().nullable(),
  programCount: z.number().int().nonnegative(),
});
export type GroupMember = z.infer<typeof GroupMemberSchema>;

export const GroupSummarySchema = GroupRefSchema.extend({
  robot: z.string().nullable(),
  memberCount: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type GroupSummary = z.infer<typeof GroupSummarySchema>;

/** A program or configuration a teacher shares with a group, and when it was shared. */
export const GroupSharedItemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  robot: z.string(),
  sharedAt: z.string(),
});
export type GroupSharedItem = z.infer<typeof GroupSharedItemSchema>;

export const GroupDetailSchema = GroupSummarySchema.extend({
  members: z.array(GroupMemberSchema),
  programs: z.array(GroupSharedItemSchema),
  configurations: z.array(GroupSharedItemSchema),
});
export type GroupDetail = z.infer<typeof GroupDetailSchema>;

export const GroupListResponseSchema = z.object({
  rc: z.literal('ok'),
  groups: z.array(GroupSummarySchema),
});
export type GroupListResponse = z.infer<typeof GroupListResponseSchema>;

export const GroupDetailResponseSchema = z.object({
  rc: z.literal('ok'),
  group: GroupDetailSchema,
});
export type GroupDetailResponse = z.infer<typeof GroupDetailResponseSchema>;

export const MemberCardsResponseSchema = z.object({
  rc: z.literal('ok'),
  group: GroupSummarySchema,
  cards: z.array(MemberCardSchema),
});
export type MemberCardsResponse = z.infer<typeof MemberCardsResponseSchema>;

/** A group's cards to print again; `missing` names members whose pictures can't be read. */
export const GroupCardsResponseSchema = MemberCardsResponseSchema.extend({
  missing: z.array(z.string()),
});
export type GroupCardsResponse = z.infer<typeof GroupCardsResponseSchema>;

/** What the login dialog shows for a class code: the group and its members' nicknames. */
export const ClassLookupResponseSchema = z.object({
  rc: z.literal('ok'),
  group: z.object({ name: z.string(), classCode: z.string() }),
  members: z.array(z.string()),
});
export type ClassLookupResponse = z.infer<typeof ClassLookupResponseSchema>;

export const GroupLoginRequestSchema = z.object({
  classCode: z.string().min(1).max(20),
  nickname: z.string().min(1).max(60),
  pictures: PicturePasswordSchema,
});
export type GroupLoginRequest = z.infer<typeof GroupLoginRequestSchema>;

/** The simulation scene of a stored program: background and obstacles, not where the robot is. */
export const StoredSimLayoutSchema = SharedSimLayoutSchema.omit({ robotPose: true });
export type StoredSimLayout = z.infer<typeof StoredSimLayoutSchema>;

/**
 * The open program as the lab keeps it: a shared program with block IDs and positions. Parsing
 * drops a robot pose, which only share links carry.
 */
export const ProgramDraftSchema = SharedProgramSchema.extend({
  sim: StoredSimLayoutSchema.optional(),
});
export type ProgramDraft = z.infer<typeof ProgramDraftSchema>;

export const ProgramSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  robot: z.string(),
  revision: z.number().int().nonnegative(),
  updatedAt: z.string(),
  versionCount: z.number().int().nonnegative(),
  /** The owner's nickname or account, for programs that aren't the user's own. */
  owner: z.string().optional(),
});
export type ProgramSummary = z.infer<typeof ProgramSummarySchema>;

/** A program a teacher offers to a group. */
export const TemplateSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  robot: z.string(),
  group: GroupRefSchema,
});
export type TemplateSummary = z.infer<typeof TemplateSummarySchema>;

export const ProgramListQuerySchema = z.object({ robot: z.enum(ROBOT_IDS).optional() });
export type ProgramListQuery = z.infer<typeof ProgramListQuerySchema>;

export const ProgramListResponseSchema = z.object({
  rc: z.literal('ok'),
  programs: z.array(ProgramSummarySchema),
  templates: z.array(TemplateSummarySchema),
});
export type ProgramListResponse = z.infer<typeof ProgramListResponseSchema>;

export const CreateProgramRequestSchema = z.object({
  name: ProgramNameSchema,
  draft: ProgramDraftSchema,
});
export type CreateProgramRequest = z.infer<typeof CreateProgramRequestSchema>;

export const ProgramResponseSchema = z.object({
  rc: z.literal('ok'),
  program: ProgramSummarySchema,
  draft: ProgramDraftSchema,
});
export type ProgramResponse = z.infer<typeof ProgramResponseSchema>;

/** Saves the draft; `revision` is the one the client changed. */
export const SaveDraftRequestSchema = z.object({
  revision: z.number().int().nonnegative(),
  draft: ProgramDraftSchema,
});
export type SaveDraftRequest = z.infer<typeof SaveDraftRequestSchema>;

export const SaveDraftResponseSchema = z.object({
  rc: z.literal('ok'),
  revision: z.number().int().nonnegative(),
});
export type SaveDraftResponse = z.infer<typeof SaveDraftResponseSchema>;

export const RenameGroupRequestSchema = z.object({ name: ItemNameSchema });
export type RenameGroupRequest = z.infer<typeof RenameGroupRequestSchema>;

export const RenameProgramRequestSchema = z.object({ name: ProgramNameSchema });
export type RenameProgramRequest = z.infer<typeof RenameProgramRequestSchema>;

/** Copies a program, under `name` or the original's, numbered if taken. */
export const CopyProgramRequestSchema = z.object({ name: ProgramNameSchema.optional() });
export type CopyProgramRequest = z.infer<typeof CopyProgramRequestSchema>;

export const AddVersionRequestSchema = z.object({
  trigger: z.enum(['run_sim', 'run_robot', 'save', 'restore']),
  label: z.string().trim().min(1).max(80).optional(),
  program: ProgramDraftSchema,
});
export type AddVersionRequest = z.infer<typeof AddVersionRequestSchema>;

export const ProgramVersionSchema = z.object({
  id: z.uuid(),
  trigger: VersionTriggerSchema,
  label: z.string().nullable(),
  blockCount: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type ProgramVersion = z.infer<typeof ProgramVersionSchema>;

export const AddVersionResponseSchema = z.object({
  rc: z.literal('ok'),
  /** Null if the program equals its latest version. */
  version: ProgramVersionSchema.nullable(),
});
export type AddVersionResponse = z.infer<typeof AddVersionResponseSchema>;

export const VersionListResponseSchema = z.object({
  rc: z.literal('ok'),
  versions: z.array(ProgramVersionSchema),
});
export type VersionListResponse = z.infer<typeof VersionListResponseSchema>;

/** A version as a program to open: new block IDs, no positions besides the start stack's. */
export const VersionContentResponseSchema = z.object({
  rc: z.literal('ok'),
  version: ProgramVersionSchema,
  program: ProgramDraftSchema,
});
export type VersionContentResponse = z.infer<typeof VersionContentResponseSchema>;

export const ConfigurationSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  robot: z.string(),
  updatedAt: z.string(),
  configuration: ConfigurationModelSchema,
  /** The group whose teacher offers it, for templates. */
  group: GroupRefSchema.optional(),
});
export type ConfigurationSummary = z.infer<typeof ConfigurationSummarySchema>;

export const ConfigurationListResponseSchema = z.object({
  rc: z.literal('ok'),
  configurations: z.array(ConfigurationSummarySchema),
});
export type ConfigurationListResponse = z.infer<typeof ConfigurationListResponseSchema>;

/** Saves a configuration under a name, replacing one of the same name and robot. */
export const SaveConfigurationRequestSchema = z.object({
  name: ItemNameSchema,
  robot: z.enum(ROBOT_IDS),
  configuration: ConfigurationModelSchema,
});
export type SaveConfigurationRequest = z.infer<typeof SaveConfigurationRequestSchema>;

export const RenameConfigurationRequestSchema = z.object({ name: ItemNameSchema });
export type RenameConfigurationRequest = z.infer<typeof RenameConfigurationRequestSchema>;

export const ConfigurationResponseSchema = z.object({
  rc: z.literal('ok'),
  configuration: ConfigurationSummarySchema,
});
export type ConfigurationResponse = z.infer<typeof ConfigurationResponseSchema>;

/** The groups an item is offered to. */
export const TemplateGroupsResponseSchema = z.object({
  rc: z.literal('ok'),
  groupIds: z.array(z.uuid()),
});
export type TemplateGroupsResponse = z.infer<typeof TemplateGroupsResponseSchema>;
