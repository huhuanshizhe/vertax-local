import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { badGateway, badRequest, notFound, serviceUnavailable } from '../common/errors.js';
import { nowIso, parseJson, toJson } from '../common/json.js';
import { getDb, schema } from '../db/index.js';
import { JobsService } from '../queue/jobs.service.js';
import { JOB_NAMES } from '../queue/queue.constants.js';
import {
  generateContentFieldsFromPlan,
  optimizeGeoText,
  optimizeSeoMetaFields,
} from './content-generate.js';
import { generatePlanFromPersona, generatePlanFromSelection } from './plan-generate.js';
import { scoreSeo } from './seo-scoring.js';
import { syncTopicClusterFromKnowledge } from './topic-sync.js';

const PROFILE_KEY = 'default';
const SYNC_STATUS_TTL_MS = 15 * 60 * 1000;
const DEFAULT_TOPIC_CONTENT = {
  topicCluster: {
    name: '',
    customerUnderstanding: [],
    buyerUnderstanding: [],
    questionDirections: [],
    publishingDirections: [],
    clusters: [],
  },
  openQuestions: [],
  confidence: null,
  evidenceIds: [],
  lastSyncedAt: null,
};

type TopicSyncState = {
  isSyncing: boolean;
  startedAt: string | null;
  expiresAt: string | null;
  error: string | null;
  taskId: string | null;
  requestId: string | null;
};

function syncStatusConfigKey(profileKey: string) {
  return `growth.topic_sync.${profileKey || PROFILE_KEY}`;
}

@Injectable()
export class GrowthService {
  private readonly logger = new Logger(GrowthService.name);

  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

  private readPersistedSync(profileKey = PROFILE_KEY): TopicSyncState {
    const row = getDb()
      .select()
      .from(schema.appConfig)
      .where(eq(schema.appConfig.key, syncStatusConfigKey(profileKey)))
      .get();
    const raw = parseJson<Partial<TopicSyncState>>(row?.value, {});
    const startedAt = typeof raw.startedAt === 'string' ? raw.startedAt : null;
    const expiresAt = typeof raw.expiresAt === 'string' ? raw.expiresAt : null;
    let isSyncing = Boolean(raw.isSyncing);
    if (isSyncing && expiresAt) {
      const expMs = Date.parse(expiresAt);
      if (Number.isFinite(expMs) && Date.now() > expMs) {
        isSyncing = false;
      }
    }
    return {
      isSyncing,
      startedAt,
      expiresAt,
      error: typeof raw.error === 'string' ? raw.error : null,
      taskId: typeof raw.taskId === 'string' ? raw.taskId : null,
      requestId: typeof raw.requestId === 'string' ? raw.requestId : null,
    };
  }

  private writePersistedSync(profileKey: string, state: TopicSyncState) {
    const key = syncStatusConfigKey(profileKey);
    const db = getDb();
    const now = nowIso();
    const value = toJson(state);
    const existing = db.select().from(schema.appConfig).where(eq(schema.appConfig.key, key)).get();
    if (existing) {
      db.update(schema.appConfig)
        .set({ value, updatedAt: now })
        .where(eq(schema.appConfig.key, key))
        .run();
    } else {
      db.insert(schema.appConfig).values({ key, value, updatedAt: now }).run();
    }
  }

  private syncStatus(profileKey = PROFILE_KEY): TopicSyncState {
    const s = this.readPersistedSync(profileKey);
    // 过期仍标记进行中 → 落库纠正，避免 worker 崩溃后永久卡住
    if (s.isSyncing && s.expiresAt) {
      const expMs = Date.parse(s.expiresAt);
      if (Number.isFinite(expMs) && Date.now() > expMs) {
        const cleared: TopicSyncState = {
          ...s,
          isSyncing: false,
          expiresAt: null,
          error: s.error || '主题生成超时，请重试',
        };
        this.writePersistedSync(profileKey, cleared);
        return cleared;
      }
    }
    return s;
  }

  private ensureTopicCluster() {
    const db = getDb();
    let row = db.select().from(schema.growthTopicClusters).where(eq(schema.growthTopicClusters.profileKey, PROFILE_KEY)).get();
    if (!row) {
      const id = randomUUID().replace(/-/g, '').slice(0, 32);
      const now = nowIso();
      db.insert(schema.growthTopicClusters)
        .values({
          id,
          profileKey: PROFILE_KEY,
          content: toJson(DEFAULT_TOPIC_CONTENT),
          sourceMeta: null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      row = db.select().from(schema.growthTopicClusters).where(eq(schema.growthTopicClusters.id, id)).get()!;
    }
    return row;
  }

  private mapTopic(row: typeof schema.growthTopicClusters.$inferSelect) {
    return {
      id: row.id,
      profile_key: row.profileKey,
      content: parseJson(row.content, DEFAULT_TOPIC_CONTENT),
      source_meta: parseJson(row.sourceMeta, null),
      created_at: row.createdAt,
      updated_at: row.updatedAt,
      syncStatus: this.syncStatus(row.profileKey),
    };
  }

  getTopics() {
    return this.mapTopic(this.ensureTopicCluster());
  }

  getSyncStatus(profileKey?: string) {
    return this.syncStatus(profileKey || PROFILE_KEY);
  }

  /**
   * SSE：持续推送 { type, profileKey, syncStatus }。
   * 状态落库，API 与 BullMQ worker 进程可见。连接由客户端关闭；勿过早 end（EventSource 会疯狂重连）。
   */
  streamSyncStatus(profileKey: string | undefined, res: Response) {
    const key = profileKey || PROFILE_KEY;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let lastSyncing: boolean | null = null;
    const write = (type: string, syncStatus: TopicSyncState) => {
      res.write(`data: ${JSON.stringify({ type, profileKey: key, syncStatus })}\n\n`);
    };

    const tick = () => {
      const syncStatus = this.syncStatus(key);
      if (lastSyncing === true && !syncStatus.isSyncing) {
        write(syncStatus.error ? 'failed' : 'completed', syncStatus);
      } else if (syncStatus.isSyncing) {
        write('progress', syncStatus);
      } else if (lastSyncing === null) {
        write('idle', syncStatus);
      } else {
        write('heartbeat', syncStatus);
      }
      lastSyncing = syncStatus.isSyncing;
    };

    try {
      tick();
    } catch (err) {
      this.logger.warn(
        `topic sync SSE first tick failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      res.end();
      return;
    }

    const timer = setInterval(() => {
      try {
        tick();
      } catch (err) {
        clearInterval(timer);
        this.logger.warn(
          `topic sync SSE tick failed: ${err instanceof Error ? err.message : String(err)}`,
        );
        res.end();
      }
    }, 2000);

    res.on('close', () => clearInterval(timer));
  }

  saveTopics(body: { content: Record<string, unknown>; source_meta?: Record<string, unknown> | null }) {
    if (!body.content) badRequest('content 不能为空');
    const row = this.ensureTopicCluster();
    const now = nowIso();
    getDb()
      .update(schema.growthTopicClusters)
      .set({
        content: toJson(body.content),
        sourceMeta: body.source_meta != null ? toJson(body.source_meta) : row.sourceMeta,
        updatedAt: now,
      })
      .where(eq(schema.growthTopicClusters.id, row.id))
      .run();
    return this.getTopics();
  }

  async syncFromKnowledge(body: {
    profileKey?: string;
    force?: boolean;
    focus_segment?: string | null;
    focusSegment?: string | null;
    evidence_ids?: string[];
    evidenceIds?: string[];
  }) {
    const key = body.profileKey || PROFILE_KEY;
    const state = this.syncStatus(key);
    if (state.isSyncing && !body.force) badRequest('主题同步正在进行中');
    const focusSegment = body.focusSegment ?? body.focus_segment ?? null;
    const evidenceIds = body.evidenceIds ?? body.evidence_ids;
    const { id: taskId } = await this.jobs.enqueue(
      JOB_NAMES.GROWTH_SYNC_TOPICS,
      { profileKey: key, focusSegment, evidenceIds },
      // 固定 jobId 会在上次任务未清理时入队失败；每次用唯一 id
      { jobId: `growth-sync-${key}-${Date.now()}` },
    );
    const startedAt = nowIso();
    const expiresAt = new Date(Date.now() + SYNC_STATUS_TTL_MS).toISOString();
    this.writePersistedSync(key, {
      isSyncing: true,
      startedAt,
      expiresAt,
      error: null,
      taskId: String(taskId),
      requestId: String(taskId),
    });
    const topic = this.getTopics();
    return { ...topic, accepted: true, queuedAt: startedAt, taskId, requestId: taskId };
  }

  async handleSyncJob(
    profileKey: string,
    opts?: { focusSegment?: string | null; evidenceIds?: string[] },
  ) {
    const key = profileKey || PROFILE_KEY;
    const prev = this.readPersistedSync(key);
    // worker 进程入口：确保落库为进行中（API 入队已写过；兜底）
    if (!prev.isSyncing) {
      const startedAt = nowIso();
      this.writePersistedSync(key, {
        isSyncing: true,
        startedAt,
        expiresAt: new Date(Date.now() + SYNC_STATUS_TTL_MS).toISOString(),
        error: null,
        taskId: prev.taskId,
        requestId: prev.requestId,
      });
    }
    try {
      const payload = await syncTopicClusterFromKnowledge({
        focusSegment: opts?.focusSegment,
        evidenceIds: opts?.evidenceIds,
      });
      const row = this.ensureTopicCluster();
      getDb()
        .update(schema.growthTopicClusters)
        .set({
          content: toJson(payload.content),
          sourceMeta: toJson(payload.source_meta),
          updatedAt: nowIso(),
        })
        .where(eq(schema.growthTopicClusters.id, row.id))
        .run();
      this.writePersistedSync(key, {
        isSyncing: false,
        startedAt: prev.startedAt,
        expiresAt: null,
        error: null,
        taskId: prev.taskId,
        requestId: prev.requestId,
      });
      return { success: true, profileKey: key, evidenceCount: payload.source_meta.evidenceCount };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`growth topic sync failed: ${message}`);
      this.writePersistedSync(key, {
        isSyncing: false,
        startedAt: prev.startedAt,
        expiresAt: null,
        error: message,
        taskId: prev.taskId,
        requestId: prev.requestId,
      });
      throw err;
    }
  }

  listPlans(query: { status?: string; limit?: number }) {
    const db = getDb();
    const conds = [isNull(schema.contentPlans.deletedAt)];
    if (query.status) conds.push(eq(schema.contentPlans.status, query.status));
    const rows = db
      .select()
      .from(schema.contentPlans)
      .where(and(...conds))
      .orderBy(desc(schema.contentPlans.updatedAt))
      .limit(query.limit || 100)
      .all();

    const counts = new Map<string, number>();
    if (rows.length) {
      const countRows = db
        .select({
          planId: schema.growthContents.planId,
          c: sql<number>`count(*)`,
        })
        .from(schema.growthContents)
        .where(and(isNull(schema.growthContents.deletedAt), sql`${schema.growthContents.planId} is not null`))
        .groupBy(schema.growthContents.planId)
        .all();
      for (const row of countRows) {
        if (row.planId) counts.set(row.planId, Number(row.c) || 0);
      }
    }

    return {
      items: rows.map((p) => this.mapPlan(p, counts.get(p.id) || 0)),
      total: rows.length,
    };
  }

  private mapPlan(p: typeof schema.contentPlans.$inferSelect, contentCount = 0) {
    return {
      id: p.id,
      title: p.title,
      target_keywords: parseJson(p.targetKeywords, []),
      intent: p.intent,
      cta: p.cta,
      notes: p.notes,
      target_persona_ref: p.targetPersonaRef,
      evidence_ids: parseJson(p.evidenceIds, []),
      source_topic_item_id: p.sourceTopicItemId,
      status: p.status,
      created_at: p.createdAt,
      updated_at: p.updatedAt,
      content_count: contentCount,
    };
  }

  getPlan(planId: string) {
    const p = getDb().select().from(schema.contentPlans).where(eq(schema.contentPlans.id, planId)).get();
    if (!p || p.deletedAt) notFound('内容规划不存在');
    const count =
      getDb()
        .select({ c: sql<number>`count(*)` })
        .from(schema.growthContents)
        .where(and(eq(schema.growthContents.planId, planId), isNull(schema.growthContents.deletedAt)))
        .get()?.c ?? 0;
    return this.mapPlan(p, Number(count));
  }

  createPlan(body: Record<string, unknown>) {
    const title = String(body.title || '').trim();
    if (!title) badRequest('标题不能为空');
    const id = randomUUID().replace(/-/g, '').slice(0, 32);
    const now = nowIso();
    getDb()
      .insert(schema.contentPlans)
      .values({
        id,
        title,
        targetKeywords: toJson(body.target_keywords ?? []),
        intent: String(body.intent || 'informational'),
        cta: (body.cta as string) || null,
        notes: (body.notes as string) || null,
        targetPersonaRef: (body.target_persona_ref as string) || null,
        evidenceIds: toJson(body.evidence_ids ?? []),
        sourceTopicItemId: (body.source_topic_item_id as string) || null,
        status: String(body.status || 'draft'),
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.getPlan(id);
  }

  patchPlan(planId: string, body: Record<string, unknown>) {
    const p = getDb().select().from(schema.contentPlans).where(eq(schema.contentPlans.id, planId)).get();
    if (!p || p.deletedAt) notFound('内容规划不存在');
    getDb()
      .update(schema.contentPlans)
      .set({
        title: body.title != null ? String(body.title) : p.title,
        targetKeywords: body.target_keywords != null ? toJson(body.target_keywords) : p.targetKeywords,
        intent: body.intent != null ? String(body.intent) : p.intent,
        cta: body.cta != null ? String(body.cta) : p.cta,
        notes: body.notes != null ? String(body.notes) : p.notes,
        targetPersonaRef:
          body.target_persona_ref != null ? String(body.target_persona_ref) : p.targetPersonaRef,
        evidenceIds: body.evidence_ids != null ? toJson(body.evidence_ids) : p.evidenceIds,
        status: body.status != null ? String(body.status) : p.status,
        updatedAt: nowIso(),
      })
      .where(eq(schema.contentPlans.id, planId))
      .run();
    return this.getPlan(planId);
  }

  deletePlan(planId: string) {
    getDb()
      .update(schema.contentPlans)
      .set({ deletedAt: nowIso(), updatedAt: nowIso() })
      .where(eq(schema.contentPlans.id, planId))
      .run();
    return { deleted: true };
  }

  private mapPlanGenerateError(err: unknown): never {
    const message = err instanceof Error ? err.message : String(err);
    if (/未配置 OPENAI_API_KEY|LLM API key/i.test(message)) {
      serviceUnavailable(message);
    }
    if (/invalid JSON|JSON/i.test(message) && /llm|parse|schema/i.test(message)) {
      badGateway('LLM returned invalid JSON');
    }
    badRequest(message);
  }

  async generatePlan(body: Record<string, unknown>) {
    try {
      const fields = await generatePlanFromSelection({
        persona_ref: String(body.persona_ref || ''),
        topic_item_id: String(body.topic_item_id || ''),
      });
      return this.createPlan(fields);
    } catch (err) {
      this.mapPlanGenerateError(err);
    }
  }

  async planFromPersona(body: Record<string, unknown>) {
    try {
      const fields = await generatePlanFromPersona(String(body.persona_ref || ''));
      return this.createPlan(fields);
    } catch (err) {
      this.mapPlanGenerateError(err);
    }
  }

  contentStats() {
    const db = getDb();
    const base = isNull(schema.growthContents.deletedAt);
    const countByStatus = (status: string) =>
      Number(
        db
          .select({ c: sql<number>`count(*)` })
          .from(schema.growthContents)
          .where(and(base, eq(schema.growthContents.status, status)))
          .get()?.c ?? 0,
      );
    const draft = countByStatus('draft');
    const ready = countByStatus('ready');
    const published = countByStatus('published');
    const ai = Number(
      db
        .select({ c: sql<number>`count(*)` })
        .from(schema.growthContents)
        .where(and(base, eq(schema.growthContents.generatedBy, 'ai')))
        .get()?.c ?? 0,
    );
    return {
      total: draft + ready + published,
      draft,
      ready,
      published,
      ai,
    };
  }

  listContents(query: { status?: string; plan_id?: string; limit?: number }) {
    const db = getDb();
    const conds = [isNull(schema.growthContents.deletedAt)];
    if (query.status) conds.push(eq(schema.growthContents.status, query.status));
    if (query.plan_id) conds.push(eq(schema.growthContents.planId, query.plan_id));
    const rows = db
      .select()
      .from(schema.growthContents)
      .where(and(...conds))
      .orderBy(desc(schema.growthContents.updatedAt))
      .limit(query.limit || 100)
      .all();
    return { items: rows.map((c) => this.mapContent(c)), total: rows.length };
  }

  private mapContent(c: typeof schema.growthContents.$inferSelect) {
    return {
      id: c.id,
      title: c.title,
      slug: c.slug,
      excerpt: c.excerpt,
      content: c.content,
      meta_title: c.metaTitle,
      meta_description: c.metaDescription,
      keywords: parseJson(c.keywords, []),
      outline: parseJson(c.outline, null),
      schema_json: parseJson(c.schemaJson, null),
      geo_version: c.geoVersion,
      ai_metadata: parseJson(c.aiMetadata, null),
      evidence_refs: parseJson(c.evidenceRefs, []),
      plan_id: c.planId,
      status: c.status,
      generated_by: c.generatedBy,
      created_at: c.createdAt,
      updated_at: c.updatedAt,
    };
  }

  getContent(contentId: string) {
    const c = getDb().select().from(schema.growthContents).where(eq(schema.growthContents.id, contentId)).get();
    if (!c || c.deletedAt) notFound('内容不存在');
    return this.mapContent(c);
  }

  createContent(body: Record<string, unknown>) {
    const title = String(body.title || '').trim();
    if (!title) badRequest('标题不能为空');
    const id = randomUUID().replace(/-/g, '').slice(0, 32);
    const now = nowIso();
    getDb()
      .insert(schema.growthContents)
      .values({
        id,
        title,
        slug: (body.slug as string) || null,
        excerpt: (body.excerpt as string) || null,
        content: (body.content as string) || '',
        metaTitle: (body.meta_title as string) || null,
        metaDescription: (body.meta_description as string) || null,
        keywords: toJson(body.keywords ?? []),
        outline: body.outline != null ? toJson(body.outline) : null,
        schemaJson: body.schema_json != null ? toJson(body.schema_json) : null,
        geoVersion: (body.geo_version as string) || null,
        aiMetadata: body.ai_metadata != null ? toJson(body.ai_metadata) : null,
        evidenceRefs: toJson(body.evidence_refs ?? []),
        planId: (body.plan_id as string) || null,
        status: String(body.status || 'draft'),
        generatedBy: String(body.generated_by || 'manual'),
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.getContent(id);
  }

  patchContent(contentId: string, body: Record<string, unknown>) {
    const c = getDb().select().from(schema.growthContents).where(eq(schema.growthContents.id, contentId)).get();
    if (!c || c.deletedAt) notFound('内容不存在');
    getDb()
      .update(schema.growthContents)
      .set({
        title: body.title != null ? String(body.title) : c.title,
        content: body.content != null ? String(body.content) : c.content,
        status: body.status != null ? String(body.status) : c.status,
        metaTitle: body.meta_title != null ? String(body.meta_title) : c.metaTitle,
        metaDescription: body.meta_description != null ? String(body.meta_description) : c.metaDescription,
        updatedAt: nowIso(),
      })
      .where(eq(schema.growthContents.id, contentId))
      .run();
    return this.getContent(contentId);
  }

  deleteContent(contentId: string) {
    getDb()
      .update(schema.growthContents)
      .set({ deletedAt: nowIso(), updatedAt: nowIso() })
      .where(eq(schema.growthContents.id, contentId))
      .run();
    return { deleted: true };
  }

  bulkDeleteContents(body: { ids?: string[] }) {
    for (const id of body.ids || []) this.deleteContent(id);
    return { deleted: body.ids?.length || 0 };
  }

  private mapContentGenerateError(err: unknown): never {
    const message = err instanceof Error ? err.message : String(err);
    if (/plan not found|content not found/i.test(message)) notFound(message);
    if (/未配置 OPENAI_API_KEY|LLM API key/i.test(message)) serviceUnavailable(message);
    if (/ready status/i.test(message)) badRequest(message);
    if (/invalid JSON|JSON/i.test(message) && /llm|parse|schema/i.test(message)) {
      badGateway('LLM returned invalid JSON');
    }
    badRequest(message);
  }

  async generateFromPlan(planId: string) {
    try {
      const fields = await generateContentFieldsFromPlan(planId);
      return this.createContent(fields);
    } catch (err) {
      this.mapContentGenerateError(err);
    }
  }

  seoScore(contentId: string) {
    const c = this.getContent(contentId);
    return scoreSeo({
      meta_title: c.meta_title,
      meta_description: c.meta_description,
      content: c.content,
      keywords: Array.isArray(c.keywords) ? c.keywords.map(String) : [],
      schema_json: c.schema_json && typeof c.schema_json === 'object' ? (c.schema_json as Record<string, unknown>) : null,
      geo_version: c.geo_version,
    });
  }

  async optimizeGeo(contentId: string) {
    try {
      const c = this.getContent(contentId);
      if (!c.content?.trim()) badRequest('content not found or empty');
      const geoVersion = await optimizeGeoText(c.content);
      getDb()
        .update(schema.growthContents)
        .set({ geoVersion, updatedAt: nowIso() })
        .where(eq(schema.growthContents.id, contentId))
        .run();
      return this.getContent(contentId);
    } catch (err) {
      this.mapContentGenerateError(err);
    }
  }

  async optimizeSeoMeta(contentId: string) {
    try {
      const c = this.getContent(contentId);
      if (!c.content?.trim()) badRequest('content not found or empty');
      const keywords = Array.isArray(c.keywords) ? c.keywords.map(String) : [];
      const keyword = keywords[0] || c.title;
      const meta = await optimizeSeoMetaFields({
        keyword,
        meta_title: c.meta_title || '',
        meta_description: c.meta_description || '',
        article_excerpt: c.content.slice(0, 2000),
        fallback_keywords: keywords,
      });
      getDb()
        .update(schema.growthContents)
        .set({
          metaTitle: meta.meta_title,
          metaDescription: meta.meta_description,
          keywords: toJson(meta.keywords),
          updatedAt: nowIso(),
        })
        .where(eq(schema.growthContents.id, contentId))
        .run();
      return this.getContent(contentId);
    } catch (err) {
      this.mapContentGenerateError(err);
    }
  }
}
