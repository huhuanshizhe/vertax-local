ALTER TABLE "SocialCampaign" ADD COLUMN "accountGroupId" text;
--> statement-breakpoint
ALTER TABLE "GeneratedContent" ADD COLUMN "accountGroupId" text;
--> statement-breakpoint
CREATE TABLE "SocialAccountGroup" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"createdAt" text NOT NULL,
	"updatedAt" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "SocialBrowserBinding" (
	"id" text PRIMARY KEY NOT NULL,
	"groupId" text NOT NULL,
	"platform" text NOT NULL,
	"profileId" text,
	"profileName" text,
	"connected" integer DEFAULT false NOT NULL,
	"accountName" text,
	"accountMeta" text DEFAULT '{}' NOT NULL,
	"lastCheckedAt" text,
	"createdAt" text NOT NULL,
	"updatedAt" text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "SocialBrowserBinding_group_platform" ON "SocialBrowserBinding" ("groupId","platform");
