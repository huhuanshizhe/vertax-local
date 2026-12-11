import { getApiBaseUrl } from '@/lib/api-base';
const GROWTH_API_TIMEOUT_MS = 15000;
const GROWTH_SYNC_TIMEOUT_MS = 180000;

export class GrowthApiError extends Error {
  status: number;
  code: string | null;
  detail: unknown;

  constructor(message: string, options: { status: number; code?: string | null; detail?: unknown }) {
    super(message);
    this.name = "GrowthApiError";
    this.status = options.status;
    this.code = options.code ?? null;
    this.detail = options.detail;
  }
}

export interface TopicSyncStatus {
  isSyncing: boolean;
  startedAt: string | null;
  expiresAt?: string | null;
  error: string | null;
  requestId?: string | null;
  taskId?: string | null;
}

const IDLE_TOPIC_SYNC_STATUS: TopicSyncStatus = {
  isSyncing: false,
  startedAt: null,
  error: null,
};

export function normalizeTopicSyncStatus(raw: unknown): TopicSyncStatus {
  if (!raw || typeof raw !== "object") {
    return { ...IDLE_TOPIC_SYNC_STATUS };
  }
  const record = raw as Record<string, unknown>;
  const startedAt = record.startedAt ?? record.started_at;
  const expiresAt = record.expiresAt ?? record.expires_at;
  const error = record.error;
  const requestId = record.requestId ?? record.request_id;
  const taskId = record.taskId ?? record.task_id;
  return {
    isSyncing: Boolean(record.isSyncing ?? record.is_syncing),
    startedAt: typeof startedAt === "string" ? startedAt : null,
    expiresAt: typeof expiresAt === "string" ? expiresAt : null,
    error: typeof error === "string" ? error : null,
    requestId: typeof requestId === "string" ? requestId : null,
    taskId: typeof taskId === "string" ? taskId : null,
  };
}

export function extractTopicSyncStatus(payload: Record<string, unknown>): TopicSyncStatus {
  return normalizeTopicSyncStatus(payload.syncStatus ?? payload.sync_status);
}

export interface TopicClusterPayload {
  id: string;
  profile_key: string;
  syncStatus?: TopicSyncStatus | null;
  content: {
    topicCluster?: {
      name?: string;
      customerUnderstanding?: string[];
      buyerUnderstanding?: string[];
      clusters?: Array<{
        pillar?: string;
        clusterName?: string;
        contentMap?: ContentMapItem[];
        [key: string]: unknown;
      }>;
      [key: string]: unknown;
    };
    openQuestions?: string[];
    confidence?: number | null;
    evidenceIds?: string[];
    lastSyncedAt?: string | null;
    [key: string]: unknown;
  };
  source_meta: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface ContentPlan {
  id: string;
  title: string;
  target_keywords: string[];
  intent: string;
  cta: string | null;
  notes: string | null;
  target_persona_ref: string | null;
  evidence_ids: string[];
  source_topic_item_id: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  content_count: number;
}

export interface ContentPlanListPayload {
  items: ContentPlan[];
  total: number;
}

export interface GrowthContent {
  id: string;
  title: string;
  slug: string | null;
  excerpt: string | null;
  content: string | null;
  meta_title: string | null;
  meta_description: string | null;
  keywords: string[];
  outline: Record<string, unknown> | null;
  schema_json: Record<string, unknown> | null;
  geo_version: string | null;
  ai_metadata: Record<string, unknown> | null;
  evidence_refs: string[];
  plan_id: string | null;
  plan_title?: string | null;
  status: string;
  generated_by: string;
  created_at: string;
  updated_at: string;
}

export interface GrowthContentListPayload {
  items: GrowthContent[];
  total: number;
}

export interface GrowthContentStatsPayload {
  total: number;
  draft: number;
  ready: number;
  published: number;
  ai: number;
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/$/, "");
}

function getPythonServiceBaseUrl(): string {
  return getApiBaseUrl() || 'http://127.0.0.1:18900';
}

function getGrowthApiUrl(path: string): string {
  return `${getPythonServiceBaseUrl()}/api/growth/${path}`;
}

async function readGrowthApiError(response: Response): Promise<{ message: string; code: string | null; detail: unknown }> {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const payload = await response.json().catch(() => null) as {
      detail?: string | { code?: string; message?: string };
      error?: string;
      message?: string;
    } | null;
    const detail = payload?.detail;
    if (detail && typeof detail === "object") {
      const message = typeof detail.message === "string" ? detail.message : `Growth API error: ${response.status}`;
      const code = typeof detail.code === "string" ? detail.code : null;
      return { message, code, detail };
    }
    const message = (typeof detail === "string" ? detail : null) || payload?.error || payload?.message;
    if (message) {
      return { message, code: null, detail: payload };
    }
  }
  const text = await response.text().catch(() => "");
  return { message: text || `Growth API error: ${response.status}`, code: null, detail: text };
}

async function requestGrowth<T>(path: string, init?: RequestInit, timeoutMs = GROWTH_API_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(getGrowthApiUrl(path), {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
      cache: init?.cache ?? "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new GrowthApiError("增长系统服务响应超时，请稍后重试", {
        status: 408,
        code: "GROWTH_API_TIMEOUT",
        detail: { path, timeoutMs },
      });
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const error = await readGrowthApiError(response);
    throw new GrowthApiError(error.message, { status: response.status, code: error.code, detail: error.detail });
  }

  return response.json() as Promise<T>;
}

export function getTopicCluster() {
  return requestGrowth<TopicClusterPayload>("topics");
}

export function saveTopicCluster(input: { content: TopicClusterPayload["content"]; source_meta?: Record<string, unknown> | null }) {
  return requestGrowth<TopicClusterPayload>("topics", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export interface TopicSyncStartPayload extends TopicClusterPayload {
  accepted?: boolean;
  queuedAt?: string | null;
  taskId?: string | null;
  requestId?: string | null;
}

export function getGrowthTopicSyncStreamUrl(profileKey = "default") {
  return `${getPythonServiceBaseUrl()}/api/growth/topics/sync-status/stream?profileKey=${encodeURIComponent(profileKey)}`;
}

export function getTopicSyncStatus(profileKey = "default") {
  return requestGrowth<TopicSyncStatus>(
    `topics/sync-status?profileKey=${encodeURIComponent(profileKey)}`,
    undefined,
    5000
  );
}

const GROWTH_TOPIC_SYNC_ENQUEUE_TIMEOUT_MS = 30000;

export function syncTopicClusterFromKnowledge(input?: { focus_segment?: string; evidence_ids?: string[] }) {
  return requestGrowth<TopicSyncStartPayload>(
    "topics/sync-from-knowledge",
    {
      method: "POST",
      keepalive: true,
      body: JSON.stringify({
        focus_segment: input?.focus_segment ?? null,
        evidence_ids: input?.evidence_ids ?? [],
      }),
    },
    GROWTH_TOPIC_SYNC_ENQUEUE_TIMEOUT_MS
  );
}

export interface ContentMapItem {
  type?: string;
  title: string;
  briefGoal?: string;
  funnel?: string;
  intent?: string;
  mustUseEvidenceIds?: string[];
  targetQuestion?: string;
  targetRole?: string;
  targetPersonaTitle?: string;
  targetPersonaName?: string;
  icpCoverageFill?: boolean;
  pillar?: string;
  clusterIndex?: number;
  itemIndex?: number;
}

export function generateContentPlan(input: { persona_ref: string; topic_item_id: string }) {
  return requestGrowth<ContentPlan>(
    "plans/generate",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    GROWTH_SYNC_TIMEOUT_MS
  );
}

export function listContentPlans(input?: { status?: string; search?: string }) {
  const query = new URLSearchParams();
  if (input?.status) query.set("status", input.status);
  if (input?.search) query.set("search", input.search);
  const suffix = query.toString();
  return requestGrowth<ContentPlanListPayload>(`plans${suffix ? `?${suffix}` : ""}`);
}

export function createContentPlan(input: {
  title: string;
  target_keywords?: string[];
  intent?: string;
  cta?: string | null;
  notes?: string | null;
  target_persona_ref?: string | null;
  evidence_ids?: string[];
  status?: string;
}) {
  return requestGrowth<ContentPlan>("plans", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateContentPlan(
  planId: string,
  input: Partial<{
    title: string;
    target_keywords: string[];
    intent: string;
    cta: string | null;
    notes: string | null;
    target_persona_ref: string | null;
    evidence_ids: string[];
    status: string;
  }>
) {
  return requestGrowth<ContentPlan>(`plans/${planId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteContentPlan(planId: string) {
  return requestGrowth<{ ok: boolean }>(`plans/${planId}`, { method: "DELETE" });
}

export function getContentPlan(planId: string) {
  return requestGrowth<ContentPlan>(`plans/${planId}`);
}

export function listGrowthContents(input?: {
  status?: string;
  search?: string;
  limit?: number;
  offset?: number;
  sort?: "created_at" | "updated_at";
}) {
  const query = new URLSearchParams();
  if (input?.status) query.set("status", input.status);
  if (input?.search) query.set("search", input.search);
  if (input?.limit != null) query.set("limit", String(input.limit));
  if (input?.offset != null) query.set("offset", String(input.offset));
  if (input?.sort) query.set("sort", input.sort);
  const suffix = query.toString();
  return requestGrowth<GrowthContentListPayload>(`contents${suffix ? `?${suffix}` : ""}`);
}

export function getGrowthContentStats() {
  return requestGrowth<GrowthContentStatsPayload>("contents/stats");
}

export function bulkDeleteGrowthContents(ids: string[]) {
  return requestGrowth<{ ok: boolean; deleted: number }>("contents/bulk-delete", {
    method: "POST",
    body: JSON.stringify({ ids }),
  });
}

export function getGrowthContent(contentId: string) {
  return requestGrowth<GrowthContent>(`contents/${contentId}`);
}

export function createGrowthContent(input: {
  title: string;
  content?: string | null;
  status?: string;
  plan_id?: string | null;
}) {
  return requestGrowth<GrowthContent>("contents", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateGrowthContent(
  contentId: string,
  input: Partial<{
    title: string;
    slug: string | null;
    content: string | null;
    excerpt: string | null;
    meta_title: string | null;
    meta_description: string | null;
    keywords: string[];
    geo_version: string | null;
    schema_json: Record<string, unknown> | null;
    status: string;
  }>
) {
  return requestGrowth<GrowthContent>(`contents/${contentId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteGrowthContent(contentId: string) {
  return requestGrowth<{ ok: boolean }>(`contents/${contentId}`, { method: "DELETE" });
}

export function generateContentFromPlan(planId: string) {
  return requestGrowth<GrowthContent>(
    `contents/generate-from-plan/${planId}`,
    { method: "POST" },
    GROWTH_SYNC_TIMEOUT_MS
  );
}

export interface SeoScorePayload {
  seo_score: number;
  aeo_score: number;
  checks: Array<{
    key: string;
    label: string;
    passed: boolean;
    score: number;
    earned: number;
    detail: string;
  }>;
  word_count: number;
}

export function getGrowthContentSeoScore(contentId: string) {
  return requestGrowth<SeoScorePayload>(`contents/${contentId}/seo-score`);
}

export function optimizeGrowthContentGeo(contentId: string) {
  return requestGrowth<GrowthContent>(
    `contents/${contentId}/optimize-geo`,
    { method: "POST" },
    GROWTH_SYNC_TIMEOUT_MS
  );
}

export function optimizeGrowthContentSeoMeta(contentId: string) {
  return requestGrowth<GrowthContent>(
    `contents/${contentId}/optimize-seo-meta`,
    { method: "POST" },
    GROWTH_SYNC_TIMEOUT_MS
  );
}
