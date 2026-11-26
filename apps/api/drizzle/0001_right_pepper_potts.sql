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
