import { z } from 'zod';
import { ConfigurationModelSchema, RobotPluginManifestSchema } from './manifest.js';

/** What a validation problem is about, independent of its wording. */
export const ValidationCodeSchema = z.enum([
  // Program
  'UNKNOWN_BLOCK',
  'UNSUPPORTED_ON_ROBOT',
  'UNSUPPORTED_IN_SIMULATION',
  'VARIABLE_OUT_OF_SCOPE',
  'VARIABLE_MISSING',
  'VARIABLE_UNDECLARED',
  'TYPE_MISMATCH',
  'VARIABLE_TYPE_MISMATCH',
  'MISSING_CONFIG_COMPONENT',
  'MISSING_DIFF_DRIVE',
  'RETURN_OUTSIDE_FUNCTION',
  // Configuration
  'UNKNOWN_COMPONENT',
  'MISSING_CONNECTION',
  'MISSING_PIN',
  'CONNECTOR_WRONG',
  'REFERENCE_MISSING',
  'OVERLAPPING_PORTS',
  'TOO_MANY_COMPONENTS',
  'CONFLICTING_COMPONENTS',
]);
export type ValidationCode = z.infer<typeof ValidationCodeSchema>;

/** A validation problem; with a `blockId`, the workspace shows it on that block. */
export const ValidationDiagnosticSchema = z.object({
  severity: z.enum(['error', 'warning', 'info']),
  code: ValidationCodeSchema,
  messageI18nKey: z.string(),
  messageParams: z.record(z.string(), z.string()).default({}),
  blockId: z.string().optional(),
  /** Names of the configured components the diagnostic is about. */
  componentNames: z.array(z.string()).optional(),
});
export type ValidationDiagnostic = z.infer<typeof ValidationDiagnosticSchema>;

/** User roles and accounts. */
export const UserRoleSchema = z.enum(['STUDENT', 'TEACHER', 'ADMIN']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserProfileSchema = z.object({
  id: z.string().uuid(),
  account: z.string().min(1),
  email: z.string().email().nullable(),
  userName: z.string(),
  role: UserRoleSchema,
  userGroupId: z.string().uuid().nullable(),
  userGroupName: z.string().nullable(),
  isAccountActivated: z.boolean(),
  youngerThen14: z.boolean(),
  createdAt: z.string(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const UserGroupSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  ownerId: z.string().uuid(),
  accessRight: z.enum(['READ', 'WRITE', 'X_WRITE']),
  memberCount: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type UserGroupSummary = z.infer<typeof UserGroupSummarySchema>;

/** A saved program. */
export const SavedProgramSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  robot: z.string().min(1),
  ownerId: z.string().uuid(),
  ownerAccount: z.string(),
  authorId: z.string().uuid(),
  programJson: z.record(z.string(), z.unknown()),
  configName: z.string().nullable(),
  configHash: z.string().nullable(),
  configuration: ConfigurationModelSchema.optional(),
  numberOfBlocks: z.number().int().nonnegative(),
  tags: z.string().default(''),
  iconNumber: z.number().int().default(0),
  galleryHits: z.number().int().nonnegative().default(0),
  galleryLikes: z.number().int().nonnegative().default(0),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastCheckedAt: z.string().nullable(),
});
export type SavedProgram = z.infer<typeof SavedProgramSchema>;

/** A named configuration saved per user and robot. */
export const SavedConfigurationSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  robot: z.string().min(1),
  ownerId: z.string().uuid(),
  configHash: z.string(),
  configuration: ConfigurationModelSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SavedConfiguration = z.infer<typeof SavedConfigurationSchema>;

/** Workflow requests and responses (`/api/projectWorkflow/*`). */
export const WorkflowKindSchema = z.enum([
  'showsource',
  'getsimulationcode',
  'compile',
  'compilenative',
  'run',
  'runnative',
]);
export type WorkflowKind = z.infer<typeof WorkflowKindSchema>;

export const ProjectWorkflowRequestSchema = z.object({
  workflow: WorkflowKindSchema,
  robot: z.string().min(1),
  programName: z.string().min(1).default('NEPOprog'),
  language: z.string().default('en'),
  programJson: z.record(z.string(), z.unknown()).optional(),
  configuration: ConfigurationModelSchema,
  sourceCode: z.string().optional(),
  token: z.string().optional(),
  extensionFiles: z.record(z.string(), z.string()).optional(),
});
export type ProjectWorkflowRequest = z.infer<typeof ProjectWorkflowRequestSchema>;

export const ProjectWorkflowResponseSchema = z.object({
  rc: z.enum(['ok', 'error']),
  message: z.string().optional(),
  sourceCode: z.string().optional(),
  simProgram: z.record(z.string(), z.unknown()).optional(),
  compiledCodeBase64: z.string().optional(),
  binaryExtension: z.string().optional(),
  compilerOut: z.string().optional(),
  diagnostics: z.array(ValidationDiagnosticSchema).default([]),
});
export type ProjectWorkflowResponse = z.infer<typeof ProjectWorkflowResponseSchema>;

/** Handshake response (`/api/init`). */
export const InitResponseSchema = z.object({
  version: z.string(),
  serverTime: z.string(),
  defaultRobot: z.string(),
  robots: z.array(RobotPluginManifestSchema),
});
export type InitResponse = z.infer<typeof InitResponseSchema>;

/** Polling protocol of robot daemons and the connector app (`/rest/pushcmd`, `/rest/download`). */
export const PushCmdRequestSchema = z.object({
  cmd: z.enum(['register', 'push']),
  token: z.string().min(1),
  brickname: z.string().optional(),
  battery: z.string().optional(),
  menuversion: z.string().optional(),
  firmwarename: z.string().optional(),
  firmwareversion: z.string().optional(),
  macaddr: z.string().optional(),
  nepoexitvalue: z.number().int().optional(),
});
export type PushCmdRequest = z.infer<typeof PushCmdRequestSchema>;

export const PushCmdResponseSchema = z.object({
  cmd: z.enum(['repeat', 'download', 'update', 'abort']),
});
export type PushCmdResponse = z.infer<typeof PushCmdResponseSchema>;
