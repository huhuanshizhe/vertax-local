CREATE TABLE IF NOT EXISTS `app_config` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`description` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `Asset` (
	`id` text PRIMARY KEY NOT NULL,
	`uploadedById` text NOT NULL,
	`folderId` text,
	`title` text NOT NULL,
	`description` text,
	`storageKey` text NOT NULL,
	`mimeType` text NOT NULL,
	`fileSize` integer NOT NULL,
	`extension` text NOT NULL,
	`fileCategory` text NOT NULL,
	`purpose` text NOT NULL,
	`tags` text NOT NULL,
	`originalName` text NOT NULL,
	`metadata` text NOT NULL,
	`status` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`deletedAt` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `assistant_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`sessionId` text NOT NULL,
	`role` text NOT NULL,
	`content` text NOT NULL,
	`reasoning` text,
	`kind` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `assistant_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text,
	`relatedType` text,
	`relatedId` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `CampaignResource` (
	`id` text PRIMARY KEY NOT NULL,
	`campaignId` text NOT NULL,
	`resourceId` text NOT NULL,
	`sortOrder` integer NOT NULL,
	`createdAt` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `client_license` (
	`id` integer PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`customer_name` text NOT NULL,
	`modules` text NOT NULL,
	`period` text NOT NULL,
	`monthly_leads_limit` integer NOT NULL,
	`expires_at` text NOT NULL,
	`status` text DEFAULT 'none' NOT NULL,
	`activated_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`payload` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `client_login_user` (
	`id` integer PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`company` text DEFAULT '' NOT NULL,
	`loggedInAt` text NOT NULL,
	`updatedAt` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `company_profile` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_key` text DEFAULT 'default' NOT NULL,
	`company_name` text,
	`company_intro` text,
	`core_products` text NOT NULL,
	`tech_advantages` text NOT NULL,
	`scenarios` text NOT NULL,
	`differentiators` text NOT NULL,
	`target_industries` text NOT NULL,
	`target_regions` text NOT NULL,
	`buyer_personas` text NOT NULL,
	`pain_points` text NOT NULL,
	`buying_triggers` text NOT NULL,
	`analysis_source` text NOT NULL,
	`ai_model` text,
	`raw_analysis` text,
	`last_analyzed_at` text,
	`is_analyzing` integer DEFAULT false NOT NULL,
	`analyzing_started_at` text,
	`analyzing_error` text,
	`versions_initialized` integer DEFAULT false NOT NULL,
	`current_version_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `company_profile_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`version_name` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`change_note` text,
	`content` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `content_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`target_keywords` text NOT NULL,
	`intent` text NOT NULL,
	`cta` text,
	`notes` text,
	`target_persona_ref` text,
	`evidence_ids` text NOT NULL,
	`source_topic_item_id` text,
	`status` text NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ContentPrompt` (
	`id` text PRIMARY KEY NOT NULL,
	`campaignId` text NOT NULL,
	`contentType` text NOT NULL,
	`status` text NOT NULL,
	`textPrompt` text,
	`imagePrompt` text,
	`videoPrompt` text,
	`scheduledAt` text,
	`platforms` text NOT NULL,
	`taskId` text,
	`error` text,
	`generated` integer DEFAULT false NOT NULL,
	`contentStatus` text DEFAULT 'pending' NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`durationSec` integer
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `Evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`type` text NOT NULL,
	`sourceLocator` text DEFAULT '{}' NOT NULL,
	`chunkId` text,
	`assetId` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`metadata` text DEFAULT '{}' NOT NULL,
	`createdById` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `GeneratedContent` (
	`id` text PRIMARY KEY NOT NULL,
	`campaignId` text NOT NULL,
	`promptId` text,
	`contentType` text NOT NULL,
	`status` text NOT NULL,
	`reviewStatus` text NOT NULL,
	`title` text,
	`textContent` text,
	`imageUrl` text,
	`videoUrl` text,
	`scheduledAt` text,
	`platforms` text NOT NULL,
	`taskId` text,
	`error` text,
	`publishStatus` text NOT NULL,
	`publishedAt` text,
	`publishResults` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`accountGroupId` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `growth_contents` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`slug` text,
	`excerpt` text,
	`content` text,
	`meta_title` text,
	`meta_description` text,
	`keywords` text NOT NULL,
	`outline` text,
	`schema_json` text,
	`geo_version` text,
	`ai_metadata` text,
	`evidence_refs` text NOT NULL,
	`plan_id` text,
	`status` text NOT NULL,
	`generated_by` text NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `growth_topic_clusters` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_key` text NOT NULL,
	`content` text NOT NULL,
	`source_meta` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kb_chunks` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text NOT NULL,
	`chunk_index` integer NOT NULL,
	`content` text NOT NULL,
	`token_count` integer,
	`page_number` integer,
	`metadata_json` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kb_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text,
	`group_type` text,
	`group_hash` text,
	`title` text NOT NULL,
	`file_name` text,
	`mime_type` text,
	`file_size` integer,
	`upload_status` text NOT NULL,
	`parse_status` text NOT NULL,
	`summarize_status` text NOT NULL,
	`merge_status` text NOT NULL,
	`status` text NOT NULL,
	`error_message` text,
	`progress` real NOT NULL,
	`source_type` text NOT NULL,
	`source_uri` text,
	`source_metadata_json` text,
	`source_file_path` text,
	`source_file_hash` text,
	`is_duplicate_upload` integer NOT NULL,
	`duplicate_of_document_id` text,
	`content_text` text,
	`summary_content` text,
	`vector_namespace` text,
	`chunk_count` integer NOT NULL,
	`evidence_status` text NOT NULL,
	`evidence_error` text,
	`evidence_extracted_at` text,
	`evidence_count` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kb_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`group_type` text NOT NULL,
	`group_hash` text NOT NULL,
	`title` text NOT NULL,
	`root_source_uri` text,
	`normalized_source_uri` text,
	`source_count` integer NOT NULL,
	`ready_count` integer NOT NULL,
	`failed_count` integer NOT NULL,
	`processing_count` integer NOT NULL,
	`status` text NOT NULL,
	`metadata_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kb_summaries` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text NOT NULL,
	`version` integer NOT NULL,
	`summary_content` text NOT NULL,
	`metadata_json` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kb_task_events` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text,
	`stage` text NOT NULL,
	`status` text NOT NULL,
	`message` text,
	`metadata_json` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kb_upload_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text,
	`status` text NOT NULL,
	`total_chunks` integer NOT NULL,
	`uploaded_chunks` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kb_web_import_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text,
	`batch_id` text NOT NULL,
	`root_url` text NOT NULL,
	`status` text NOT NULL,
	`total_pages` integer NOT NULL,
	`processed_pages` integer NOT NULL,
	`metadata_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `MarketingStrategy` (
	`id` text PRIMARY KEY NOT NULL,
	`authorId` text,
	`name` text NOT NULL,
	`description` text,
	`strategyType` text,
	`category` text,
	`contentDirection` text,
	`targetAudience` text,
	`recommendedReason` text,
	`coverImage` text,
	`isActive` integer,
	`createdAt` text,
	`updatedAt` text,
	`deletedAt` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `MediaResource` (
	`id` text PRIMARY KEY NOT NULL,
	`authorId` text NOT NULL,
	`resourceType` text NOT NULL,
	`originalName` text,
	`mimeType` text,
	`fileSize` integer,
	`extension` text,
	`storageKey` text,
	`sourceUrl` text,
	`parsedContent` text,
	`parsedSummary` text,
	`isParsed` integer DEFAULT false NOT NULL,
	`parsedAt` text,
	`title` text,
	`description` text,
	`thumbnailUrl` text,
	`metadata` text NOT NULL,
	`status` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`deletedAt` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `outreach_packs` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`content` text DEFAULT '{}' NOT NULL,
	`meta` text DEFAULT '{}' NOT NULL,
	`created_by_id` text NOT NULL,
	`created_at` text,
	`updated_at` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `outreach_records` (
	`id` text PRIMARY KEY NOT NULL,
	`candidateId` text,
	`profileId` text,
	`toEmail` text NOT NULL,
	`toName` text,
	`subject` text NOT NULL,
	`bodyText` text,
	`bodyHtml` text,
	`channel` text DEFAULT 'email' NOT NULL,
	`messageId` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`sentAt` text,
	`deliveredAt` text,
	`openedAt` text,
	`clickedAt` text,
	`repliedAt` text,
	`callResult` text,
	`error` text,
	`metadata` text,
	`createdAt` text,
	`updatedAt` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ProspectCompany` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`website` text,
	`phone` text,
	`email` text,
	`address` text,
	`country` text,
	`city` text,
	`industry` text,
	`companySize` text,
	`description` text,
	`matchReasons` text,
	`approachAngle` text,
	`enrichmentStatus` text,
	`lastEnrichedAt` text,
	`outreachArtifacts` text,
	`tier` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`sourceType` text,
	`sourceCandidateId` text,
	`sourceUrl` text,
	`status` text DEFAULT 'new' NOT NULL,
	`assignedTo` text,
	`lastContactedAt` text,
	`nextActionDate` text,
	`notes` text,
	`createdAt` text,
	`updatedAt` text,
	`deletedAt` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ProspectContact` (
	`id` text PRIMARY KEY NOT NULL,
	`companyId` text,
	`name` text NOT NULL,
	`email` text,
	`phone` text,
	`role` text,
	`department` text,
	`seniority` text,
	`linkedInUrl` text,
	`sourceCandidateId` text,
	`sourceUrl` text,
	`status` text DEFAULT 'new' NOT NULL,
	`notes` text,
	`createdAt` text,
	`updatedAt` text,
	`deletedAt` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `prospect_dossiers` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`content` text DEFAULT '{}' NOT NULL,
	`meta` text DEFAULT '{}' NOT NULL,
	`created_by_id` text NOT NULL,
	`created_at` text,
	`updated_at` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `py_radar_candidates` (
	`id` text PRIMARY KEY NOT NULL,
	`candidate_hash` text NOT NULL,
	`company_name` text NOT NULL,
	`company_name_zh` text,
	`company_name_en` text,
	`normalized_name` text NOT NULL,
	`name_identity_key` text,
	`status` text DEFAULT 'pending_enrichment' NOT NULL,
	`imported_to_type` text,
	`imported_to_id` text,
	`imported_at` text,
	`imported_by` text,
	`review_note` text,
	`excluded_reason` text,
	`company_name_editable` text,
	`website` text,
	`root_domain` text,
	`source` text,
	`source_url` text,
	`country` text,
	`country_iso` text,
	`country_display_name` text,
	`city` text,
	`city_normalized` text,
	`address` text,
	`industry` text,
	`description` text,
	`confidence` real,
	`tier` text,
	`match_reasons` text DEFAULT '[]' NOT NULL,
	`data_gaps` text DEFAULT '[]' NOT NULL,
	`emails` text DEFAULT '[]' NOT NULL,
	`phones` text DEFAULT '[]' NOT NULL,
	`approach_angle` text,
	`raw_payload` text DEFAULT '{}' NOT NULL,
	`enrichment_status` text DEFAULT 'pending' NOT NULL,
	`enrichment_error` text,
	`enrichment_lock_token` text,
	`enrichment_locked_at` text,
	`last_enriched_at` text,
	`last_discovered_at` text,
	`normalized_at` text,
	`review_updated_at` text,
	`created_at` text,
	`updated_at` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `py_radar_discovery_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_key` text NOT NULL,
	`trigger_source` text DEFAULT 'scheduler' NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`task_id` text,
	`query_snapshot` text DEFAULT '{}' NOT NULL,
	`stats` text DEFAULT '{}' NOT NULL,
	`error_message` text,
	`started_at` text,
	`finished_at` text,
	`created_at` text,
	`updated_at` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `py_radar_discovery_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_key` text DEFAULT 'default' NOT NULL,
	`discovery_interval_minutes` integer DEFAULT 30 NOT NULL,
	`enrichment_interval_minutes` integer DEFAULT 1 NOT NULL,
	`discovery_lock_token` text,
	`discovery_locked_at` text,
	`discovery_next_run_at` text,
	`last_discovery_run_at` text,
	`last_discovery_finished_at` text,
	`last_discovery_error` text,
	`last_enrichment_scan_at` text,
	`monthly_leads_remaining` integer DEFAULT -1 NOT NULL,
	`monthly_leads_period` text,
	`discovery_provider` text DEFAULT 'local' NOT NULL,
	`created_at` text,
	`updated_at` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `py_radar_enrichment_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`candidate_id` text NOT NULL,
	`candidate_company_name` text,
	`candidate_company_name_zh` text,
	`candidate_company_name_en` text,
	`candidate_country_iso` text,
	`candidate_country_display_name` text,
	`candidate_city_normalized` text,
	`trigger_source` text DEFAULT 'scheduler' NOT NULL,
	`mode` text DEFAULT 'merge' NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`task_id` text,
	`stats` text DEFAULT '{}' NOT NULL,
	`error_message` text,
	`started_at` text,
	`finished_at` text,
	`created_at` text,
	`updated_at` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `SocialAccount` (
	`id` text PRIMARY KEY NOT NULL,
	`platform` text NOT NULL,
	`accountName` text NOT NULL,
	`accountId` text NOT NULL,
	`accessToken` text,
	`refreshToken` text,
	`expiresAt` text,
	`metadata` text NOT NULL,
	`isActive` integer DEFAULT true NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `SocialAccountGroup` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `SocialBrowserBinding` (
	`id` text PRIMARY KEY NOT NULL,
	`groupId` text NOT NULL,
	`platform` text NOT NULL,
	`profileId` text,
	`profileName` text,
	`connected` integer DEFAULT false NOT NULL,
	`accountName` text,
	`accountMeta` text DEFAULT '{}' NOT NULL,
	`lastCheckedAt` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `SocialBrowserBinding_group_platform` ON `SocialBrowserBinding` (`groupId`,`platform`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `SocialCampaign` (
	`id` text PRIMARY KEY NOT NULL,
	`authorId` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`status` text NOT NULL,
	`goal` text,
	`platforms` text NOT NULL,
	`platformType` text,
	`startDate` text,
	`endDate` text,
	`metadata` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`strategyId` text,
	`deletedAt` text,
	`useSourceFiles` integer DEFAULT false NOT NULL,
	`useMediaFiles` integer DEFAULT false NOT NULL,
	`useBrandProfile` integer DEFAULT false NOT NULL,
	`coverImage` text,
	`accountGroupId` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `task_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`discovery_enabled` integer DEFAULT false NOT NULL,
	`discovery_info_enabled` integer DEFAULT false NOT NULL,
	`kb_enabled` integer DEFAULT true NOT NULL,
	`growth_enabled` integer DEFAULT true NOT NULL,
	`social_auto_generate_enabled` integer DEFAULT true NOT NULL,
	`social_auto_publish_enabled` integer DEFAULT true NOT NULL,
	`updated_at` text NOT NULL
);

--> statement-breakpoint
-- Translated from Alembic z3a4b5c6d7e8_seed_preset_marketing_strategies
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_lifestyle_content', 'system', '生活方式内容', '将产品与客户的愿望和日常生活联系起来展示，通过场景化内容引发共鸣。', 'preset', '品牌塑造',
     '展示产品如何融入用户日常场景，强调情感连接和生活品质提升', 'B2C消费者、生活方式追求者', '帮助客户想象自己使用您产品的场景',
     'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_promotions', 'system', '优惠与促销', '重点宣传促销、折扣、捆绑销售或限时优惠，驱动即时转化。', 'preset', '销售转化',
     '突出价格优势和限时紧迫感，强调立即行动的价值', '价格敏感型客户、采购决策者', '营造紧迫感，并奖励购买的顾客',
     'https://images.unsplash.com/photo-1607082349566-187342175e2f?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_product_education', 'system', '产品教育', '分析是什么让您的产品/服务如此出色，通过专业知识建立信任。', 'preset', '知识传播',
     '深入解析产品功能、技术优势和使用方法，建立专业信任', '技术决策者、工程师', '通过专业知识建立品牌权威性',
     'https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_customer_stories', 'system', '客户故事', '分享真实客户的使用体验和成功案例，用社会证明驱动转化。', 'preset', '社会证明',
     '讲述客户如何通过使用产品解决问题、实现目标', '潜在客户、行业同行', '真实案例比广告更有说服力',
     'https://images.unsplash.com/photo-1521737711867-e3b97375f902?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_thought_leadership', 'system', '思想领导力', '分享行业洞察、趋势分析和专业观点，建立品牌在行业中的领导地位。', 'preset', '品牌建设',
     '提供有价值的行业见解，展示品牌的专业深度和前瞻性', '行业决策者、KOL', '建立品牌在行业中的领导地位',
     'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_behind_scenes', 'system', '幕后故事', '展示团队、生产过程或企业文化，让品牌更有温度。', 'preset', '品牌人性化',
     '揭示品牌背后的故事，展现团队专业性和企业文化', '所有受众', '让品牌更有温度，建立情感连接',
     'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
