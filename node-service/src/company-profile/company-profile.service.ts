import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, inArray, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { badRequest, conflict, notFound } from '../common/errors.js';
import { nowIso, parseJson, toJson } from '../common/json.js';
import { getDb, schema } from '../db/index.js';
import { JobsService } from '../queue/jobs.service.js';
import { JOB_NAMES } from '../queue/queue.constants.js';

const PROFILE_KEY = 'default';
const EMPTY_JSON = '[]';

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
    return row;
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
    return {
      isAnalyzing: Boolean(profile.isAnalyzing),
      startedAt: profile.analyzingStartedAt ?? null,
      expiresAt: null as string | null,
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
    return {
      regions: [
        { code: 'CN', label: '中国' },
        { code: 'SEA', label: '东南亚' },
        { code: 'NA', label: '北美' },
        { code: 'EU', label: '欧洲' },
      ],
    };
  }

  async startUpdate(documentIds?: string[]) {
    const profile = this.ensureProfile();
    if (profile.isAnalyzing) conflict('档案正在分析中，请稍后再试');
    const now = nowIso();
    getDb()
      .update(schema.companyProfile)
      .set({ isAnalyzing: true, analyzingStartedAt: now, analyzingError: null, updatedAt: now })
      .where(eq(schema.companyProfile.id, profile.id))
      .run();
    const { id: taskId } = await this.jobs.enqueue(
      JOB_NAMES.COMPANY_PROFILE_UPDATE,
      { profileKey: PROFILE_KEY, documentIds: documentIds || [] },
      { jobId: `company-profile-${PROFILE_KEY}` },
    );
    return { accepted: true, taskId, profileKey: PROFILE_KEY };
  }

  async handleUpdateJob(documentIds: string[]) {
    const profile = this.ensureProfile();
    const db = getDb();
    let sourceDocs = documentIds;
    if (!sourceDocs.length) {
      sourceDocs = db
        .select({ id: schema.kbDocuments.id })
        .from(schema.kbDocuments)
        .where(analyzableDocumentWhere())
        .limit(5)
        .all()
        .map((r) => r.id);
    }
    const titles = sourceDocs.length
      ? db
          .select({ title: schema.kbDocuments.title })
          .from(schema.kbDocuments)
          .where(inArray(schema.kbDocuments.id, sourceDocs))
          .all()
          .map((r) => r.title)
      : [];
    const now = nowIso();
    db.update(schema.companyProfile)
      .set({
        isAnalyzing: false,
        analyzingStartedAt: null,
        analyzingError: null,
        lastAnalyzedAt: now,
        companyIntro: titles.length ? `基于 ${titles.length} 份资料自动摘要` : profile.companyIntro,
        analysisSource: toJson(sourceDocs),
        updatedAt: now,
      })
      .where(eq(schema.companyProfile.id, profile.id))
      .run();
    return { success: true, documentCount: sourceDocs.length };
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
    db.update(schema.companyProfile)
      .set({
        currentVersionId: versionId,
        companyName: String(content.companyName || profile.companyName || ''),
        companyIntro: String(content.companyIntro || profile.companyIntro || ''),
        coreProducts: toJson(content.coreProducts ?? parseJson(profile.coreProducts, [])),
        updatedAt: now,
      })
      .where(eq(schema.companyProfile.id, profile.id))
      .run();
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

  updateStatusStream(profileKey: string) {
    const key = profileKey || PROFILE_KEY;
    const row = getDb()
      .select()
      .from(schema.companyProfile)
      .where(eq(schema.companyProfile.profileKey, key))
      .get();
    const updateStatus = {
      isAnalyzing: Boolean(row?.isAnalyzing),
      startedAt: row?.analyzingStartedAt ?? null,
      expiresAt: null as string | null,
      error: row?.analyzingError ?? null,
      requestId: null as string | null,
      taskId: null as string | null,
    };
    // Match Python build_update_event(type=snapshot)
    const payload = {
      type: 'snapshot',
      profileKey: key,
      updateStatus,
    };
    return `data: ${JSON.stringify(payload)}\n\n`;
  }
}
