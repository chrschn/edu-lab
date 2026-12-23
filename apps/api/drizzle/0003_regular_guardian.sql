CREATE TYPE "public"."inactivity_warning" AS ENUM('30d', '7d');--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "inactivity_warning" "inactivity_warning";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "locale" text;