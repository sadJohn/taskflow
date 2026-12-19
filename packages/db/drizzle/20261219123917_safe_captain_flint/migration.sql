CREATE TYPE "activity_type" AS ENUM('task_created', 'task_updated', 'task_deleted', 'comment_created');--> statement-breakpoint
CREATE TABLE "activity" (
	"id" text PRIMARY KEY,
	"project_id" text,
	"task_id" text,
	"actor_id" text NOT NULL,
	"type" "activity_type" NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comment" (
	"id" text PRIMARY KEY,
	"task_id" text NOT NULL,
	"author_id" text NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comment_content_non_empty" CHECK (char_length(btrim("content")) > 0)
);
--> statement-breakpoint
CREATE INDEX "activity_project_id_created_at_idx" ON "activity" ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "activity_task_id_created_at_idx" ON "activity" ("task_id","created_at");--> statement-breakpoint
CREATE INDEX "comment_task_id_created_at_idx" ON "comment" ("task_id","created_at");--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_actor_id_user_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_author_id_user_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE CASCADE;