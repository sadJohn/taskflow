CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "ai_document_status" AS ENUM('pending', 'processing', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "ai_message_role" AS ENUM('user', 'assistant');--> statement-breakpoint
CREATE TABLE "ai_conversation" (
	"id" text PRIMARY KEY DEFAULT uuidv7(),
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_conversation_title_non_empty" CHECK (char_length(btrim("title")) > 0)
);
--> statement-breakpoint
CREATE TABLE "ai_knowledge_chunk" (
	"id" text PRIMARY KEY DEFAULT uuidv7(),
	"document_id" text NOT NULL,
	"chunk_index" integer NOT NULL,
	"content" text NOT NULL,
	"embedding" vector(1536) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_knowledge_chunk_document_id_chunk_index_unique" UNIQUE("document_id","chunk_index")
);
--> statement-breakpoint
CREATE TABLE "ai_knowledge_document" (
	"id" text PRIMARY KEY DEFAULT uuidv7(),
	"title" text NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"source_text" text NOT NULL,
	"status" "ai_document_status" DEFAULT 'pending'::"ai_document_status" NOT NULL,
	"error_message" text,
	"chunk_count" integer DEFAULT 0 NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_knowledge_document_title_non_empty" CHECK (char_length(btrim("title")) > 0),
	CONSTRAINT "ai_knowledge_document_file_name_non_empty" CHECK (char_length(btrim("file_name")) > 0),
	CONSTRAINT "ai_knowledge_document_size_bytes_positive" CHECK ("size_bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "ai_message" (
	"id" text PRIMARY KEY DEFAULT uuidv7(),
	"conversation_id" text NOT NULL,
	"role" "ai_message_role" NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ai_conversation_user_id_updated_at_idx" ON "ai_conversation" ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "ai_conversation_user_id_id_idx" ON "ai_conversation" ("user_id","id");--> statement-breakpoint
CREATE INDEX "ai_knowledge_chunk_embedding_hnsw_idx" ON "ai_knowledge_chunk" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "ai_knowledge_document_status_idx" ON "ai_knowledge_document" ("status");--> statement-breakpoint
CREATE INDEX "ai_knowledge_document_updated_at_idx" ON "ai_knowledge_document" ("updated_at");--> statement-breakpoint
CREATE INDEX "ai_message_conversation_id_created_at_id_idx" ON "ai_message" ("conversation_id","created_at","id");--> statement-breakpoint
ALTER TABLE "ai_conversation" ADD CONSTRAINT "ai_conversation_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ai_knowledge_chunk" ADD CONSTRAINT "ai_knowledge_chunk_document_id_ai_knowledge_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "ai_knowledge_document"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ai_knowledge_document" ADD CONSTRAINT "ai_knowledge_document_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "ai_message" ADD CONSTRAINT "ai_message_conversation_id_ai_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversation"("id") ON DELETE CASCADE;