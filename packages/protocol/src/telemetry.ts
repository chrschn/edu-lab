/** Closed value sets for consent-free (Tier 1) server-side telemetry aggregates. */
import { z } from 'zod';
import { SESSION_KINDS } from './accounts.js';

export const TELEMETRY_SESSION_KINDS = ['anonymous', ...SESSION_KINDS] as const;
export const TelemetrySessionKindSchema = z.enum(TELEMETRY_SESSION_KINDS);
export type TelemetrySessionKind = z.infer<typeof TelemetrySessionKindSchema>;

export const TELEMETRY_ENTRY_KINDS = ['landing', 'robot_param', 'other'] as const;
export const TelemetryEntryKindSchema = z.enum(TELEMETRY_ENTRY_KINDS);
export type TelemetryEntryKind = z.infer<typeof TelemetryEntryKindSchema>;

export const BROWSER_FAMILIES = [
  'chrome',
  'edge',
  'firefox',
  'safari',
  'samsung',
  'opera',
  'other',
] as const;
export const BrowserFamilySchema = z.enum(BROWSER_FAMILIES);
export type BrowserFamily = z.infer<typeof BrowserFamilySchema>;

export const OS_FAMILIES = [
  'windows',
  'macos',
  'ios',
  'ipados',
  'android',
  'chromeos',
  'linux',
  'other',
] as const;
export const OsFamilySchema = z.enum(OS_FAMILIES);
export type OsFamily = z.infer<typeof OsFamilySchema>;

export const COMPILE_TELEMETRY_WORKFLOWS = [
  'compile',
  'compilenative',
  'run',
  'runnative',
] as const;
export const CompileTelemetryWorkflowSchema = z.enum(COMPILE_TELEMETRY_WORKFLOWS);
export type CompileTelemetryWorkflow = z.infer<typeof CompileTelemetryWorkflowSchema>;

export const COMPILE_TELEMETRY_OUTCOMES = [
  'ok',
  'validation_error',
  'failed',
  'too_large',
  'timeout',
  'busy',
  'unavailable',
  'robot_not_connected',
] as const;
export const CompileTelemetryOutcomeSchema = z.enum(COMPILE_TELEMETRY_OUTCOMES);
export type CompileTelemetryOutcome = z.infer<typeof CompileTelemetryOutcomeSchema>;

export const ROBOT_LINK_TELEMETRY_EVENTS = [
  'daemon_register',
  'token_approved',
  'token_no_robot',
  'token_wrong_robot',
  'artifact_downloaded',
  'run_exit_ok',
  'run_exit_stopped',
  'run_exit_failed',
] as const;
export const RobotLinkTelemetryEventSchema = z.enum(ROBOT_LINK_TELEMETRY_EVENTS);
export type RobotLinkTelemetryEvent = z.infer<typeof RobotLinkTelemetryEventSchema>;

export const TELEMETRY_EVENTS = [
  'signup_under16',
  'signup_16plus',
  'login_account_ok',
  'login_account_failed',
  'email_verified',
  'password_reset_ok',
  'account_deleted',
  'class_lookup_ok',
  'class_lookup_not_found',
  'login_group_ok',
  'login_group_failed',
  'group_created',
  'group_cards_fetched',
  'group_member_reset',
  'program_created',
  'program_opened',
  'program_copied_own',
  'program_copied_shared',
  'program_deleted',
  'template_shared_program',
  'template_shared_config',
  'config_saved',
  'legacy_xml_migrated',
] as const;
export const TelemetryEventSchema = z.enum(TELEMETRY_EVENTS);
export type TelemetryEvent = z.infer<typeof TelemetryEventSchema>;

export const CHAT_BLOCKS_STATES = ['none', 'shown', 'dropped'] as const;
export const ChatBlocksStateSchema = z.enum(CHAT_BLOCKS_STATES);
export type ChatBlocksState = z.infer<typeof ChatBlocksStateSchema>;

export const CHAT_FEEDBACK_REF_KINDS = ['ui', 'category'] as const;
export const ChatFeedbackRefKindSchema = z.enum(CHAT_FEEDBACK_REF_KINDS);
export type ChatFeedbackRefKind = z.infer<typeof ChatFeedbackRefKindSchema>;

export const DSL_ERROR_PHASES = ['initial', 'reask'] as const;
export const DslErrorPhaseSchema = z.enum(DSL_ERROR_PHASES);
export type DslErrorPhase = z.infer<typeof DslErrorPhaseSchema>;

export const DSL_ERROR_KINDS = [
  'unknown_block',
  'unknown_parameter',
  'invalid_value',
  'statement_value_mismatch',
  'undeclared_variable',
  'unknown_function',
  'function_mismatch',
  'type_mismatch',
  'structure',
  'syntax',
] as const;
export const DslErrorKindSchema = z.enum(DSL_ERROR_KINDS);
export type DslErrorKind = z.infer<typeof DslErrorKindSchema>;
