DROP INDEX "comment_task_id_created_at_idx";--> statement-breakpoint
CREATE INDEX "comment_task_id_created_at_id_idx" ON "comment" ("task_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);