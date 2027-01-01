CREATE TABLE "task_attachment" (
	"id" text PRIMARY KEY DEFAULT uuidv7(),
	"task_id" text NOT NULL,
	"uploader_id" text NOT NULL,
	"object_key" text NOT NULL,
	"original_name" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_attachment_size_positive" CHECK ("size_bytes" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "task_attachment_object_key_unique_idx" ON "task_attachment" ("object_key");--> statement-breakpoint
CREATE INDEX "task_attachment_task_id_created_at_idx" ON "task_attachment" ("task_id","created_at");--> statement-breakpoint
ALTER TABLE "task_attachment" ADD CONSTRAINT "task_attachment_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_attachment" ADD CONSTRAINT "task_attachment_uploader_id_user_id_fkey" FOREIGN KEY ("uploader_id") REFERENCES "user"("id") ON DELETE CASCADE;