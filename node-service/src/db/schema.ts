import { integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/** Drizzle schema ↔ SQLite. Baseline: drizzle/0000_e1sqlite_baseline.sql (+ seed 0001). */

export const clientLoginUser = sqliteTable('client_login_user', {
  id: integer('id').primaryKey(),
  userId: text('userId').notNull(),
  name: text('name').notNull().default(''),
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  company: text('company').notNull().default(''),
  loggedInAt: text('loggedInAt').notNull(),
  updatedAt: text('updatedAt').notNull(),
});

export const clientLicense = sqliteTable('client_license', {
  id: integer('id').primaryKey(),
  code: text('code').notNull(),
  customerName: text('customer_name').notNull(),
  modules: text('modules').notNull(), // JSON
  period: text('period').notNull(),
  monthlyLeadsLimit: integer('monthly_leads_limit').notNull(),
  expiresAt: text('expires_at').notNull(),
  status: text('status').notNull().default('none'),
  activatedAt: text('activated_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  payload: text('payload'),
});

export const taskSettings = sqliteTable('task_settings', {
  id: integer('id').primaryKey(),
  discoveryEnabled: integer('discovery_enabled', { mode: 'boolean' }).notNull().default(false),
  discoveryInfoEnabled: integer('discovery_info_enabled', { mode: 'boolean' }).notNull().default(false),
  kbEnabled: integer('kb_enabled', { mode: 'boolean' }).notNull().default(true),
  growthEnabled: integer('growth_enabled', { mode: 'boolean' }).notNull().default(true),
  /** 社媒：自动预生成帖子（计划发布时间前 2 天） */
  socialAutoGenerateEnabled: integer('social_auto_generate_enabled', { mode: 'boolean' })
    .notNull()
    .default(true),
  /** 社媒：自动发布到期帖子 */
  socialAutoPublishEnabled: integer('social_auto_publish_enabled', { mode: 'boolean' })
    .notNull()
    .default(true),
  updatedAt: text('updated_at').notNull(),
});

export const appConfig = sqliteTable('app_config', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  description: text('description'),
  updatedAt: text('updated_at').notNull(),
});

export const assistantSessions = sqliteTable('assistant_sessions', {
  id: text('id').primaryKey(),
  userId: text('userId'),
  relatedType: text('relatedType'),
  relatedId: text('relatedId'),
  // Alembic/ORM used snake_case timestamps on these tables
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const assistantMessages = sqliteTable('assistant_messages', {
  id: text('id').primaryKey(),
  sessionId: text('sessionId').notNull(),
  role: text('role').notNull(),
  content: text('content').notNull(),
  reasoning: text('reasoning'),
  kind: text('kind'),
  createdAt: text('created_at').notNull(),
});

export const pyRadarDiscoverySettings = sqliteTable('py_radar_discovery_settings', {
  id: text('id').primaryKey(),
  profileKey: text('profile_key').notNull().default('default'),
  discoveryIntervalMinutes: integer('discovery_interval_minutes').notNull().default(30),
  enrichmentIntervalMinutes: integer('enrichment_interval_minutes').notNull().default(1),
  discoveryLockToken: text('discovery_lock_token'),
  discoveryLockedAt: text('discovery_locked_at'),
  discoveryNextRunAt: text('discovery_next_run_at'),
  lastDiscoveryRunAt: text('last_discovery_run_at'),
  lastDiscoveryFinishedAt: text('last_discovery_finished_at'),
  lastDiscoveryError: text('last_discovery_error'),
  lastEnrichmentScanAt: text('last_enrichment_scan_at'),
  monthlyLeadsRemaining: integer('monthly_leads_remaining').notNull().default(-1),
  monthlyLeadsPeriod: text('monthly_leads_period'),
  discoveryProvider: text('discovery_provider').notNull().default('local'),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const pyRadarCandidates = sqliteTable('py_radar_candidates', {
  id: text('id').primaryKey(),
  candidateHash: text('candidate_hash').notNull(),
  companyName: text('company_name').notNull(),
  companyNameZh: text('company_name_zh'),
  companyNameEn: text('company_name_en'),
  normalizedName: text('normalized_name').notNull(),
  nameIdentityKey: text('name_identity_key'),
  status: text('status').notNull().default('pending_enrichment'),
  importedToType: text('imported_to_type'),
  importedToId: text('imported_to_id'),
  importedAt: text('imported_at'),
  importedBy: text('imported_by'),
  reviewNote: text('review_note'),
  excludedReason: text('excluded_reason'),
  companyNameEditable: text('company_name_editable'),
  website: text('website'),
  rootDomain: text('root_domain'),
  source: text('source'),
  sourceUrl: text('source_url'),
  country: text('country'),
  countryIso: text('country_iso'),
  countryDisplayName: text('country_display_name'),
  city: text('city'),
  cityNormalized: text('city_normalized'),
  address: text('address'),
  industry: text('industry'),
  description: text('description'),
  confidence: real('confidence'),
  tier: text('tier'),
  matchReasons: text('match_reasons').notNull().default('[]'),
  dataGaps: text('data_gaps').notNull().default('[]'),
  emails: text('emails').notNull().default('[]'),
  phones: text('phones').notNull().default('[]'),
  approachAngle: text('approach_angle'),
  rawPayload: text('raw_payload').notNull().default('{}'),
  enrichmentStatus: text('enrichment_status').notNull().default('pending'),
  enrichmentError: text('enrichment_error'),
  enrichmentLockToken: text('enrichment_lock_token'),
  enrichmentLockedAt: text('enrichment_locked_at'),
  lastEnrichedAt: text('last_enriched_at'),
  lastDiscoveredAt: text('last_discovered_at'),
  normalizedAt: text('normalized_at'),
  reviewUpdatedAt: text('review_updated_at'),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const pyRadarDiscoveryRuns = sqliteTable('py_radar_discovery_runs', {
  id: text('id').primaryKey(),
  profileKey: text('profile_key').notNull(),
  triggerSource: text('trigger_source').notNull().default('scheduler'),
  status: text('status').notNull().default('queued'),
  taskId: text('task_id'),
  querySnapshot: text('query_snapshot').notNull().default('{}'),
  stats: text('stats').notNull().default('{}'),
  errorMessage: text('error_message'),
  startedAt: text('started_at'),
  finishedAt: text('finished_at'),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const pyRadarEnrichmentRuns = sqliteTable('py_radar_enrichment_runs', {
  id: text('id').primaryKey(),
  candidateId: text('candidate_id').notNull(),
  candidateCompanyName: text('candidate_company_name'),
  candidateCompanyNameZh: text('candidate_company_name_zh'),
  candidateCompanyNameEn: text('candidate_company_name_en'),
  candidateCountryIso: text('candidate_country_iso'),
  candidateCountryDisplayName: text('candidate_country_display_name'),
  candidateCityNormalized: text('candidate_city_normalized'),
  triggerSource: text('trigger_source').notNull().default('scheduler'),
  mode: text('mode').notNull().default('merge'),
  status: text('status').notNull().default('queued'),
  taskId: text('task_id'),
  stats: text('stats').notNull().default('{}'),
  errorMessage: text('error_message'),
  startedAt: text('started_at'),
  finishedAt: text('finished_at'),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const prospectCompany = sqliteTable('ProspectCompany', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  website: text('website'),
  phone: text('phone'),
  email: text('email'),
  address: text('address'),
  country: text('country'),
  city: text('city'),
  industry: text('industry'),
  companySize: text('companySize'),
  description: text('description'),
  matchReasons: text('matchReasons'),
  approachAngle: text('approachAngle'),
  enrichmentStatus: text('enrichmentStatus'),
  lastEnrichedAt: text('lastEnrichedAt'),
  outreachArtifacts: text('outreachArtifacts'),
  tier: text('tier'),
  tags: text('tags').notNull().default('[]'),
  sourceType: text('sourceType'),
  sourceCandidateId: text('sourceCandidateId'),
  sourceUrl: text('sourceUrl'),
  status: text('status').notNull().default('new'),
  assignedTo: text('assignedTo'),
  lastContactedAt: text('lastContactedAt'),
  nextActionDate: text('nextActionDate'),
  notes: text('notes'),
  createdAt: text('createdAt'),
  updatedAt: text('updatedAt'),
  deletedAt: text('deletedAt'),
});

export const prospectContact = sqliteTable('ProspectContact', {
  id: text('id').primaryKey(),
  companyId: text('companyId'),
  name: text('name').notNull(),
  email: text('email'),
  phone: text('phone'),
  role: text('role'),
  department: text('department'),
  seniority: text('seniority'),
  linkedInUrl: text('linkedInUrl'),
  sourceCandidateId: text('sourceCandidateId'),
  sourceUrl: text('sourceUrl'),
  status: text('status').notNull().default('new'),
  notes: text('notes'),
  createdAt: text('createdAt'),
  updatedAt: text('updatedAt'),
  deletedAt: text('deletedAt'),
});

export const prospectDossiers = sqliteTable('prospect_dossiers', {
  id: text('id').primaryKey(),
  companyId: text('company_id').notNull(),
  version: integer('version').notNull().default(1),
  status: text('status').notNull().default('draft'),
  content: text('content').notNull().default('{}'),
  meta: text('meta').notNull().default('{}'),
  createdById: text('created_by_id').notNull(),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const outreachPacks = sqliteTable('outreach_packs', {
  id: text('id').primaryKey(),
  companyId: text('company_id').notNull(),
  status: text('status').notNull().default('draft'),
  content: text('content').notNull().default('{}'),
  meta: text('meta').notNull().default('{}'),
  createdById: text('created_by_id').notNull(),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const outreachRecords = sqliteTable('outreach_records', {
  id: text('id').primaryKey(),
  candidateId: text('candidateId'),
  profileId: text('profileId'),
  toEmail: text('toEmail').notNull(),
  toName: text('toName'),
  subject: text('subject').notNull(),
  bodyText: text('bodyText'),
  bodyHtml: text('bodyHtml'),
  channel: text('channel').notNull().default('email'),
  messageId: text('messageId'),
  status: text('status').notNull().default('pending'),
  sentAt: text('sentAt'),
  deliveredAt: text('deliveredAt'),
  openedAt: text('openedAt'),
  clickedAt: text('clickedAt'),
  repliedAt: text('repliedAt'),
  callResult: text('callResult'),
  error: text('error'),
  metadata: text('metadata'),
  createdAt: text('createdAt'),
  updatedAt: text('updatedAt'),
});

export const kbGroups = sqliteTable('kb_groups', {
  id: text('id').primaryKey(),
  groupType: text('group_type').notNull(),
  groupHash: text('group_hash').notNull(),
  title: text('title').notNull(),
  rootSourceUri: text('root_source_uri'),
  normalizedSourceUri: text('normalized_source_uri'),
  sourceCount: integer('source_count').notNull(),
  readyCount: integer('ready_count').notNull(),
  failedCount: integer('failed_count').notNull(),
  processingCount: integer('processing_count').notNull(),
  status: text('status').notNull(),
  metadataJson: text('metadata_json'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const kbDocuments = sqliteTable('kb_documents', {
  id: text('id').primaryKey(),
  groupId: text('group_id'),
  groupType: text('group_type'),
  groupHash: text('group_hash'),
  title: text('title').notNull(),
  fileName: text('file_name'),
  mimeType: text('mime_type'),
  fileSize: integer('file_size'),
  uploadStatus: text('upload_status').notNull(),
  parseStatus: text('parse_status').notNull(),
  summarizeStatus: text('summarize_status').notNull(),
  mergeStatus: text('merge_status').notNull(),
  status: text('status').notNull(),
  errorMessage: text('error_message'),
  progress: real('progress').notNull(),
  sourceType: text('source_type').notNull(),
  sourceUri: text('source_uri'),
  sourceMetadataJson: text('source_metadata_json'),
  sourceFilePath: text('source_file_path'),
  sourceFileHash: text('source_file_hash'),
  isDuplicateUpload: integer('is_duplicate_upload', { mode: 'boolean' }).notNull(),
  duplicateOfDocumentId: text('duplicate_of_document_id'),
  contentText: text('content_text'),
  summaryContent: text('summary_content'),
  vectorNamespace: text('vector_namespace'),
  chunkCount: integer('chunk_count').notNull(),
  evidenceStatus: text('evidence_status').notNull(),
  evidenceError: text('evidence_error'),
  evidenceExtractedAt: text('evidence_extracted_at'),
  evidenceCount: integer('evidence_count').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const kbChunks = sqliteTable('kb_chunks', {
  id: text('id').primaryKey(),
  documentId: text('document_id').notNull(),
  chunkIndex: integer('chunk_index').notNull(),
  content: text('content').notNull(),
  tokenCount: integer('token_count'),
  pageNumber: integer('page_number'),
  metadataJson: text('metadata_json'),
  createdAt: text('created_at').notNull(),
});

export const kbSummaries = sqliteTable('kb_summaries', {
  id: text('id').primaryKey(),
  documentId: text('document_id').notNull(),
  version: integer('version').notNull(),
  summaryContent: text('summary_content').notNull(),
  metadataJson: text('metadata_json'),
  createdAt: text('created_at').notNull(),
});

export const kbTaskEvents = sqliteTable('kb_task_events', {
  id: text('id').primaryKey(),
  documentId: text('document_id'),
  stage: text('stage').notNull(),
  status: text('status').notNull(),
  message: text('message'),
  metadataJson: text('metadata_json'),
  createdAt: text('created_at').notNull(),
});

export const kbUploadSessions = sqliteTable('kb_upload_sessions', {
  id: text('id').primaryKey(),
  documentId: text('document_id'),
  status: text('status').notNull(),
  totalChunks: integer('total_chunks').notNull(),
  uploadedChunks: integer('uploaded_chunks').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const kbWebImportJobs = sqliteTable('kb_web_import_jobs', {
  id: text('id').primaryKey(),
  groupId: text('group_id'),
  batchId: text('batch_id').notNull(),
  rootUrl: text('root_url').notNull(),
  status: text('status').notNull(),
  totalPages: integer('total_pages').notNull(),
  processedPages: integer('processed_pages').notNull(),
  metadataJson: text('metadata_json'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const companyProfile = sqliteTable('company_profile', {
  id: text('id').primaryKey(),
  profileKey: text('profile_key').notNull().default('default'),
  companyName: text('company_name'),
  companyIntro: text('company_intro'),
  coreProducts: text('core_products').notNull(),
  techAdvantages: text('tech_advantages').notNull(),
  scenarios: text('scenarios').notNull(),
  differentiators: text('differentiators').notNull(),
  targetIndustries: text('target_industries').notNull(),
  targetRegions: text('target_regions').notNull(),
  buyerPersonas: text('buyer_personas').notNull(),
  painPoints: text('pain_points').notNull(),
  buyingTriggers: text('buying_triggers').notNull(),
  analysisSource: text('analysis_source').notNull(),
  aiModel: text('ai_model'),
  rawAnalysis: text('raw_analysis'),
  lastAnalyzedAt: text('last_analyzed_at'),
  isAnalyzing: integer('is_analyzing', { mode: 'boolean' }).notNull().default(false),
  analyzingStartedAt: text('analyzing_started_at'),
  analyzingError: text('analyzing_error'),
  versionsInitialized: integer('versions_initialized', { mode: 'boolean' }).notNull().default(false),
  currentVersionId: text('current_version_id'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const companyProfileVersions = sqliteTable('company_profile_versions', {
  id: text('id').primaryKey(),
  profileId: text('profile_id').notNull(),
  versionName: text('version_name').notNull(),
  status: text('status').notNull().default('draft'),
  source: text('source').notNull().default('manual'),
  changeNote: text('change_note'),
  content: text('content').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const growthTopicClusters = sqliteTable('growth_topic_clusters', {
  id: text('id').primaryKey(),
  profileKey: text('profile_key').notNull(),
  content: text('content').notNull(),
  sourceMeta: text('source_meta'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const contentPlans = sqliteTable('content_plans', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  targetKeywords: text('target_keywords').notNull(),
  intent: text('intent').notNull(),
  cta: text('cta'),
  notes: text('notes'),
  targetPersonaRef: text('target_persona_ref'),
  evidenceIds: text('evidence_ids').notNull(),
  sourceTopicItemId: text('source_topic_item_id'),
  status: text('status').notNull(),
  deletedAt: text('deleted_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const growthContents = sqliteTable('growth_contents', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  slug: text('slug'),
  excerpt: text('excerpt'),
  content: text('content'),
  metaTitle: text('meta_title'),
  metaDescription: text('meta_description'),
  keywords: text('keywords').notNull(),
  outline: text('outline'),
  schemaJson: text('schema_json'),
  geoVersion: text('geo_version'),
  aiMetadata: text('ai_metadata'),
  evidenceRefs: text('evidence_refs').notNull(),
  planId: text('plan_id'),
  status: text('status').notNull(),
  generatedBy: text('generated_by').notNull(),
  deletedAt: text('deleted_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const marketingStrategy = sqliteTable('MarketingStrategy', {
  id: text('id').primaryKey(),
  authorId: text('authorId'),
  name: text('name').notNull(),
  description: text('description'),
  strategyType: text('strategyType'),
  category: text('category'),
  contentDirection: text('contentDirection'),
  targetAudience: text('targetAudience'),
  recommendedReason: text('recommendedReason'),
  coverImage: text('coverImage'),
  isActive: integer('isActive', { mode: 'boolean' }),
  createdAt: text('createdAt'),
  updatedAt: text('updatedAt'),
  deletedAt: text('deletedAt'),
});

export const asset = sqliteTable('Asset', {
  id: text('id').primaryKey(),
  uploadedById: text('uploadedById').notNull(),
  folderId: text('folderId'),
  title: text('title').notNull(),
  description: text('description'),
  storageKey: text('storageKey').notNull(),
  mimeType: text('mimeType').notNull(),
  fileSize: integer('fileSize').notNull(),
  extension: text('extension').notNull(),
  fileCategory: text('fileCategory').notNull(),
  purpose: text('purpose').notNull(),
  tags: text('tags').notNull(),
  originalName: text('originalName').notNull(),
  metadata: text('metadata').notNull(),
  status: text('status').notNull(),
  createdAt: text('createdAt').notNull(),
  updatedAt: text('updatedAt').notNull(),
  deletedAt: text('deletedAt'),
});

export const mediaResource = sqliteTable('MediaResource', {
  id: text('id').primaryKey(),
  authorId: text('authorId').notNull(),
  resourceType: text('resourceType').notNull(),
  originalName: text('originalName'),
  mimeType: text('mimeType'),
  fileSize: integer('fileSize'),
  extension: text('extension'),
  storageKey: text('storageKey'),
  sourceUrl: text('sourceUrl'),
  parsedContent: text('parsedContent'),
  parsedSummary: text('parsedSummary'),
  isParsed: integer('isParsed', { mode: 'boolean' }).notNull().default(false),
  parsedAt: text('parsedAt'),
  title: text('title'),
  description: text('description'),
  thumbnailUrl: text('thumbnailUrl'),
  metadata: text('metadata').notNull(),
  status: text('status').notNull(),
  createdAt: text('createdAt').notNull(),
  updatedAt: text('updatedAt').notNull(),
  deletedAt: text('deletedAt'),
});

export const campaignResource = sqliteTable('CampaignResource', {
  id: text('id').primaryKey(),
  campaignId: text('campaignId').notNull(),
  resourceId: text('resourceId').notNull(),
  sortOrder: integer('sortOrder').notNull(),
  createdAt: text('createdAt').notNull(),
});

export const socialCampaign = sqliteTable('SocialCampaign', {
  id: text('id').primaryKey(),
  authorId: text('authorId').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  status: text('status').notNull(),
  goal: text('goal'),
  platforms: text('platforms').notNull(),
  platformType: text('platformType'),
  startDate: text('startDate'),
  endDate: text('endDate'),
  metadata: text('metadata').notNull(),
  createdAt: text('createdAt').notNull(),
  updatedAt: text('updatedAt').notNull(),
  strategyId: text('strategyId'),
  deletedAt: text('deletedAt'),
  useSourceFiles: integer('useSourceFiles', { mode: 'boolean' }).notNull().default(false),
  useMediaFiles: integer('useMediaFiles', { mode: 'boolean' }).notNull().default(false),
  useBrandProfile: integer('useBrandProfile', { mode: 'boolean' }).notNull().default(false),
  coverImage: text('coverImage'),
  accountGroupId: text('accountGroupId'),
});

/** 浏览器集成：账号分组 */
export const socialAccountGroup = sqliteTable('SocialAccountGroup', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: text('createdAt').notNull(),
  updatedAt: text('updatedAt').notNull(),
});

/** 浏览器集成：分组下各平台与 FPB profile 绑定 */
export const socialBrowserBinding = sqliteTable(
  'SocialBrowserBinding',
  {
    id: text('id').primaryKey(),
    groupId: text('groupId').notNull(),
    platform: text('platform').notNull(),
    profileId: text('profileId'),
    profileName: text('profileName'),
    connected: integer('connected', { mode: 'boolean' }).notNull().default(false),
    accountName: text('accountName'),
    accountMeta: text('accountMeta').notNull().default('{}'),
    lastCheckedAt: text('lastCheckedAt'),
    createdAt: text('createdAt').notNull(),
    updatedAt: text('updatedAt').notNull(),
  },
  (t) => [uniqueIndex('SocialBrowserBinding_group_platform').on(t.groupId, t.platform)],
);

export const socialAccount = sqliteTable('SocialAccount', {
  id: text('id').primaryKey(),
  platform: text('platform').notNull(),
  accountName: text('accountName').notNull(),
  accountId: text('accountId').notNull(),
  accessToken: text('accessToken'),
  refreshToken: text('refreshToken'),
  expiresAt: text('expiresAt'),
  metadata: text('metadata').notNull(),
  isActive: integer('isActive', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('createdAt').notNull(),
  updatedAt: text('updatedAt').notNull(),
});

export const generatedContent = sqliteTable('GeneratedContent', {
  id: text('id').primaryKey(),
  campaignId: text('campaignId').notNull(),
  promptId: text('promptId'),
  contentType: text('contentType').notNull(),
  status: text('status').notNull(),
  reviewStatus: text('reviewStatus').notNull(),
  title: text('title'),
  textContent: text('textContent'),
  imageUrl: text('imageUrl'),
  videoUrl: text('videoUrl'),
  scheduledAt: text('scheduledAt'),
  platforms: text('platforms').notNull(),
  taskId: text('taskId'),
  error: text('error'),
  /** unpublished | publishing | published | partial_failed | failed */
  publishStatus: text('publishStatus').notNull(),
  publishedAt: text('publishedAt'),
  /** JSON: PlatformPublishRecord[] — per-platform status / lines / error */
  publishResults: text('publishResults'),
  createdAt: text('createdAt').notNull(),
  updatedAt: text('updatedAt').notNull(),
  accountGroupId: text('accountGroupId'),
});

export const contentPrompt = sqliteTable('ContentPrompt', {
  id: text('id').primaryKey(),
  campaignId: text('campaignId').notNull(),
  contentType: text('contentType').notNull(),
  status: text('status').notNull(),
  textPrompt: text('textPrompt'),
  imagePrompt: text('imagePrompt'),
  videoPrompt: text('videoPrompt'),
  scheduledAt: text('scheduledAt'),
  platforms: text('platforms').notNull(),
  taskId: text('taskId'),
  error: text('error'),
  generated: integer('generated', { mode: 'boolean' }).notNull().default(false),
  /** pending | generating | completed | failed — 帖子内容生成态（与文案 status 分离） */
  contentStatus: text('contentStatus').notNull().default('pending'),
  createdAt: text('createdAt').notNull(),
  updatedAt: text('updatedAt').notNull(),
  durationSec: integer('durationSec'),
});

export const evidence = sqliteTable('Evidence', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  type: text('type').notNull(),
  sourceLocator: text('sourceLocator').notNull().default('{}'),
  chunkId: text('chunkId'),
  assetId: text('assetId'),
  tags: text('tags').notNull().default('[]'),
  status: text('status').notNull().default('active'),
  metadata: text('metadata').notNull().default('{}'),
  createdById: text('createdById'),
  createdAt: text('createdAt').notNull(),
  updatedAt: text('updatedAt').notNull(),
});

export type ClientLoginUserRow = typeof clientLoginUser.$inferSelect;
