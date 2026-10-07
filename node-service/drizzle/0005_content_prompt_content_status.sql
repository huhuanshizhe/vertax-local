ALTER TABLE "ContentPrompt" ADD COLUMN "contentStatus" text DEFAULT 'pending' NOT NULL;
--> statement-breakpoint
UPDATE "ContentPrompt" SET "contentStatus" = 'completed' WHERE "generated" = 1;
