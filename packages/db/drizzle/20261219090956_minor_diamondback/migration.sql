CREATE TYPE "project_role" AS ENUM('owner', 'member');--> statement-breakpoint
CREATE TYPE "project_status" AS ENUM('active', 'archived');--> statement-breakpoint
CREATE TABLE "project" (
	"id" text PRIMARY KEY,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"status" "project_status" DEFAULT 'active'::"project_status" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_name_non_empty" CHECK (char_length(btrim("name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "project_member" (
	"project_id" text,
	"user_id" text,
	"role" "project_role" DEFAULT 'member'::"project_role" NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_member_pkey" PRIMARY KEY("project_id","user_id")
);
--> statement-breakpoint
CREATE INDEX "project_owner_id_idx" ON "project" ("owner_id");--> statement-breakpoint
CREATE INDEX "project_member_user_id_idx" ON "project_member" ("user_id");--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_project_id_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;