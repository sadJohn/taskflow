ALTER TABLE "task" ADD COLUMN "project_id" text;--> statement-breakpoint
CREATE INDEX "task_project_id_created_at_idx" ON "task" ("project_id","created_at");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE;