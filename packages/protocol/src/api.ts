import { z } from 'zod';
import {
  BatteryTypeSchema,
  BinaryExtensionSchema,
  ConfigurationModelSchema,
  RobotPluginManifestSchema,
} from './manifest.js';
import { ROBOT_IDS } from './robots.js';

/** What a validation problem is about, independent of its wording. */
export const ValidationCodeSchema = z.enum([
  // Program
  'UNKNOWN_BLOCK',
  'UNSUPPORTED_ON_ROBOT',
  /** Runs in the simulation only as a stand-in, but works on the robot; informs, never blocks. */
  'ROBOT_ONLY',
  'VARIABLE_OUT_OF_SCOPE',
  'VARIABLE_MISSING',
  'VARIABLE_UNDECLARED',
  'TYPE_MISMATCH',
  'VARIABLE_TYPE_MISMATCH',
  'MISSING_CONFIG_COMPONENT',
  'MISSING_DIFF_DRIVE',
  'SAME_MOTOR_TWICE',
  'PINS_IN_USE',
  'RETURN_OUTSIDE_FUNCTION',
  'FUNCTION_UNDEFINED',
  'FLOW_CONTROL_OUTSIDE_LOOP',
  'MISSING_INPUT',
  // Configuration
  'UNKNOWN_COMPONENT',
  'MISSING_CONNECTION',
  'MISSING_PIN',
  'CONNECTOR_WRONG',
  'REFERENCE_MISSING',
  'OVERLAPPING_PORTS',
  'TOO_MANY_COMPONENTS',
  'CONFLICTING_COMPONENTS',
  'PROPERTY_INVALID',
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
export const USER_ROLES = ['STUDENT', 'TEACHER', 'ADMIN'] as const;
export const UserRoleSchema = z.enum(USER_ROLES);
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

/** Who may read the programs of a group's members, as in the legacy `USERGROUP.ACCESS_RIGHT`. */
export const GROUP_ACCESS_RIGHTS = ['NO_OTHER_READ', 'ADMIN_READ', 'ALL_READ'] as const;
export const GroupAccessRightSchema = z.enum(GROUP_ACCESS_RIGHTS);
export type GroupAccessRight = z.infer<typeof GroupAccessRightSchema>;

/** What a user or group may do with a program shared with them. */
export const SHARE_RELATIONS = ['READ', 'WRITE', 'X_WRITE'] as const;
export const ShareRelationSchema = z.enum(SHARE_RELATIONS);
export type ShareRelation = z.infer<typeof ShareRelationSchema>;

export const UserGroupSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  ownerId: z.string().uuid(),
  accessRight: GroupAccessRightSchema,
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

/** Why a program wasn't compiled. */
export const CompileErrorSchema = z.enum([
  /** The compiler reports errors in the program. */
  'FAILED',
  /** The program doesn't fit into the robot's memory. */
  'TOO_LARGE',
  'TIMEOUT',
  /** Too many programs are being compiled. */
  'BUSY',
  /** The compiler is missing or can't be reached. */
  'UNAVAILABLE',
]);
export type CompileError = z.infer<typeof CompileErrorSchema>;

/** A compile job, also as sent to the compiler worker (`POST /compile`). */
export const CompileRequestSchema = z.object({
  robot: z.enum(ROBOT_IDS),
  programName: z.string().min(1),
  sourceCode: z.string(),
  extensionFiles: z.record(z.string(), z.string()).optional(),
});
export type CompileRequest = z.infer<typeof CompileRequestSchema>;

export const CompileResultSchema = z.object({
  success: z.boolean(),
  /** The program as it is sent to the robot, if it compiled. */
  compiledBase64: z.string().optional(),
  binaryExtension: BinaryExtensionSchema,
  compilerOutput: z.string(),
  /** Set if the program wasn't compiled. */
  error: CompileErrorSchema.optional(),
});
export type CompileResult = z.infer<typeof CompileResultSchema>;

export const ProjectWorkflowResponseSchema = z.object({
  rc: z.enum(['ok', 'error']),
  message: z.string().optional(),
  compileError: CompileErrorSchema.optional(),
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
  // An open string: daemons may send other values, which the server ignores.
  batterytype: z.string().optional(),
  menuversion: z.string().optional(),
  firmwarename: z.string().optional(),
  firmwareversion: z.string().optional(),
  macaddr: z.string().optional(),
  nepoexitvalue: z.number().int().optional(),
  // Daemon-defined names, so open strings; older daemons send `pluginname` for `firmwarename`.
  robot: z.string().optional(),
  pluginname: z.string().optional(),
});
export type PushCmdRequest = z.infer<typeof PushCmdRequestSchema>;

export const PushCmdResponseSchema = z.object({
  cmd: z.enum(['repeat', 'download', 'update', 'abort']),
});
export type PushCmdResponse = z.infer<typeof PushCmdResponseSchema>;

/** Link of the web app to a token-daemon robot (`/api/robot/*`). */
export const RobotLinkStateSchema = z.enum(['waiting', 'connected', 'busy', 'disconnected']);
export type RobotLinkState = z.infer<typeof RobotLinkStateSchema>;

export const RobotStatusSchema = z.object({
  state: RobotLinkStateSchema,
  brickName: z.string().optional(),
  /** Battery voltage in volts. */
  battery: z.string().optional(),
  batteryType: BatteryTypeSchema.optional(),
  firmwareName: z.string().optional(),
  lastExitValue: z.number().int().optional(),
});
export type RobotStatus = z.infer<typeof RobotStatusSchema>;

export const RobotTokenRequestSchema = z.object({ token: z.string().min(1) });
export type RobotTokenRequest = z.infer<typeof RobotTokenRequestSchema>;

export const RobotApproveRequestSchema = z.object({
  token: z.string().min(1),
  // A platform ID from the client, checked against the loadable robots by the server.
  robot: z.string().min(1),
});
export type RobotApproveRequest = z.infer<typeof RobotApproveRequestSchema>;

export const RobotTokenErrorSchema = z.enum(['NO_ROBOT_WAITING', 'WRONG_ROBOT_TYPE']);
export type RobotTokenError = z.infer<typeof RobotTokenErrorSchema>;

export const RobotApproveErrorResponseSchema = z.object({
  rc: z.literal('error'),
  code: RobotTokenErrorSchema,
  firmwareName: z.string().optional(),
});
export type RobotApproveErrorResponse = z.infer<typeof RobotApproveErrorResponseSchema>;

/** Requests of the user, storage, legacy import and download endpoints. */
export const RegisterRequestSchema = z.object({
  account: z.string().min(1),
  password: z.string().min(4),
  email: z.string().email().optional(),
  userName: z.string().default(''),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  account: z.string().min(1),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

/** Filters of a listing of saved programs or configurations. */
export const SavedItemsQuerySchema = z.object({
  ownerId: z.string().uuid().optional(),
  robot: z.enum(ROBOT_IDS).optional(),
});
export type SavedItemsQuery = z.infer<typeof SavedItemsQuerySchema>;

export const SaveConfigurationRequestSchema = z.object({
  ownerId: z.string().uuid(),
  name: z.string().min(1),
  robot: z.enum(ROBOT_IDS),
  configuration: ConfigurationModelSchema,
});
export type SaveConfigurationRequest = z.infer<typeof SaveConfigurationRequestSchema>;

export const SaveProgramRequestSchema = z.object({
  ownerId: z.string().uuid(),
  name: z.string().min(1),
  robot: z.enum(ROBOT_IDS),
  programJson: z.record(z.string(), z.unknown()),
  configuration: ConfigurationModelSchema,
  configName: z.string().nullable().default(null),
  tags: z.string().default(''),
});
export type SaveProgramRequest = z.infer<typeof SaveProgramRequestSchema>;

export const LegacyImportRequestSchema = z.object({
  xml: z.string().min(1),
  /** The robot of XML that names none; any string, since legacy XML names retired robots. */
  robot: z.string().optional(),
});
export type LegacyImportRequest = z.infer<typeof LegacyImportRequestSchema>;

export const DownloadRequestSchema = z.object({ token: z.string().min(1) });
export type DownloadRequest = z.infer<typeof DownloadRequestSchema>;
