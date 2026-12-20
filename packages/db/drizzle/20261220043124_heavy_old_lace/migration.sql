CREATE TYPE "notification_type" AS ENUM('task_assigned', 'task_commented', 'task_due_soon', 'task_overdue', 'daily_summary');--> statement-breakpoint
CREATE TABLE "notification" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"type" "notification_type" NOT NULL,
	"task_id" text,
	"data" jsonb NOT NULL,
	"dedupe_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "notification_user_id_dedupe_key_uidx" ON "notification" ("user_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "notification_user_id_created_at_idx" ON "notification" ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE SET NULL;