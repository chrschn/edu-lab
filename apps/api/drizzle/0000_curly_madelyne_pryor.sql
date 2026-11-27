CREATE TYPE "public"."group_access_right" AS ENUM('NO_OTHER_READ', 'ADMIN_READ', 'ALL_READ');--> statement-breakpoint
CREATE TYPE "public"."password_hash_algorithm" AS ENUM('scrypt', 'scrypt-over-sha1');--> statement-breakpoint
CREATE TYPE "public"."share_relation" AS ENUM('READ', 'WRITE', 'X_WRITE');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('STUDENT', 'TEACHER', 'ADMIN');--> statement-breakpoint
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
	"config_hash" text NOT NULL,
	"configuration_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lost_passwords" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"url_postfix" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pending_confirmations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"url_postfix" text NOT NULL,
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
CREATE TABLE "programs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_id" integer,
	"name" text NOT NULL,
	"robot" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"program_json" jsonb NOT NULL,
	"config_name" text,
	"config_hash" text,
	"configuration_json" jsonb,
	"number_of_blocks" integer DEFAULT 0 NOT NULL,
	"tags" text DEFAULT '' NOT NULL,
	"icon_number" integer DEFAULT 0 NOT NULL,
	"gallery_hits" integer DEFAULT 0 NOT NULL,
	"gallery_likes" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_checked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "user_group_programs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_group_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"relation" "share_relation" DEFAULT 'READ' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_id" integer,
	"name" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"access_right" "group_access_right" DEFAULT 'ADMIN_READ' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_id" integer,
	"account" text NOT NULL,
	"password_hash" text NOT NULL,
	"legacy_salt_hex" text,
	"hash_algorithm" "password_hash_algorithm" DEFAULT 'scrypt' NOT NULL,
	"email" text,
	"user_name" text DEFAULT '' NOT NULL,
	"role" "user_role" DEFAULT 'STUDENT' NOT NULL,
	"user_group_id" uuid,
	"is_activated" boolean DEFAULT false NOT NULL,
	"younger_than_14" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login_at" timestamp with time zone,
	CONSTRAINT "users_account_unique" UNIQUE("account")
);
--> statement-breakpoint
ALTER TABLE "configurations" ADD CONSTRAINT "configurations_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lost_passwords" ADD CONSTRAINT "lost_passwords_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_confirmations" ADD CONSTRAINT "pending_confirmations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_shares" ADD CONSTRAINT "program_shares_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_shares" ADD CONSTRAINT "program_shares_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_group_programs" ADD CONSTRAINT "user_group_programs_user_group_id_user_groups_id_fk" FOREIGN KEY ("user_group_id") REFERENCES "public"."user_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_group_programs" ADD CONSTRAINT "user_group_programs_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_groups" ADD CONSTRAINT "user_groups_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_user_group_id_user_groups_id_fk" FOREIGN KEY ("user_group_id") REFERENCES "public"."user_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "configurations_owner_id_idx" ON "configurations" USING btree ("owner_id","robot");--> statement-breakpoint
CREATE INDEX "program_shares_user_id_idx" ON "program_shares" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "programs_owner_id_idx" ON "programs" USING btree ("owner_id","robot");--> statement-breakpoint
CREATE INDEX "user_group_programs_group_id_idx" ON "user_group_programs" USING btree ("user_group_id");--> statement-breakpoint
CREATE INDEX "user_groups_owner_id_idx" ON "user_groups" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "users_user_group_id_idx" ON "users" USING btree ("user_group_id");