ALTER TABLE "task_settings" ADD COLUMN "social_auto_generate_enabled" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "task_settings" ADD COLUMN "social_auto_publish_enabled" integer DEFAULT 1 NOT NULL;
