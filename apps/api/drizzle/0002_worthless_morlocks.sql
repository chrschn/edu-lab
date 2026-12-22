CREATE TYPE "public"."browser_family" AS ENUM('chrome', 'edge', 'firefox', 'safari', 'samsung', 'opera', 'other');--> statement-breakpoint
CREATE TYPE "public"."chat_blocks_state" AS ENUM('none', 'shown', 'dropped');--> statement-breakpoint
CREATE TYPE "public"."chat_feedback_ref_kind" AS ENUM('ui', 'category');--> statement-breakpoint
CREATE TYPE "public"."compile_telemetry_outcome" AS ENUM('ok', 'validation_error', 'failed', 'too_large', 'timeout', 'busy', 'unavailable', 'robot_not_connected');--> statement-breakpoint
CREATE TYPE "public"."compile_telemetry_workflow" AS ENUM('compile', 'compilenative', 'run', 'runnative');--> statement-breakpoint
CREATE TYPE "public"."dsl_error_kind" AS ENUM('unknown_block', 'unknown_parameter', 'invalid_value', 'statement_value_mismatch', 'undeclared_variable', 'unknown_function', 'function_mismatch', 'type_mismatch', 'structure', 'syntax');--> statement-breakpoint
CREATE TYPE "public"."dsl_error_phase" AS ENUM('initial', 'reask');--> statement-breakpoint
CREATE TYPE "public"."os_family" AS ENUM('windows', 'macos', 'ios', 'ipados', 'android', 'chromeos', 'linux', 'other');--> statement-breakpoint
CREATE TYPE "public"."robot_link_telemetry_event" AS ENUM('daemon_register', 'token_approved', 'token_no_robot', 'token_wrong_robot', 'artifact_downloaded', 'run_exit_ok', 'run_exit_stopped', 'run_exit_failed');--> statement-breakpoint
CREATE TYPE "public"."telemetry_entry_kind" AS ENUM('landing', 'robot_param', 'other');--> statement-breakpoint
CREATE TYPE "public"."telemetry_event" AS ENUM('signup_under16', 'signup_16plus', 'login_account_ok', 'login_account_failed', 'email_verified', 'password_reset_ok', 'account_deleted', 'class_lookup_ok', 'class_lookup_not_found', 'login_group_ok', 'login_group_failed', 'group_created', 'group_cards_fetched', 'group_member_reset', 'program_created', 'program_opened', 'program_copied_own', 'program_copied_shared', 'program_deleted', 'template_shared_program', 'template_shared_config', 'config_saved', 'legacy_xml_migrated');--> statement-breakpoint
CREATE TYPE "public"."telemetry_session_kind" AS ENUM('anonymous', 'account', 'group');--> statement-breakpoint
CREATE TYPE "public"."telemetry_tier" AS ENUM('beginner', 'expert');--> statement-breakpoint
CREATE TABLE "chat_dsl_errors" (
	"day" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"robot" text NOT NULL,
	"phase" "dsl_error_phase" NOT NULL,
	"error_kind" "dsl_error_kind" NOT NULL,
	"answers" integer DEFAULT 0 NOT NULL,
	"occurrences" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "chat_dsl_errors_day_model_prompt_version_robot_phase_error_kind_pk" PRIMARY KEY("day","model","prompt_version","robot","phase","error_kind")
);
--> statement-breakpoint
CREATE TABLE "chat_feedback_refs" (
	"day" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"robot" text NOT NULL,
	"kind" "chat_feedback_ref_kind" NOT NULL,
	"target" text NOT NULL,
	"up" integer DEFAULT 0 NOT NULL,
	"down" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "chat_feedback_refs_day_model_prompt_version_robot_kind_target_pk" PRIMARY KEY("day","model","prompt_version","robot","kind","target")
);
--> statement-breakpoint
CREATE TABLE "telemetry_client_env" (
	"day" text NOT NULL,
	"country" text NOT NULL,
	"browser" "browser_family" NOT NULL,
	"os" "os_family" NOT NULL,
	"is_bot" boolean NOT NULL,
	"loads" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "telemetry_client_env_day_country_browser_os_is_bot_pk" PRIMARY KEY("day","country","browser","os","is_bot")
);
--> statement-breakpoint
CREATE TABLE "telemetry_compile_components" (
	"day" text NOT NULL,
	"robot" text NOT NULL,
	"component_type" text NOT NULL,
	"compiles" integer DEFAULT 0 NOT NULL,
	"instances" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "telemetry_compile_components_day_robot_component_type_pk" PRIMARY KEY("day","robot","component_type")
);
--> statement-breakpoint
CREATE TABLE "telemetry_compiles" (
	"day" text NOT NULL,
	"robot" text NOT NULL,
	"workflow" "compile_telemetry_workflow" NOT NULL,
	"outcome" "compile_telemetry_outcome" NOT NULL,
	"session_kind" "telemetry_session_kind" NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"total_duration_ms" integer DEFAULT 0 NOT NULL,
	"max_duration_ms" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "telemetry_compiles_day_robot_workflow_outcome_session_kind_pk" PRIMARY KEY("day","robot","workflow","outcome","session_kind")
);
--> statement-breakpoint
CREATE TABLE "telemetry_entries" (
	"day" text NOT NULL,
	"entry_kind" "telemetry_entry_kind" NOT NULL,
	"locale" text NOT NULL,
	"session_kind" "telemetry_session_kind" NOT NULL,
	"is_bot" boolean NOT NULL,
	"loads" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "telemetry_entries_day_entry_kind_locale_session_kind_is_bot_pk" PRIMARY KEY("day","entry_kind","locale","session_kind","is_bot")
);
--> statement-breakpoint
CREATE TABLE "telemetry_events" (
	"day" text NOT NULL,
	"event" "telemetry_event" NOT NULL,
	"robot" text NOT NULL,
	"occurrences" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "telemetry_events_day_event_robot_pk" PRIMARY KEY("day","event","robot")
);
--> statement-breakpoint
CREATE TABLE "telemetry_lab_loads" (
	"day" text NOT NULL,
	"robot" text NOT NULL,
	"preset" text NOT NULL,
	"tier" "telemetry_tier" NOT NULL,
	"locale" text NOT NULL,
	"session_kind" "telemetry_session_kind" NOT NULL,
	"is_bot" boolean NOT NULL,
	"loads" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "telemetry_lab_loads_day_robot_preset_tier_locale_session_kind_is_bot_pk" PRIMARY KEY("day","robot","preset","tier","locale","session_kind","is_bot")
);
--> statement-breakpoint
CREATE TABLE "telemetry_robot_links" (
	"day" text NOT NULL,
	"robot" text NOT NULL,
	"event" "robot_link_telemetry_event" NOT NULL,
	"occurrences" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "telemetry_robot_links_day_robot_event_pk" PRIMARY KEY("day","robot","event")
);
--> statement-breakpoint
DROP TABLE IF EXISTS "chat_feedback";--> statement-breakpoint
CREATE TABLE "chat_feedback" (
	"day" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"robot" text NOT NULL,
	"blocks" "chat_blocks_state" NOT NULL,
	"has_block_ref" boolean NOT NULL,
	"up" integer DEFAULT 0 NOT NULL,
	"down" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "chat_feedback_day_model_prompt_version_robot_blocks_has_block_ref_pk" PRIMARY KEY("day","model","prompt_version","robot","blocks","has_block_ref")
);
--> statement-breakpoint
DROP TABLE IF EXISTS "chat_usage";--> statement-breakpoint
CREATE TABLE "chat_usage" (
	"day" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"robot" text NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"cached_input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"answers_with_blocks" integer DEFAULT 0 NOT NULL,
	"answers_with_block_ref" integer DEFAULT 0 NOT NULL,
	"reasked" integer DEFAULT 0 NOT NULL,
	"dropped_snippets" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "chat_usage_day_model_prompt_version_robot_pk" PRIMARY KEY("day","model","prompt_version","robot")
);