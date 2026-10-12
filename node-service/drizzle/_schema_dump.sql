-- Schema dump from: F:\data\local\vertax\resources\data\vertax.db
-- Generated: 2026-10-09T08:41:38.267Z

CREATE TABLE "Asset" (
    id TEXT PRIMARY KEY NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "folderId" TEXT,
    title TEXT NOT NULL,
    description TEXT,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    extension TEXT NOT NULL,
    "fileCategory" TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '[]',
    "originalName" TEXT NOT NULL,
    metadata TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'active',
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT NOT NULL,
    "deletedAt" TEXT
  );

CREATE TABLE "CampaignResource" (
	id VARCHAR NOT NULL, 
	"campaignId" VARCHAR NOT NULL, 
	"resourceId" VARCHAR NOT NULL, 
	"sortOrder" INTEGER NOT NULL, 
	"createdAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY("campaignId") REFERENCES "SocialCampaign" (id) ON DELETE CASCADE, 
	FOREIGN KEY("resourceId") REFERENCES "MediaResource" (id) ON DELETE CASCADE
);

CREATE TABLE "ContentCategory" (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "ContentPrompt" (
	id VARCHAR NOT NULL, 
	"campaignId" VARCHAR NOT NULL, 
	"contentType" VARCHAR NOT NULL, 
	status VARCHAR DEFAULT 'generating' NOT NULL, 
	"textPrompt" TEXT, 
	"imagePrompt" TEXT, 
	"videoPrompt" TEXT, 
	"durationSec" INTEGER, 
	"scheduledAt" DATETIME, 
	platforms TEXT DEFAULT '{}' NOT NULL, 
	"taskId" VARCHAR, 
	error TEXT, 
	generated BOOLEAN DEFAULT 'false' NOT NULL, 
	"createdAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"updatedAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, "contentStatus" text DEFAULT 'pending' NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY("campaignId") REFERENCES "SocialCampaign" (id) ON DELETE CASCADE
);

CREATE TABLE "Evidence" (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    type TEXT NOT NULL,
    "sourceLocator" TEXT NOT NULL DEFAULT '{}',
    "chunkId" TEXT,
    "assetId" TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'active',
    metadata TEXT NOT NULL DEFAULT '{}',
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "GeneratedContent" (
	id VARCHAR NOT NULL, 
	"campaignId" VARCHAR NOT NULL, 
	"promptId" VARCHAR, 
	"contentType" VARCHAR NOT NULL, 
	status VARCHAR DEFAULT 'generating' NOT NULL, 
	"reviewStatus" VARCHAR DEFAULT 'pending' NOT NULL, 
	title VARCHAR, 
	"textContent" TEXT, 
	"imageUrl" TEXT, 
	"videoUrl" TEXT, 
	"scheduledAt" DATETIME, 
	platforms TEXT DEFAULT '{}' NOT NULL, 
	"taskId" VARCHAR, 
	error TEXT, 
	"publishStatus" VARCHAR DEFAULT 'unpublished' NOT NULL, 
	"publishedAt" DATETIME, 
	"createdAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"updatedAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, "accountGroupId" text, "publishResults" text, 
	PRIMARY KEY (id), 
	FOREIGN KEY("campaignId") REFERENCES "SocialCampaign" (id) ON DELETE CASCADE, 
	FOREIGN KEY("promptId") REFERENCES "ContentPrompt" (id) ON DELETE SET NULL
);

CREATE TABLE "MarketingStrategy" (
	id VARCHAR NOT NULL, 
	"authorId" VARCHAR NOT NULL, 
	name VARCHAR NOT NULL, 
	description TEXT NOT NULL, 
	"strategyType" VARCHAR DEFAULT 'custom' NOT NULL, 
	category VARCHAR, 
	"contentDirection" TEXT, 
	"targetAudience" TEXT, 
	"recommendedReason" TEXT, 
	"coverImage" TEXT, 
	"isActive" BOOLEAN DEFAULT 'true' NOT NULL, 
	"createdAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"updatedAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"deletedAt" DATETIME, 
	PRIMARY KEY (id)
);

CREATE TABLE "MediaResource" (
	id VARCHAR NOT NULL, 
	"authorId" VARCHAR NOT NULL, 
	"resourceType" VARCHAR NOT NULL, 
	"originalName" VARCHAR, 
	"mimeType" VARCHAR, 
	"fileSize" INTEGER, 
	extension VARCHAR, 
	"storageKey" VARCHAR, 
	"sourceUrl" TEXT, 
	"parsedContent" TEXT, 
	"parsedSummary" TEXT, 
	"isParsed" BOOLEAN DEFAULT 'false' NOT NULL, 
	"parsedAt" DATETIME, 
	title VARCHAR, 
	description TEXT, 
	"thumbnailUrl" TEXT, 
	metadata TEXT DEFAULT '{}' NOT NULL, 
	status VARCHAR DEFAULT 'active' NOT NULL, 
	"createdAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"updatedAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"deletedAt" DATETIME, 
	PRIMARY KEY (id)
);

CREATE TABLE "ProspectCompany" (
	id VARCHAR NOT NULL, 
	name VARCHAR NOT NULL, 
	website TEXT, 
	phone TEXT, 
	email TEXT, 
	address TEXT, 
	country VARCHAR, 
	city VARCHAR, 
	industry VARCHAR, 
	"companySize" VARCHAR, 
	description TEXT, 
	"matchReasons" TEXT, 
	"approachAngle" TEXT, 
	"enrichmentStatus" VARCHAR, 
	"lastEnrichedAt" DATETIME, 
	"outreachArtifacts" TEXT, 
	tier VARCHAR, 
	tags TEXT NOT NULL, 
	"sourceType" VARCHAR, 
	"sourceCandidateId" VARCHAR, 
	"sourceUrl" TEXT, 
	status VARCHAR DEFAULT 'new' NOT NULL, 
	"assignedTo" VARCHAR, 
	"lastContactedAt" DATETIME, 
	"nextActionDate" DATETIME, 
	notes TEXT, 
	"createdAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"updatedAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"deletedAt" DATETIME, 
	PRIMARY KEY (id)
);

CREATE TABLE "ProspectContact" (
	id VARCHAR NOT NULL, 
	"companyId" VARCHAR, 
	name VARCHAR NOT NULL, 
	email TEXT, 
	phone TEXT, 
	role VARCHAR, 
	department VARCHAR, 
	seniority VARCHAR, 
	"linkedInUrl" TEXT, 
	"sourceCandidateId" VARCHAR, 
	"sourceUrl" TEXT, 
	status VARCHAR DEFAULT 'new' NOT NULL, 
	notes TEXT, 
	"createdAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"updatedAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"deletedAt" DATETIME, 
	PRIMARY KEY (id)
);

CREATE TABLE "Role" (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    permissions TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "SeoContent" (
    id TEXT PRIMARY KEY NOT NULL,
    "categoryId" TEXT,
    "authorId" TEXT,
    title TEXT NOT NULL,
    slug TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    "metaTitle" TEXT,
    "metaDescription" TEXT,
    keywords TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'draft',
    "aiMetadata" TEXT,
    "publishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" DATETIME
);

CREATE TABLE "SocialAccount" (
	id VARCHAR NOT NULL, 
	platform VARCHAR NOT NULL, 
	"accountName" VARCHAR NOT NULL, 
	"accountId" VARCHAR NOT NULL, 
	"accessToken" TEXT, 
	"refreshToken" TEXT, 
	"expiresAt" DATETIME, 
	metadata TEXT DEFAULT '{}' NOT NULL, 
	"isActive" BOOLEAN DEFAULT 'true' NOT NULL, 
	"createdAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"updatedAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT "SocialAccount_platform_accountId_key" UNIQUE (platform, "accountId")
);

CREATE TABLE "SocialAccountGroup" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"createdAt" text NOT NULL,
	"updatedAt" text NOT NULL
);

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

CREATE TABLE "SocialCampaign" (
	id VARCHAR NOT NULL, 
	"authorId" VARCHAR NOT NULL, 
	name VARCHAR NOT NULL, 
	description TEXT, 
	status VARCHAR DEFAULT 'draft' NOT NULL, 
	goal TEXT, 
	platforms TEXT DEFAULT '{}' NOT NULL, 
	"platformType" VARCHAR, 
	"startDate" DATETIME, 
	"endDate" DATETIME, 
	metadata TEXT DEFAULT '{}' NOT NULL, 
	"createdAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"updatedAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"strategyId" VARCHAR, 
	"deletedAt" DATETIME, 
	"useSourceFiles" BOOLEAN DEFAULT 'false' NOT NULL, 
	"useMediaFiles" BOOLEAN DEFAULT 'false' NOT NULL, 
	"useBrandProfile" BOOLEAN DEFAULT 'false' NOT NULL, 
	"coverImage" TEXT, "accountGroupId" text, 
	PRIMARY KEY (id), 
	FOREIGN KEY("strategyId") REFERENCES "MarketingStrategy" (id) ON DELETE SET NULL
);

CREATE TABLE "Tenant" (
    id TEXT PRIMARY KEY NOT NULL,
    "emailConfig" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "User" (
    id TEXT PRIMARY KEY NOT NULL,
    email TEXT NOT NULL,
    name TEXT,
    image TEXT,
    "roleId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" DATETIME
);

CREATE TABLE app_config (
	"key" VARCHAR(128) NOT NULL, 
	value TEXT NOT NULL, 
	description TEXT, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY ("key")
);

CREATE TABLE assistant_messages (
	id VARCHAR NOT NULL, 
	"sessionId" VARCHAR NOT NULL, 
	role VARCHAR NOT NULL, 
	content TEXT NOT NULL, 
	reasoning TEXT, 
	kind VARCHAR, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE assistant_sessions (
	id VARCHAR NOT NULL, 
	"userId" VARCHAR, 
	"relatedType" VARCHAR, 
	"relatedId" VARCHAR, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE client_license (
	id INTEGER NOT NULL, 
	code TEXT NOT NULL, 
	customer_name VARCHAR(255) NOT NULL, 
	modules TEXT NOT NULL, 
	period VARCHAR(32) NOT NULL, 
	monthly_leads_limit INTEGER NOT NULL, 
	expires_at DATETIME NOT NULL, 
	status VARCHAR(16) DEFAULT 'none' NOT NULL, 
	activated_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	payload TEXT, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_client_license_singleton CHECK (id = 1)
);

CREATE TABLE client_login_user (
	id INTEGER NOT NULL, 
	"userId" VARCHAR(128) NOT NULL, 
	name VARCHAR(255) NOT NULL, 
	email VARCHAR(255) NOT NULL, 
	phone VARCHAR(64) NOT NULL, 
	company VARCHAR(255) NOT NULL, 
	"loggedInAt" DATETIME NOT NULL, 
	"updatedAt" DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_client_login_user_singleton CHECK (id = 1)
);

CREATE TABLE company_profile (
	id VARCHAR(36) NOT NULL, 
	profile_key VARCHAR(64) NOT NULL, 
	company_name TEXT, 
	company_intro TEXT, 
	core_products TEXT NOT NULL, 
	tech_advantages TEXT NOT NULL, 
	scenarios TEXT NOT NULL, 
	differentiators TEXT NOT NULL, 
	target_industries TEXT NOT NULL, 
	target_regions TEXT NOT NULL, 
	buyer_personas TEXT NOT NULL, 
	pain_points TEXT NOT NULL, 
	buying_triggers TEXT NOT NULL, 
	analysis_source TEXT NOT NULL, 
	ai_model VARCHAR(128), 
	raw_analysis TEXT, 
	last_analyzed_at DATETIME, 
	is_analyzing BOOLEAN DEFAULT 'false' NOT NULL, 
	analyzing_started_at DATETIME, 
	analyzing_error TEXT, 
	versions_initialized BOOLEAN DEFAULT 'false' NOT NULL, 
	current_version_id VARCHAR(36), 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(current_version_id) REFERENCES company_profile_versions (id) ON DELETE SET NULL
);

CREATE TABLE company_profile_versions (
	id VARCHAR(36) NOT NULL, 
	profile_id VARCHAR(36) NOT NULL, 
	version_name VARCHAR(32) NOT NULL, 
	status VARCHAR(32) DEFAULT 'draft' NOT NULL, 
	source VARCHAR(32) DEFAULT 'manual' NOT NULL, 
	change_note TEXT, 
	content TEXT NOT NULL, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(profile_id) REFERENCES company_profile (id) ON DELETE CASCADE
);

CREATE TABLE content_plans (
	id VARCHAR(36) NOT NULL, 
	title VARCHAR(512) NOT NULL, 
	target_keywords TEXT NOT NULL, 
	intent VARCHAR(32) NOT NULL, 
	cta TEXT, 
	notes TEXT, 
	target_persona_ref VARCHAR(256), 
	evidence_ids TEXT NOT NULL, 
	source_topic_item_id VARCHAR(128), 
	status VARCHAR(32) NOT NULL, 
	deleted_at DATETIME, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE growth_contents (
	id VARCHAR(36) NOT NULL, 
	title VARCHAR(512) NOT NULL, 
	slug VARCHAR(512), 
	excerpt TEXT, 
	content TEXT, 
	meta_title VARCHAR(512), 
	meta_description TEXT, 
	keywords TEXT NOT NULL, 
	outline TEXT, 
	schema_json TEXT, 
	geo_version TEXT, 
	ai_metadata TEXT, 
	evidence_refs TEXT NOT NULL, 
	plan_id VARCHAR(36), 
	status VARCHAR(32) NOT NULL, 
	generated_by VARCHAR(16) NOT NULL, 
	deleted_at DATETIME, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(plan_id) REFERENCES content_plans (id) ON DELETE SET NULL
);

CREATE TABLE growth_topic_clusters (
	id VARCHAR(36) NOT NULL, 
	profile_key VARCHAR(64) NOT NULL, 
	content TEXT NOT NULL, 
	source_meta TEXT, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE kb_chunks (
	id VARCHAR(36) NOT NULL, 
	document_id VARCHAR(36) NOT NULL, 
	chunk_index INTEGER NOT NULL, 
	content TEXT NOT NULL, 
	token_count INTEGER, 
	page_number INTEGER, 
	metadata_json TEXT, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(document_id) REFERENCES kb_documents (id) ON DELETE CASCADE
);

CREATE TABLE kb_documents (
	id VARCHAR(36) NOT NULL, 
	group_id VARCHAR(36), 
	group_type VARCHAR(32), 
	group_hash VARCHAR(128), 
	title VARCHAR(512) NOT NULL, 
	file_name VARCHAR(512), 
	mime_type VARCHAR(128), 
	file_size INTEGER, 
	upload_status VARCHAR(32) NOT NULL, 
	parse_status VARCHAR(32) NOT NULL, 
	summarize_status VARCHAR(32) NOT NULL, 
	merge_status VARCHAR(32) NOT NULL, 
	status VARCHAR(32) NOT NULL, 
	error_message TEXT, 
	progress FLOAT NOT NULL, 
	source_type VARCHAR(32) NOT NULL, 
	source_uri TEXT, 
	source_metadata_json TEXT, 
	source_file_path TEXT, 
	source_file_hash VARCHAR(128), 
	is_duplicate_upload BOOLEAN NOT NULL, 
	duplicate_of_document_id VARCHAR(36), 
	content_text TEXT, 
	summary_content TEXT, 
	vector_namespace VARCHAR(256), 
	chunk_count INTEGER NOT NULL, 
	evidence_status VARCHAR(32) NOT NULL, 
	evidence_error TEXT, 
	evidence_extracted_at DATETIME, 
	evidence_count INTEGER NOT NULL, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(group_id) REFERENCES kb_groups (id) ON DELETE SET NULL, 
	FOREIGN KEY(duplicate_of_document_id) REFERENCES kb_documents (id) ON DELETE SET NULL
);

CREATE TABLE kb_groups (
	id VARCHAR(36) NOT NULL, 
	group_type VARCHAR(32) NOT NULL, 
	group_hash VARCHAR(128) NOT NULL, 
	title VARCHAR(512) NOT NULL, 
	root_source_uri TEXT, 
	normalized_source_uri TEXT, 
	source_count INTEGER NOT NULL, 
	ready_count INTEGER NOT NULL, 
	failed_count INTEGER NOT NULL, 
	processing_count INTEGER NOT NULL, 
	status VARCHAR(32) NOT NULL, 
	metadata_json TEXT, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_kb_groups_type_hash UNIQUE (group_type, group_hash)
);

CREATE TABLE kb_summaries (
	id VARCHAR(36) NOT NULL, 
	document_id VARCHAR(36) NOT NULL, 
	version INTEGER NOT NULL, 
	summary_content TEXT NOT NULL, 
	metadata_json TEXT, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(document_id) REFERENCES kb_documents (id) ON DELETE CASCADE
);

CREATE TABLE kb_task_events (
	id VARCHAR(36) NOT NULL, 
	document_id VARCHAR(36), 
	stage VARCHAR(32) NOT NULL, 
	status VARCHAR(32) NOT NULL, 
	message TEXT, 
	metadata_json TEXT, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(document_id) REFERENCES kb_documents (id) ON DELETE CASCADE
);

CREATE TABLE kb_upload_sessions (
	id VARCHAR(36) NOT NULL, 
	document_id VARCHAR(36), 
	status VARCHAR(32) NOT NULL, 
	total_chunks INTEGER NOT NULL, 
	uploaded_chunks INTEGER NOT NULL, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE kb_web_import_jobs (
	id VARCHAR(36) NOT NULL, 
	group_id VARCHAR(36), 
	batch_id VARCHAR(64) NOT NULL, 
	root_url TEXT NOT NULL, 
	status VARCHAR(32) NOT NULL, 
	total_pages INTEGER NOT NULL, 
	processed_pages INTEGER NOT NULL, 
	metadata_json TEXT, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(group_id) REFERENCES kb_groups (id) ON DELETE CASCADE
);

CREATE TABLE outreach_packs (
	id VARCHAR NOT NULL, 
	company_id VARCHAR NOT NULL, 
	status VARCHAR(32) DEFAULT 'draft' NOT NULL, 
	content TEXT DEFAULT '{}' NOT NULL, 
	meta TEXT DEFAULT '{}' NOT NULL, 
	created_by_id VARCHAR NOT NULL, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_outreach_packs_company UNIQUE (company_id)
);

CREATE TABLE outreach_records (
	id VARCHAR NOT NULL, 
	"candidateId" VARCHAR, 
	"profileId" VARCHAR, 
	"toEmail" TEXT NOT NULL, 
	"toName" VARCHAR, 
	subject VARCHAR NOT NULL, 
	"bodyText" TEXT, 
	"bodyHtml" TEXT, 
	channel VARCHAR DEFAULT 'email' NOT NULL, 
	"messageId" VARCHAR, 
	status VARCHAR DEFAULT 'pending' NOT NULL, 
	"sentAt" DATETIME, 
	"deliveredAt" DATETIME, 
	"openedAt" DATETIME, 
	"clickedAt" DATETIME, 
	"repliedAt" DATETIME, 
	"callResult" VARCHAR, 
	error TEXT, 
	metadata TEXT, 
	"createdAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	"updatedAt" DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE ("messageId")
);

CREATE TABLE prospect_dossiers (
	id VARCHAR(36) NOT NULL, 
	company_id VARCHAR NOT NULL, 
	version INTEGER DEFAULT '1' NOT NULL, 
	status VARCHAR(32) DEFAULT 'draft' NOT NULL, 
	content TEXT DEFAULT '{}' NOT NULL, 
	meta TEXT DEFAULT '{}' NOT NULL, 
	created_by_id VARCHAR NOT NULL, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_prospect_dossiers_company_id UNIQUE (company_id)
);

CREATE TABLE py_radar_candidates (
	id VARCHAR(36) NOT NULL, 
	candidate_hash VARCHAR(128) NOT NULL, 
	company_name TEXT NOT NULL, 
	company_name_zh TEXT, 
	company_name_en TEXT, 
	normalized_name TEXT NOT NULL, 
	name_identity_key TEXT, 
	status VARCHAR(32) DEFAULT 'pending_enrichment' NOT NULL, 
	imported_to_type VARCHAR(64), 
	imported_to_id VARCHAR(128), 
	imported_at DATETIME, 
	imported_by VARCHAR(128), 
	review_note TEXT, 
	excluded_reason TEXT, 
	company_name_editable TEXT, 
	website TEXT, 
	root_domain VARCHAR(255), 
	source VARCHAR(64), 
	source_url TEXT, 
	country VARCHAR(128), 
	country_iso VARCHAR(8), 
	country_display_name VARCHAR(128), 
	city VARCHAR(128), 
	city_normalized VARCHAR(128), 
	address TEXT, 
	industry VARCHAR(255), 
	description TEXT, 
	confidence FLOAT, 
	tier VARCHAR(8), 
	match_reasons TEXT DEFAULT '[]' NOT NULL, 
	data_gaps TEXT DEFAULT '[]' NOT NULL, 
	emails TEXT DEFAULT '[]' NOT NULL, 
	phones TEXT DEFAULT '[]' NOT NULL, 
	approach_angle TEXT, 
	raw_payload TEXT DEFAULT '{}' NOT NULL, 
	enrichment_status VARCHAR(32) DEFAULT 'pending' NOT NULL, 
	enrichment_error TEXT, 
	enrichment_lock_token VARCHAR(64), 
	enrichment_locked_at DATETIME, 
	last_enriched_at DATETIME, 
	last_discovered_at DATETIME, 
	normalized_at DATETIME, 
	review_updated_at DATETIME, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE py_radar_discovery_runs (
	id VARCHAR(36) NOT NULL, 
	profile_key VARCHAR(64) NOT NULL, 
	trigger_source VARCHAR(32) DEFAULT 'scheduler' NOT NULL, 
	status VARCHAR(32) DEFAULT 'queued' NOT NULL, 
	task_id VARCHAR(128), 
	query_snapshot TEXT DEFAULT '{}' NOT NULL, 
	stats TEXT DEFAULT '{}' NOT NULL, 
	error_message TEXT, 
	started_at DATETIME, 
	finished_at DATETIME, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE py_radar_discovery_settings (
	id VARCHAR(36) NOT NULL, 
	profile_key VARCHAR(64) NOT NULL, 
	discovery_interval_minutes INTEGER DEFAULT '30' NOT NULL, 
	enrichment_interval_minutes INTEGER DEFAULT '1' NOT NULL, 
	discovery_lock_token VARCHAR(64), 
	discovery_locked_at DATETIME, 
	discovery_next_run_at DATETIME, 
	last_discovery_run_at DATETIME, 
	last_discovery_finished_at DATETIME, 
	last_discovery_error TEXT, 
	last_enrichment_scan_at DATETIME, 
	monthly_leads_remaining INTEGER DEFAULT '-1' NOT NULL, 
	monthly_leads_period VARCHAR(7), 
	discovery_provider VARCHAR(32) DEFAULT 'local' NOT NULL, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE py_radar_enrichment_runs (
	id VARCHAR(36) NOT NULL, 
	candidate_id VARCHAR(36) NOT NULL, 
	candidate_company_name TEXT, 
	candidate_company_name_zh TEXT, 
	candidate_company_name_en TEXT, 
	candidate_country_iso VARCHAR(8), 
	candidate_country_display_name VARCHAR(128), 
	candidate_city_normalized VARCHAR(128), 
	trigger_source VARCHAR(32) DEFAULT 'scheduler' NOT NULL, 
	mode VARCHAR(16) DEFAULT 'merge' NOT NULL, 
	status VARCHAR(32) DEFAULT 'queued' NOT NULL, 
	task_id VARCHAR(128), 
	stats TEXT DEFAULT '{}' NOT NULL, 
	error_message TEXT, 
	started_at DATETIME, 
	finished_at DATETIME, 
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, 
	PRIMARY KEY (id)
);

CREATE TABLE task_settings (
	id INTEGER NOT NULL, 
	discovery_enabled BOOLEAN DEFAULT 'false' NOT NULL, 
	discovery_info_enabled BOOLEAN DEFAULT 'false' NOT NULL, 
	kb_enabled BOOLEAN DEFAULT 'true' NOT NULL, 
	growth_enabled BOOLEAN DEFAULT 'true' NOT NULL, 
	updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL, "social_auto_generate_enabled" integer DEFAULT 1 NOT NULL, "social_auto_publish_enabled" integer DEFAULT 1 NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_task_settings_singleton CHECK (id = 1)
);

CREATE UNIQUE INDEX "SocialBrowserBinding_group_platform" ON "SocialBrowserBinding" ("groupId","platform");

CREATE INDEX "ix_CampaignResource_campaignId" ON "CampaignResource" ("campaignId");

CREATE INDEX "ix_CampaignResource_resourceId" ON "CampaignResource" ("resourceId");

CREATE INDEX "ix_ContentPrompt_campaignId" ON "ContentPrompt" ("campaignId");

CREATE INDEX "ix_Evidence_assetId" ON "Evidence" ("assetId");

CREATE INDEX "ix_Evidence_status" ON "Evidence" (status);

CREATE INDEX "ix_Evidence_type" ON "Evidence" (type);

CREATE INDEX "ix_GeneratedContent_campaignId" ON "GeneratedContent" ("campaignId");

CREATE INDEX "ix_GeneratedContent_promptId" ON "GeneratedContent" ("promptId");

CREATE INDEX "ix_ProspectCompany_sourceCandidateId" ON "ProspectCompany" ("sourceCandidateId");

CREATE INDEX "ix_ProspectContact_companyId" ON "ProspectContact" ("companyId");

CREATE INDEX "ix_SeoContent_categoryId" ON "SeoContent" ("categoryId");

CREATE INDEX "ix_SeoContent_status" ON "SeoContent" (status);

CREATE INDEX "ix_User_email" ON "User" (email);

CREATE INDEX "ix_User_roleId" ON "User" ("roleId");

CREATE INDEX "ix_assistant_messages_sessionId" ON assistant_messages ("sessionId");

CREATE INDEX "ix_assistant_sessions_relatedId" ON assistant_sessions ("relatedId");

CREATE INDEX "ix_assistant_sessions_relatedType" ON assistant_sessions ("relatedType");

CREATE INDEX ix_company_profile_current_version_id ON company_profile (current_version_id);

CREATE UNIQUE INDEX ix_company_profile_profile_key ON company_profile (profile_key);

CREATE INDEX ix_company_profile_versions_profile_id ON company_profile_versions (profile_id);

CREATE INDEX ix_company_profile_versions_version_name ON company_profile_versions (version_name);

CREATE INDEX ix_content_plans_status ON content_plans (status);

CREATE INDEX ix_growth_contents_plan_id ON growth_contents (plan_id);

CREATE INDEX ix_growth_contents_status ON growth_contents (status);

CREATE UNIQUE INDEX ix_growth_topic_clusters_profile_key ON growth_topic_clusters (profile_key);

CREATE INDEX ix_kb_chunks_document_id ON kb_chunks (document_id);

CREATE INDEX ix_kb_documents_duplicate_of_document_id ON kb_documents (duplicate_of_document_id);

CREATE INDEX ix_kb_documents_evidence_status ON kb_documents (evidence_status);

CREATE INDEX ix_kb_documents_group_id ON kb_documents (group_id);

CREATE INDEX ix_kb_summaries_document_id ON kb_summaries (document_id);

CREATE INDEX ix_kb_task_events_document_id ON kb_task_events (document_id);

CREATE UNIQUE INDEX ix_kb_web_import_jobs_batch_id ON kb_web_import_jobs (batch_id);

CREATE INDEX ix_kb_web_import_jobs_group_id ON kb_web_import_jobs (group_id);

CREATE INDEX ix_outreach_packs_company_id ON outreach_packs (company_id);

CREATE INDEX "ix_outreach_records_candidateId" ON outreach_records ("candidateId");

CREATE INDEX ix_prospect_dossiers_company_id ON prospect_dossiers (company_id);

CREATE UNIQUE INDEX ix_py_radar_candidates_candidate_hash ON py_radar_candidates (candidate_hash);

CREATE INDEX ix_py_radar_candidates_country_iso ON py_radar_candidates (country_iso);

CREATE INDEX ix_py_radar_candidates_enrichment_status ON py_radar_candidates (enrichment_status);

CREATE INDEX ix_py_radar_candidates_imported_to_id ON py_radar_candidates (imported_to_id);

CREATE INDEX ix_py_radar_candidates_name_identity_key ON py_radar_candidates (name_identity_key);

CREATE INDEX ix_py_radar_candidates_normalized_name ON py_radar_candidates (normalized_name);

CREATE INDEX ix_py_radar_candidates_root_domain ON py_radar_candidates (root_domain);

CREATE INDEX ix_py_radar_candidates_status ON py_radar_candidates (status);

CREATE INDEX ix_py_radar_discovery_runs_profile_key ON py_radar_discovery_runs (profile_key);

CREATE INDEX ix_py_radar_discovery_runs_status ON py_radar_discovery_runs (status);

CREATE UNIQUE INDEX ix_py_radar_discovery_settings_profile_key ON py_radar_discovery_settings (profile_key);

CREATE INDEX ix_py_radar_enrichment_runs_candidate_id ON py_radar_enrichment_runs (candidate_id);

CREATE INDEX ix_py_radar_enrichment_runs_status ON py_radar_enrichment_runs (status);

