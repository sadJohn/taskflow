ALTER TABLE "task" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
-- 历史已完成任务没有真实完成时间，用最后更新时间近似回填，保证完成趋势不出现断层
UPDATE "task" SET "completed_at" = "updated_at" WHERE "status" = 'completed' AND "completed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "task_completed_at_idx" ON "task" ("completed_at");
