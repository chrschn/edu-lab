DROP INDEX "users_account_unique";--> statement-breakpoint
DROP INDEX "users_group_account_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "users_account_unique" ON "users" USING btree (lower("account")) WHERE "users"."user_group_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "users_group_account_unique" ON "users" USING btree ("user_group_id",lower("account")) WHERE "users"."user_group_id" is not null;