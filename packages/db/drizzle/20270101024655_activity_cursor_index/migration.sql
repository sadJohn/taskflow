DROP INDEX "activity_project_id_created_at_idx";--> statement-breakpoint
DROP INDEX "activity_task_id_created_at_idx";--> statement-breakpoint
CREATE INDEX "activity_project_id_created_at_id_idx" ON "activity" ("project_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "activity_task_id_created_at_id_idx" ON "activity" ("task_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);