import { z } from 'zod';
import {
  BatteryTypeSchema,
  BinaryExtensionSchema,
  ConfigurationModelSchema,
  RobotPluginManifestSchema,
} from './manifest.js';
import { NeuralNetworkSchema } from './neural_network.js';
import { ProgramNameSchema, UNTITLED_PROGRAM_NAME } from './program_name.js';
import { ROBOT_IDS } from './robots.js';
import { WorkspaceJsonSchema } from './shared_program.js';

/** What a validation problem is about, independent of its wording. */
export const ValidationCodeSchema = z.enum([
  // Program
  'DUPLICATE_START_BLOCK',
  'UNKNOWN_BLOCK',
  'UNSUPPORTED_ON_ROBOT',
  /** Needs decimals, which a robot that calculates with whole numbers only lacks. */
  'DECIMALS_ON_ROBOT',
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
  'NN_UNKNOWN_NEURON',
  'NN_NOT_CONNECTED',
  'NN_INVALID_NAMES',
  'NN_UNSUPPORTED_ACTIVATION',
  'NN_NOT_INTEGER',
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

/** Who may read the programs of a group's members, as in the legacy `USERGROUP.ACCESS_RIGHT`. */
export const GROUP_ACCESS_RIGHTS = ['NO_OTHER_READ', 'ADMIN_READ', 'ALL_READ'] as const;
export const GroupAccessRightSchema = z.enum(GROUP_ACCESS_RIGHTS);
export type GroupAccessRight = z.infer<typeof GroupAccessRightSchema>;

/** What a user or group may do with a program shared with them. */
export const SHARE_RELATIONS = ['READ', 'WRITE', 'X_WRITE'] as const;
export const ShareRelationSchema = z.enum(SHARE_RELATIONS);
export type ShareRelation = z.infer<typeof ShareRelationSchema>;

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

/** Safe relative filename (no path separators or traversal) mapped to bounded source text. */
export const ExtensionFilesSchema = z
  .record(
    z
      .string()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_.-]+$/),
    z.string().max(128_000),
  )
  .refine(
    (files) =>
      Object.keys(files).length <= 32 &&
      Object.keys(files).every((name) => name !== '.' && name !== '..'),
    'Invalid extension files',
  );

export const ProjectWorkflowRequestSchema = z.object({
  workflow: WorkflowKindSchema,
  robot: z.string().min(1).max(64),
  programName: ProgramNameSchema.default(UNTITLED_PROGRAM_NAME),
  language: z.string().min(1).max(16).default('en'),
  programJson: WorkspaceJsonSchema.optional(),
  configuration: ConfigurationModelSchema,
  neuralNetwork: NeuralNetworkSchema.optional(),
  sourceCode: z.string().max(512_000).optional(),
  token: z.string().max(64).optional(),
  extensionFiles: ExtensionFilesSchema.optional(),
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
  programName: ProgramNameSchema,
  sourceCode: z.string().max(512_000),
  extensionFiles: ExtensionFilesSchema.optional(),
});
export type CompileRequest = z.infer<typeof CompileRequestSchema>;

export const CompileResultSchema = z.object({
  success: z.boolean(),
  /** The program as it is sent to the robot, if it compiled. */
  compiledBase64: z.string().max(4_000_000).optional(),
  binaryExtension: BinaryExtensionSchema,
  compilerOutput: z.string().max(25_000),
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
  token: z.string().min(1).max(64),
  brickname: z.string().max(128).optional(),
  battery: z.string().max(128).optional(),
  // An open string: daemons may send other values, which the server ignores.
  batterytype: z.string().max(128).optional(),
  menuversion: z.string().max(128).optional(),
  firmwarename: z.string().max(128).optional(),
  firmwareversion: z.string().max(128).optional(),
  macaddr: z.string().max(128).optional(),
  nepoexitvalue: z.number().int().optional(),
  // Daemon-defined names, so open strings; older daemons send `pluginname` for `firmwarename`.
  robot: z.string().max(128).optional(),
  pluginname: z.string().max(128).optional(),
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

export const RobotTokenRequestSchema = z.object({ token: z.string().min(1).max(64) });
export type RobotTokenRequest = z.infer<typeof RobotTokenRequestSchema>;

export const RobotApproveRequestSchema = z.object({
  token: z.string().min(1).max(64),
  // A platform ID from the client, checked against the loadable robots by the server.
  robot: z.string().min(1).max(64),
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

/** Requests of the legacy import and download endpoints. */
export const LegacyImportRequestSchema = z.object({
  xml: z.string().min(1).max(512_000),
  /** The robot of XML that names none; any string, since legacy XML names retired robots. */
  robot: z.string().max(64).optional(),
});
export type LegacyImportRequest = z.infer<typeof LegacyImportRequestSchema>;

export const DownloadRequestSchema = z.object({ token: z.string().min(1).max(64) });
export type DownloadRequest = z.infer<typeof DownloadRequestSchema>;
