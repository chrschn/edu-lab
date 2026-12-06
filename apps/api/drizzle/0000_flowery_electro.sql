CREATE TYPE "public"."account_token_purpose" AS ENUM('verify_email', 'reset_password');--> statement-breakpoint
CREATE TYPE "public"."content_kind" AS ENUM('program', 'configuration');--> statement-breakpoint
CREATE TYPE "public"."group_access_right" AS ENUM('NO_OTHER_READ', 'ADMIN_READ', 'ALL_READ');--> statement-breakpoint
CREATE TYPE "public"."password_hash_algorithm" AS ENUM('scrypt', 'scrypt-over-sha1');--> statement-breakpoint
CREATE TYPE "public"."session_kind" AS ENUM('account', 'group');--> statement-breakpoint
CREATE TYPE "public"."share_relation" AS ENUM('READ', 'WRITE', 'X_WRITE');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('STUDENT', 'TEACHER', 'ADMIN');--> statement-breakpoint
CREATE TYPE "public"."version_trigger" AS ENUM('run_sim', 'run_robot', 'save', 'restore', 'import');--> statement-breakpoint
CREATE TABLE "account_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" "account_token_purpose" NOT NULL,
	"token_hash" text NOT NULL,
	"code_hash" text,
	"email" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "account_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "chat_feedback" (
	"day" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"up" integer DEFAULT 0 NOT NULL,
	"down" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "chat_feedback_day_model_prompt_version_pk" PRIMARY KEY("day","model","prompt_version")
);
--> statement-breakpoint
CREATE TABLE "chat_usage" (
	"day" text PRIMARY KEY NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "configurations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"robot" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"content_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contents" (
	"hash" text PRIMARY KEY NOT NULL,
	"kind" "content_kind" NOT NULL,
	"robot" text NOT NULL,
	"content" "bytea" NOT NULL,
	"byte_size" integer NOT NULL,
	"block_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "program_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"relation" "share_relation" DEFAULT 'READ' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "program_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "program_versions_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"program_id" uuid NOT NULL,
	"content_hash" text NOT NULL,
	"trigger" "version_trigger" NOT NULL,
	"label" text,
	"sim_layout" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "programs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_id" integer,
	"name" text NOT NULL,
	"robot" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"author_id" uuid,
	"revision" integer DEFAULT 0 NOT NULL,
	"draft" "bytea" NOT NULL,
	"tags" text DEFAULT '' NOT NULL,
	"icon_number" integer DEFAULT 0 NOT NULL,
	"gallery_hits" integer DEFAULT 0 NOT NULL,
	"gallery_likes" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "session_kind" NOT NULL,
	"persistent" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "used_class_codes" (
	"class_code" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_group_configurations" (
	"user_group_id" uuid NOT NULL,
	"configuration_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_group_configurations_user_group_id_configuration_id_pk" PRIMARY KEY("user_group_id","configuration_id")
);
--> statement-breakpoint
CREATE TABLE "user_group_programs" (
	"user_group_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_group_programs_user_group_id_program_id_pk" PRIMARY KEY("user_group_id","program_id")
);
--> statement-breakpoint
CREATE TABLE "user_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"class_code" text NOT NULL,
	"robot" text,
	"access_right" "group_access_right" DEFAULT 'ADMIN_READ' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_groups_class_code_unique" UNIQUE("class_code")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_id" integer,
	"account" text NOT NULL,
	"password_hash" text NOT NULL,
	"picture_secret" text,
	"legacy_salt_hex" text,
	"hash_algorithm" "password_hash_algorithm" DEFAULT 'scrypt' NOT NULL,
	"email" text,
	"email_verified_at" timestamp with time zone,
	"user_name" text DEFAULT '' NOT NULL,
	"role" "user_role" DEFAULT 'STUDENT' NOT NULL,
	"user_group_id" uuid,
	"age_confirmed_16" boolean DEFAULT false NOT NULL,
	"younger_than_14" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "account_tokens" ADD CONSTRAINT "account_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "configurations" ADD CONSTRAINT "configurations_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "configurations" ADD CONSTRAINT "configurations_content_hash_contents_hash_fk" FOREIGN KEY ("content_hash") REFERENCES "public"."contents"("hash") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_shares" ADD CONSTRAINT "program_shares_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_shares" ADD CONSTRAINT "program_shares_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_versions" ADD CONSTRAINT "program_versions_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_versions" ADD CONSTRAINT "program_versions_content_hash_contents_hash_fk" FOREIGN KEY ("content_hash") REFERENCES "public"."contents"("hash") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_group_configurations" ADD CONSTRAINT "user_group_configurations_user_group_id_user_groups_id_fk" FOREIGN KEY ("user_group_id") REFERENCES "public"."user_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_group_configurations" ADD CONSTRAINT "user_group_configurations_configuration_id_configurations_id_fk" FOREIGN KEY ("configuration_id") REFERENCES "public"."configurations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_group_programs" ADD CONSTRAINT "user_group_programs_user_group_id_user_groups_id_fk" FOREIGN KEY ("user_group_id") REFERENCES "public"."user_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_group_programs" ADD CONSTRAINT "user_group_programs_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_groups" ADD CONSTRAINT "user_groups_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_user_group_id_user_groups_id_fk" FOREIGN KEY ("user_group_id") REFERENCES "public"."user_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_tokens_user_id_idx" ON "account_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "configurations_owner_robot_name_unique" ON "configurations" USING btree ("owner_id","robot","name");--> statement-breakpoint
CREATE INDEX "configurations_content_hash_idx" ON "configurations" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "program_shares_user_id_idx" ON "program_shares" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "program_versions_program_id_idx" ON "program_versions" USING btree ("program_id","seq");--> statement-breakpoint
CREATE INDEX "program_versions_content_hash_idx" ON "program_versions" USING btree ("content_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "programs_owner_robot_name_unique" ON "programs" USING btree ("owner_id","robot","name");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_groups_owner_id_idx" ON "user_groups" USING btree ("owner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_account_unique" ON "users" USING btree ("account") WHERE "users"."user_group_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "users_group_account_unique" ON "users" USING btree ("user_group_id","account") WHERE "users"."user_group_id" is not null;