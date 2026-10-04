import { Inject, Injectable, Logger } from '@nestjs/common';
import { asc, desc, eq, inArray, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { badRequest, conflict, notFound } from '../common/errors.js';
import { nowIso, parseJson, toJson } from '../common/json.js';
import { formatAppIso } from '../common/timeutil.js';
import { getDb, schema } from '../db/index.js';
import { JobsService } from '../queue/jobs.service.js';
import { JOB_NAMES } from '../queue/queue.constants.js';
import {
  analyzeProfile,
  batchMaterials,
  hasProfileContent,
  MAX_DOC_PER_GROUP,
  MAX_DOC_TEXT_CHARS,
  summarizeGroup,
  type ProfileAnalysis,
} from './profile-analyze.js';
import { listTargetRegionOptions } from './target-regions.js';

const PROFILE_KEY = 'default';
const EMPTY_JSON = '[]';
/** Align with Python `UPDATE_STATUS_TTL_SECONDS` (Redis TTL / expiresAt). */
const UPDATE_STATUS_TTL_MS = 600_000;

function formatVersionName(date = new Date()): string {
  return formatAppIso(date).replace(/[^0-9]/g, '').slice(0, 14);
}

/** 与 Python `_is_analyzable_document` 一致：parse_status == done 或 status == ready。 */
function analyzableDocumentWhere() {
  return or(eq(schema.kbDocuments.parseStatus, 'done'), eq(schema.kbDocuments.status, 'ready'));
}

function emptyProfileFields() {
  return {
    coreProducts: EMPTY_JSON,
    techAdvantages: EMPTY_JSON,
    scenarios: EMPTY_JSON,
    differentiators: EMPTY_JSON,
    targetIndustries: EMPTY_JSON,
    targetRegions: EMPTY_JSON,
    buyerPersonas: EMPTY_JSON,
    painPoints: EMPTY_JSON,
    buyingTriggers: EMPTY_JSON,
    analysisSource: EMPTY_JSON,
  };
}

@Injectable()
export class CompanyProfileService {
  private readonly logger = new Logger(CompanyProfileService.name);

  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

  private ensureProfile() {
    const db = getDb();
    let row = db.select().from(schema.companyProfile).where(eq(schema.companyProfile.profileKey, PROFILE_KEY)).get();
    if (!row) {
      const id = randomUUID().replace(/-/g, '').slice(0, 32);
      const now = nowIso();
      db.insert(schema.companyProfile)
        .values({
          id,
          profileKey: PROFILE_KEY,
          companyName: '',
          companyIntro: '',
          ...emptyProfileFields(),
          isAnalyzing: false,
          versionsInitialized: false,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      row = db.select().from(schema.companyProfile).where(eq(schema.companyProfile.id, id)).get()!;
    }
    return this.clearStaleAnalyzingLock(row);
  }

  /**
   * Python Redis update status expires after 600s; Nest persisted `is_analyzing` in SQLite
   * without TTL, so a crashed worker left the UI spinning forever.
   */
  private clearStaleAnalyzingLock(row: typeof schema.companyProfile.$inferSelect) {
    if (!row.isAnalyzing) return row;
    const startedMs = row.analyzingStartedAt ? Date.parse(row.analyzingStartedAt) : NaN;
    const ageMs = Number.isFinite(startedMs) ? Date.now() - startedMs : Number.POSITIVE_INFINITY;
    if (ageMs < UPDATE_STATUS_TTL_MS) return row;

    const error = '企业档案更新超时或中断，已自动恢复（可重新点击更新）';
    this.logger.warn(
      `clear stale company profile analyzing lock ageMs=${ageMs} startedAt=${row.analyzingStartedAt}`,
    );
    this.markUpdateFailed(row.id, error);
    return (
      getDb().select().from(schema.companyProfile).where(eq(schema.companyProfile.id, row.id)).get() ?? {
        ...row,
        isAnalyzing: false,
        analyzingStartedAt: null,
        analyzingError: error,
      }
    );
  }

  private mapProfile(row: typeof schema.companyProfile.$inferSelect) {
    return {
      id: row.id,
      profileKey: row.profileKey,
      companyName: row.companyName || '',
      companyIntro: row.companyIntro || '',
      coreProducts: parseJson(row.coreProducts, []),
      techAdvantages: parseJson(row.techAdvantages, []),
      scenarios: parseJson(row.scenarios, []),
      differentiators: parseJson(row.differentiators, []),
      targetIndustries: parseJson(row.targetIndustries, []),
      targetRegions: parseJson(row.targetRegions, []),
      buyerPersonas: parseJson(row.buyerPersonas, []),
      painPoints: parseJson(row.painPoints, []),
      buyingTriggers: parseJson(row.buyingTriggers, []),
      analysisSource: parseJson(row.analysisSource, []),
      aiModel: row.aiModel,
      rawAnalysis: row.rawAnalysis,
      lastAnalyzedAt: row.lastAnalyzedAt,
      isAnalyzing: row.isAnalyzing,
      analyzingStartedAt: row.analyzingStartedAt,
      analyzingError: row.analyzingError,
      currentVersionId: row.currentVersionId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  getCurrent() {
    return this.mapProfile(this.ensureProfile());
  }

  private updateStatusPayload(profile: ReturnType<CompanyProfileService['getCurrent']>) {
    const startedAt = profile.analyzingStartedAt ?? null;
    let expiresAt: string | null = null;
    if (profile.isAnalyzing && startedAt) {
      const startedMs = Date.parse(startedAt);
      if (Number.isFinite(startedMs)) {
        expiresAt = new Date(startedMs + UPDATE_STATUS_TTL_MS).toISOString();
      }
    }
    return {
      isAnalyzing: Boolean(profile.isAnalyzing),
      startedAt,
      expiresAt,
      error: profile.analyzingError ?? null,
      requestId: null as string | null,
      taskId: null as string | null,
    };
  }

  getBootstrap() {
    const profile = this.getCurrent();
    const db = getDb();
    const versions = db
      .select()
      .from(schema.companyProfileVersions)
      .where(eq(schema.companyProfileVersions.profileId, profile.id))
      .orderBy(desc(schema.companyProfileVersions.updatedAt))
      .all()
      .map((v) => ({
        id: v.id,
        versionName: v.versionName,
        status: v.status,
        source: v.source,
        changeNote: v.changeNote,
        content: parseJson(v.content, {}),
        createdAt: v.createdAt,
        updatedAt: v.updatedAt,
        isCurrent: v.id === profile.currentVersionId,
        isLatest: false,
      }));
    if (versions.length) {
      versions[0].isLatest = true;
    }
    const currentVersion = versions.find((v) => v.isCurrent) ?? null;
    const latestVersion = versions[0] ?? null;
    const contentFromProfile = {
      companyName: profile.companyName,
      companyIntro: profile.companyIntro,
      coreProducts: profile.coreProducts,
      techAdvantages: profile.techAdvantages,
      scenarios: profile.scenarios,
      differentiators: profile.differentiators,
      targetIndustries: profile.targetIndustries,
      targetRegions: profile.targetRegions,
      buyerPersonas: profile.buyerPersonas,
      painPoints: profile.painPoints,
      buyingTriggers: profile.buyingTriggers,
      lastAnalyzedAt: profile.lastAnalyzedAt,
      aiModel: profile.aiModel,
      analysisSource: profile.analysisSource,
    };
    // Match Python `_bootstrap_payload` keys expected by company.tsx
    return {
      currentProfile: profile,
      updateStatus: this.updateStatusPayload(profile),
      currentVersionId: profile.currentVersionId,
      currentVersion,
      latestVersion,
      versions,
      latestProfileContent: (latestVersion?.content as Record<string, unknown>) || contentFromProfile,
      currentProfileContent: (currentVersion?.content as Record<string, unknown>) || contentFromProfile,
      profile,
    };
  }

  listAnalyzableDocuments() {
    const rows = getDb()
      .select({
        id: schema.kbDocuments.id,
        title: schema.kbDocuments.title,
        status: schema.kbDocuments.status,
        parseStatus: schema.kbDocuments.parseStatus,
      })
      .from(schema.kbDocuments)
      .where(analyzableDocumentWhere())
      .orderBy(desc(schema.kbDocuments.updatedAt))
      .all();
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      parseStatus: r.parseStatus,
    }));
  }

  targetRegions() {
    return { regions: listTargetRegionOptions() };
  }

  async startUpdate(documentIds?: string[]) {
    const profile = this.ensureProfile();
    if (profile.isAnalyzing) conflict('档案正在分析中，请稍后再试');
    const now = nowIso();
    const requestId = randomUUID().replace(/-/g, '');
    getDb()
      .update(schema.companyProfile)
      .set({ isAnalyzing: true, analyzingStartedAt: now, analyzingError: null, updatedAt: now })
      .where(eq(schema.companyProfile.id, profile.id))
      .run();
    try {
      // Unique jobId: fixed `company-profile-default` blocked re-enqueue while a prior job lingered in Redis.
      const { id: taskId } = await this.jobs.enqueue(
        JOB_NAMES.COMPANY_PROFILE_UPDATE,
        { profileKey: PROFILE_KEY, documentIds: documentIds || [], requestId },
        { jobId: `company-profile-${PROFILE_KEY}-${requestId}` },
      );
      // Align with Python `start_update_profile`: return bootstrap + accepted so UI can refresh without a second fetch.
      const bootstrap = this.getBootstrap();
      return {
        ...bootstrap,
        accepted: true,
        taskId,
        requestId,
        profileKey: PROFILE_KEY,
        queuedAt: now,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.markUpdateFailed(profile.id, `入队失败：${message}`);
      throw err;
    }
  }

  private buildDocumentTexts(documentIds: string[]): { texts: string[]; usedDocIds: string[] } {
    const db = getDb();
    let documents = documentIds.length
      ? db.select().from(schema.kbDocuments).where(inArray(schema.kbDocuments.id, documentIds)).all()
      : db.select().from(schema.kbDocuments).where(analyzableDocumentWhere()).all();

    if (documentIds.length) {
      const order = new Map(documentIds.map((id, i) => [id, i]));
      documents = documents
        .filter((d) => d.parseStatus === 'done' || d.status === 'ready')
        .sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
    }

    const analyzableIds = documents.map((d) => d.id);
    const chunks = analyzableIds.length
      ? db
          .select()
          .from(schema.kbChunks)
          .where(inArray(schema.kbChunks.documentId, analyzableIds))
          .orderBy(asc(schema.kbChunks.chunkIndex))
          .all()
      : [];

    const chunkMap = new Map<string, string[]>();
    for (const chunk of chunks) {
      const list = chunkMap.get(chunk.documentId) || [];
      list.push(chunk.content);
      chunkMap.set(chunk.documentId, list);
    }

    const texts: string[] = [];
    const usedDocIds: string[] = [];
    for (const doc of documents) {
      let parts = chunkMap.get(doc.id) || [];
      if (!parts.length && doc.contentText) parts = [doc.contentText];
      if (!parts.length) continue;
      const truncated = parts.join('\n\n').slice(0, MAX_DOC_TEXT_CHARS);
      if (truncated.trim().length < 10) continue;
      const fileTitle = doc.fileName || doc.title || doc.id;
      const summaryText = (doc.summaryContent || '').trim();
      const docBlock = summaryText
        ? `## ${fileTitle}\n\n### 文档摘要\n${summaryText}\n\n### 文档片段\n${truncated}`
        : `## ${fileTitle}\n\n${truncated}`;
      texts.push(docBlock);
      usedDocIds.push(doc.id);
    }
    return { texts, usedDocIds };
  }

  private applyContentToProfile(
    profileId: string,
    content: ProfileAnalysis & {
      lastAnalyzedAt?: string | null;
      aiModel?: string | null;
      analysisSource?: string[];
      rawAnalysis?: string | null;
      currentVersionId?: string | null;
      versionsInitialized?: boolean;
    },
  ) {
    const now = nowIso();
    const patch: Partial<typeof schema.companyProfile.$inferInsert> = {
      companyName: content.companyName || '',
      companyIntro: content.companyIntro || '',
      coreProducts: toJson(content.coreProducts),
      techAdvantages: toJson(content.techAdvantages),
      scenarios: toJson(content.scenarios),
      differentiators: toJson(content.differentiators),
      targetIndustries: toJson(content.targetIndustries),
      targetRegions: toJson(content.targetRegions),
      buyerPersonas: toJson(content.buyerPersonas),
      painPoints: toJson(content.painPoints),
      buyingTriggers: toJson(content.buyingTriggers),
      analysisSource: toJson(content.analysisSource || []),
      aiModel: content.aiModel ?? null,
      lastAnalyzedAt: content.lastAnalyzedAt ?? now,
      versionsInitialized: content.versionsInitialized ?? true,
      isAnalyzing: false,
      analyzingStartedAt: null,
      analyzingError: null,
      updatedAt: now,
    };
    if (content.rawAnalysis !== undefined) patch.rawAnalysis = content.rawAnalysis;
    if (content.currentVersionId !== undefined) patch.currentVersionId = content.currentVersionId;
    getDb().update(schema.companyProfile).set(patch).where(eq(schema.companyProfile.id, profileId)).run();
  }

  private markUpdateFailed(profileId: string, error: string) {
    getDb()
      .update(schema.companyProfile)
      .set({
        isAnalyzing: false,
        analyzingStartedAt: null,
        analyzingError: error,
        updatedAt: nowIso(),
      })
      .where(eq(schema.companyProfile.id, profileId))
      .run();
  }

  async handleUpdateJob(documentIds: string[]) {
    const profile = this.ensureProfile();
    try {
      const { texts, usedDocIds } = this.buildDocumentTexts(documentIds || []);
      if (!texts.length) {
        throw new Error('知识库中没有可用于分析的资料，请先上传并解析文档');
      }

      let materials = texts;
      if (texts.length > MAX_DOC_PER_GROUP) {
        const groups = batchMaterials(texts, MAX_DOC_PER_GROUP);
        const summaries: string[] = [];
        for (let i = 0; i < groups.length; i++) {
          const summary = await summarizeGroup(groups[i]);
          summaries.push(`## 第${i + 1}组摘要\n\n${summary}`);
        }
        materials = summaries;
      }

      const { analysis, model, rawText } = await analyzeProfile(materials);
      const now = nowIso();
      const content = {
        ...analysis,
        lastAnalyzedAt: now,
        aiModel: model,
        analysisSource: usedDocIds,
      };

      const versionId = randomUUID().replace(/-/g, '').slice(0, 32);
      const versionName = formatVersionName();
      getDb()
        .insert(schema.companyProfileVersions)
        .values({
          id: versionId,
          profileId: profile.id,
          versionName,
          status: 'published',
          source: 'ai',
          changeNote: 'AI 更新企业档案',
          content: toJson(content),
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const profileContent = {
        companyName: profile.companyName,
        companyIntro: profile.companyIntro,
        coreProducts: parseJson(profile.coreProducts, []),
        techAdvantages: parseJson(profile.techAdvantages, []),
        scenarios: parseJson(profile.scenarios, []),
        differentiators: parseJson(profile.differentiators, []),
      };
      // Python: only auto-activate when no current version AND profile row empty.
      // Extra: if current version is a stub/empty (e.g. e2e `{"note":"from e2e"}`), treat as no current.
      let currentVersionHasContent = false;
      if (profile.currentVersionId) {
        const currentVersion = getDb()
          .select()
          .from(schema.companyProfileVersions)
          .where(eq(schema.companyProfileVersions.id, profile.currentVersionId))
          .get();
        currentVersionHasContent = hasProfileContent(
          parseJson<Record<string, unknown>>(currentVersion?.content ?? null, {}),
        );
      }
      const shouldActivate =
        (!profile.currentVersionId && !hasProfileContent(profileContent as Record<string, unknown>)) ||
        Boolean(profile.currentVersionId && !currentVersionHasContent);

      if (shouldActivate) {
        this.applyContentToProfile(profile.id, {
          ...content,
          rawAnalysis: rawText,
          currentVersionId: versionId,
          versionsInitialized: true,
        });
      } else {
        getDb()
          .update(schema.companyProfile)
          .set({
            isAnalyzing: false,
            analyzingStartedAt: null,
            analyzingError: null,
            lastAnalyzedAt: now,
            analysisSource: toJson(usedDocIds),
            aiModel: model,
            rawAnalysis: rawText,
            versionsInitialized: true,
            updatedAt: now,
          })
          .where(eq(schema.companyProfile.id, profile.id))
          .run();
      }

      this.logger.log(
        `company profile update done version=${versionName} docs=${usedDocIds.length} activated=${shouldActivate}`,
      );
      return {
        success: true,
        status: 'done',
        versionId,
        versionName,
        documentCount: usedDocIds.length,
        activated: shouldActivate,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`company profile update failed: ${message}`);
      this.markUpdateFailed(profile.id, message);
      throw err;
    }
  }

  saveVersion(body: { baseVersionId?: string; content?: Record<string, unknown>; changeNote?: string }) {
    const profile = this.ensureProfile();
    const id = randomUUID().replace(/-/g, '').slice(0, 32);
    const now = nowIso();
    const count = getDb().select().from(schema.companyProfileVersions).all().length;
    getDb()
      .insert(schema.companyProfileVersions)
      .values({
        id,
        profileId: profile.id,
        versionName: `v${count + 1}`,
        status: 'draft',
        source: body.baseVersionId ? 'branch' : 'manual',
        changeNote: body.changeNote || null,
        content: toJson(body.content || {}),
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return { id, versionName: `v${count + 1}` };
  }

  activateVersion(versionId: string, changeNote?: string) {
    const db = getDb();
    const version = db.select().from(schema.companyProfileVersions).where(eq(schema.companyProfileVersions.id, versionId)).get();
    if (!version) notFound('版本不存在');
    const content = parseJson<Record<string, unknown>>(version.content, {});
    const profile = this.ensureProfile();
    const now = nowIso();
    this.applyContentToProfile(profile.id, {
      companyName: typeof content.companyName === 'string' ? content.companyName : profile.companyName,
      companyIntro: typeof content.companyIntro === 'string' ? content.companyIntro : profile.companyIntro,
      coreProducts: Array.isArray(content.coreProducts) ? content.coreProducts : parseJson(profile.coreProducts, []),
      techAdvantages: Array.isArray(content.techAdvantages)
        ? content.techAdvantages
        : parseJson(profile.techAdvantages, []),
      scenarios: Array.isArray(content.scenarios) ? content.scenarios : parseJson(profile.scenarios, []),
      differentiators: Array.isArray(content.differentiators)
        ? content.differentiators
        : parseJson(profile.differentiators, []),
      targetIndustries: Array.isArray(content.targetIndustries)
        ? content.targetIndustries
        : parseJson(profile.targetIndustries, []),
      targetRegions: Array.isArray(content.targetRegions)
        ? (content.targetRegions as string[])
        : parseJson(profile.targetRegions, []),
      buyerPersonas: Array.isArray(content.buyerPersonas)
        ? content.buyerPersonas
        : parseJson(profile.buyerPersonas, []),
      painPoints: Array.isArray(content.painPoints) ? content.painPoints : parseJson(profile.painPoints, []),
      buyingTriggers: Array.isArray(content.buyingTriggers)
        ? content.buyingTriggers
        : parseJson(profile.buyingTriggers, []),
      lastAnalyzedAt:
        typeof content.lastAnalyzedAt === 'string' ? content.lastAnalyzedAt : profile.lastAnalyzedAt,
      aiModel: typeof content.aiModel === 'string' ? content.aiModel : profile.aiModel,
      analysisSource: Array.isArray(content.analysisSource)
        ? (content.analysisSource as string[])
        : parseJson(profile.analysisSource, []),
      currentVersionId: versionId,
      versionsInitialized: true,
    });
    db.update(schema.companyProfileVersions)
      .set({ status: 'active', changeNote: changeNote || version.changeNote, updatedAt: now })
      .where(eq(schema.companyProfileVersions.id, versionId))
      .run();
    return { activated: true, versionId };
  }

  deleteVersion(versionId: string) {
    const db = getDb();
    const version = db.select().from(schema.companyProfileVersions).where(eq(schema.companyProfileVersions.id, versionId)).get();
    if (!version) notFound('版本不存在');
    db.delete(schema.companyProfileVersions).where(eq(schema.companyProfileVersions.id, versionId)).run();
    return { deleted: true };
  }

  patchCurrent(body: Record<string, unknown>) {
    const profile = this.ensureProfile();
    const db = getDb();
    const patch: Partial<typeof schema.companyProfile.$inferInsert> = { updatedAt: nowIso() };
    const map: Record<string, keyof typeof patch> = {
      companyName: 'companyName',
      companyIntro: 'companyIntro',
    };
    for (const [k, col] of Object.entries(map)) {
      if (body[k] != null) (patch as Record<string, unknown>)[col] = body[k];
    }
    const jsonFields = [
      'coreProducts',
      'techAdvantages',
      'scenarios',
      'differentiators',
      'targetIndustries',
      'targetRegions',
      'buyerPersonas',
      'painPoints',
      'buyingTriggers',
    ] as const;
    for (const field of jsonFields) {
      if (body[field] != null) (patch as Record<string, unknown>)[field] = toJson(body[field]);
    }
    db.update(schema.companyProfile).set(patch).where(eq(schema.companyProfile.id, profile.id)).run();
    return this.getCurrent();
  }

  reset(body: { confirm?: boolean }) {
    if (!body.confirm) badRequest('confirm=true required');
    const profile = this.ensureProfile();
    const db = getDb();
    db.delete(schema.companyProfileVersions).where(eq(schema.companyProfileVersions.profileId, profile.id)).run();
    db.update(schema.companyProfile)
      .set({
        companyName: '',
        companyIntro: '',
        ...emptyProfileFields(),
        isAnalyzing: false,
        analyzingError: null,
        currentVersionId: null,
        updatedAt: nowIso(),
      })
      .where(eq(schema.companyProfile.id, profile.id))
      .run();
    return { reset: true };
  }

  getUpdateStatus(profileKey = PROFILE_KEY) {
    const key = profileKey || PROFILE_KEY;
    const profile =
      key === PROFILE_KEY
        ? this.getCurrent()
        : (() => {
            const row = getDb()
              .select()
              .from(schema.companyProfile)
              .where(eq(schema.companyProfile.profileKey, key))
              .get();
            return row ? this.mapProfile(this.clearStaleAnalyzingLock(row)) : null;
          })();
    return profile
      ? this.updateStatusPayload(profile)
      : {
          isAnalyzing: false,
          startedAt: null as string | null,
          expiresAt: null as string | null,
          error: null as string | null,
          requestId: null as string | null,
          taskId: null as string | null,
        };
  }

  /** SSE `data:` line for update-status stream. */
  buildUpdateEvent(profileKey: string, type: string) {
    const key = profileKey || PROFILE_KEY;
    const payload = {
      type,
      profileKey: key,
      updateStatus: this.getUpdateStatus(key),
    };
    return `data: ${JSON.stringify(payload)}\n\n`;
  }

  /** @deprecated use buildUpdateEvent + long-lived stream in controller */
  updateStatusStream(profileKey: string) {
    return this.buildUpdateEvent(profileKey, 'snapshot');
  }
}
