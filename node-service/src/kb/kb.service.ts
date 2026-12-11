import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { badRequest, notFound } from '../common/errors.js';
import { nowIso, parseJson, toJson } from '../common/json.js';
import { getDataDir } from '../common/paths.js';
import { getDb, getSqlite, schema } from '../db/index.js';
import { chatText } from '../agent/llm.js';
import { JobsService } from '../queue/jobs.service.js';
import { JOB_NAMES } from '../queue/queue.constants.js';
import { extractEvidencesForDocument } from './evidence-extractor.js';
import { mapChunk, mapDocument, mapEvidence, mapGroup } from './kb.mapper.js';
import { RagService } from './rag.service.js';
import { RemoteParserClient } from './remote-parser.client.js';
import {
  buildUrlHash,
  deriveTitleFromUrl,
  discoverPages,
  normalizeUrl,
} from './web-discover.js';

const DEFAULT_DOC_STATUS = {
  uploadStatus: 'ready',
  parseStatus: 'pending',
  summarizeStatus: 'pending',
  mergeStatus: 'pending',
  status: 'processing',
  progress: 0,
  evidenceStatus: 'untracked',
  chunkCount: 0,
  evidenceCount: 0,
};

@Injectable()
export class KbService {
  private readonly logger = new Logger(KbService.name);

  constructor(
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(RemoteParserClient) private readonly parser: RemoteParserClient,
    @Inject(RagService) private readonly rag: RagService,
  ) {}

  health() {
    return { status: 'ok', module: 'kb' };
  }

  headerStatus() {
    const sqlite = getSqlite();
    // Shape must match Python KBHeaderStatusResponse (steps + counts) — UI EngineHeader maps steps.
    const row = sqlite
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN COALESCE(is_duplicate_upload, 0) = 0 AND status != 'duplicate' THEN 1 ELSE 0 END) AS assets_total,
          SUM(CASE WHEN COALESCE(is_duplicate_upload, 0) = 0 AND status != 'duplicate'
            AND parse_status IN ('pending','uploaded') THEN 1 ELSE 0 END) AS assets_waiting,
          SUM(CASE WHEN COALESCE(is_duplicate_upload, 0) = 0 AND status != 'duplicate'
            AND (
              parse_status IN ('queued','processing')
              OR (parse_status = 'done' AND summarize_status IN ('pending','processing'))
            ) THEN 1 ELSE 0 END) AS assets_queued_or_processing,
          SUM(CASE WHEN COALESCE(is_duplicate_upload, 0) = 0 AND status != 'duplicate'
            AND (
              parse_status = 'processing'
              OR summarize_status = 'processing'
              OR merge_status = 'processing'
            ) THEN 1 ELSE 0 END) AS assets_actively_processing,
          SUM(CASE WHEN COALESCE(is_duplicate_upload, 0) = 0 AND status != 'duplicate'
            AND (status = 'ready' OR summarize_status = 'done') THEN 1 ELSE 0 END) AS assets_parsed_ready,
          SUM(CASE WHEN COALESCE(is_duplicate_upload, 0) = 0 AND status != 'duplicate'
            AND (status = 'failed' OR parse_status = 'failed' OR summarize_status = 'failed') THEN 1 ELSE 0 END) AS assets_parse_failed,
          SUM(CASE WHEN COALESCE(is_duplicate_upload, 0) = 0 AND status != 'duplicate'
            AND evidence_status = 'untracked' THEN 1 ELSE 0 END) AS evidence_untracked,
          SUM(CASE WHEN COALESCE(is_duplicate_upload, 0) = 0 AND status != 'duplicate'
            AND evidence_status = 'extracting' THEN 1 ELSE 0 END) AS evidence_extracting,
          SUM(CASE WHEN COALESCE(is_duplicate_upload, 0) = 0 AND status != 'duplicate'
            AND evidence_status IN ('queued','extracting') THEN 1 ELSE 0 END) AS evidence_queued_or_extracting,
          SUM(CASE WHEN COALESCE(is_duplicate_upload, 0) = 0 AND status != 'duplicate'
            AND evidence_status = 'ready' THEN 1 ELSE 0 END) AS evidence_ready,
          SUM(CASE WHEN COALESCE(is_duplicate_upload, 0) = 0 AND status != 'duplicate'
            AND evidence_status = 'failed' THEN 1 ELSE 0 END) AS evidence_failed,
          MAX(updated_at) AS last_doc_updated
        FROM kb_documents`,
      )
      .get() as Record<string, number | string | null>;

    const assetsTotal = Number(row.assets_total || 0);
    const assetsWaiting = Number(row.assets_waiting || 0);
    const assetsQueuedOrProcessing = Number(row.assets_queued_or_processing || 0);
    const assetsActivelyProcessing = Number(row.assets_actively_processing || 0);
    const assetsParsedReady = Number(row.assets_parsed_ready || 0);
    const assetsParseFailed = Number(row.assets_parse_failed || 0);
    const evidenceUntracked = Number(row.evidence_untracked || 0);
    const evidenceExtracting = Number(row.evidence_extracting || 0);
    const evidenceQueuedOrExtracting = Number(row.evidence_queued_or_extracting || 0);
    const evidenceReady = Number(row.evidence_ready || 0);
    const evidenceFailed = Number(row.evidence_failed || 0);

    let evidenceCount = 0;
    try {
      evidenceCount = Number(
        (sqlite.prepare(`SELECT COUNT(*) AS c FROM "Evidence" WHERE status = 'active'`).get() as { c: number })?.c || 0,
      );
    } catch {
      evidenceCount = 0;
    }

    const profile = getDb().select().from(schema.companyProfile).limit(1).get();
    const profileVersions = profile
      ? getDb()
          .select({ id: schema.companyProfileVersions.id })
          .from(schema.companyProfileVersions)
          .where(eq(schema.companyProfileVersions.profileId, profile.id))
          .all()
      : [];
    const profileCurrentVersionExists = Boolean(profile?.currentVersionId);
    const profileCurrentContentExists = Boolean(
      profile?.companyName ||
        profile?.companyIntro ||
        (profile?.coreProducts && profile.coreProducts !== '[]' && profile.coreProducts !== 'null'),
    );
    const profileCurrentAvailable = profileCurrentVersionExists || profileCurrentContentExists;
    const profileVersionHistoryCount = profileVersions.length;
    const profileIsAnalyzing = Boolean(profile?.isAnalyzing) && !profileCurrentAvailable;

    type StepStatus = 'DONE' | 'IN_PROGRESS' | 'BLOCKED';
    let step1: StepStatus = assetsTotal >= 1 ? 'DONE' : 'IN_PROGRESS';
    let step2: StepStatus;
    let step2Blocker: string | null = null;
    if (assetsTotal === 0 || assetsWaiting === assetsTotal) {
      step2 = 'BLOCKED';
      step2Blocker = '请先上传资料并开始解析';
    } else if (assetsParsedReady >= 1) {
      step2 = 'DONE';
    } else if (assetsQueuedOrProcessing >= 1) {
      step2 = 'IN_PROGRESS';
    } else {
      step2 = 'BLOCKED';
      step2Blocker = '解析失败，请重试或重新上传';
    }

    let step3: StepStatus;
    let step3Blocker: string | null = null;
    if (assetsTotal === 0 || evidenceUntracked === assetsTotal) {
      step3 = 'BLOCKED';
      step3Blocker = '请先完成资料解析并启动证据提取';
    } else if (evidenceReady >= 1) {
      step3 = 'DONE';
    } else if (evidenceQueuedOrExtracting >= 1) {
      step3 = 'IN_PROGRESS';
    } else {
      step3 = 'BLOCKED';
      step3Blocker = '证据提取失败，请重试';
    }

    let step4: StepStatus;
    let step4Blocker: string | null = null;
    if (profileCurrentAvailable) {
      step4 = 'DONE';
    } else if (profileIsAnalyzing) {
      step4 = 'IN_PROGRESS';
    } else {
      step4 = 'BLOCKED';
      step4Blocker = '请先生成企业档案';
    }

    const steps = [
      { key: 'upload', label: '上传资料', href: '/customer/knowledge/assets', status: step1, blocker: null as string | null },
      { key: 'parse', label: '解析入库', href: '/customer/knowledge/assets', status: step2, blocker: step2Blocker },
      { key: 'evidence', label: '抽取证据', href: '/customer/knowledge/evidence', status: step3, blocker: step3Blocker },
      { key: 'profile', label: '生成企业档案', href: '/customer/knowledge/company', status: step4, blocker: step4Blocker },
    ];

    let currentStep = 4;
    for (let i = 0; i < steps.length; i += 1) {
      if (steps[i].status !== 'DONE') {
        currentStep = i + 1;
        break;
      }
    }

    const lastUpdatedAt = (row.last_doc_updated as string | null) || profile?.updatedAt || null;

    return {
      steps,
      counts: {
        assetsTotal,
        assetsProcessing: assetsActivelyProcessing,
        assetsParsed: assetsParsedReady,
        assetsFailed: assetsParseFailed,
        evidenceCount,
        companyProfileExists: profileVersionHistoryCount > 0 || profileCurrentAvailable,
        companyProfileHasContent: profileCurrentAvailable,
        personasCount: 0,
        guidelinesCount: 0,
        lastUpdatedAt,
      },
      rawCounts: {
        assetsTotal,
        assetsWaiting,
        assetsQueuedOrProcessing,
        assetsParsedReady,
        assetsParseFailed,
        evidenceUntracked,
        evidenceExtracting,
        evidenceQueuedOrExtracting,
        evidenceReady,
        evidenceFailed,
        profileVersionHistoryCount,
        profileCurrentVersionExists,
        profileCurrentContentExists,
        profileIsAnalyzing,
      },
      currentStep,
    };
  }

  parserStats() {
    return this.parser.fetchStats();
  }

  listDocuments() {
    const rows = getDb().select().from(schema.kbDocuments).orderBy(desc(schema.kbDocuments.createdAt)).all();
    return rows.map(mapDocument);
  }

  getDocument(id: string) {
    const row = getDb().select().from(schema.kbDocuments).where(eq(schema.kbDocuments.id, id)).get();
    if (!row) notFound('资料不存在');
    return mapDocument(row);
  }

  createDocument(payload: Record<string, unknown>) {
    const title = String(payload.title || '').trim();
    if (!title) badRequest('标题不能为空');
    const now = nowIso();
    // Match Python uuid4() / PG UUID text form
    const id = randomUUID();
    const db = getDb();
    db.insert(schema.kbDocuments)
      .values({
        id,
        groupId: (payload.group_id as string) || null,
        groupType: (payload.group_type as string) || null,
        groupHash: (payload.group_hash as string) || null,
        title,
        fileName: (payload.file_name as string) || null,
        mimeType: (payload.mime_type as string) || null,
        fileSize: typeof payload.file_size === 'number' ? payload.file_size : null,
        ...DEFAULT_DOC_STATUS,
        isDuplicateUpload: Boolean(payload.is_duplicate_upload),
        duplicateOfDocumentId: (payload.duplicate_of_document_id as string) || null,
        sourceType: String(payload.source_type || 'file'),
        sourceUri: (payload.source_uri as string) || null,
        sourceMetadataJson: payload.source_metadata_json ? toJson(payload.source_metadata_json) : null,
        sourceFilePath: (payload.source_file_path as string) || null,
        sourceFileHash: (payload.file_hash as string) || null,
        contentText: (payload.content_text as string) || null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.getDocument(id);
  }

  listGroups() {
    const db = getDb();
    const groups = db.select().from(schema.kbGroups).orderBy(desc(schema.kbGroups.updatedAt)).all();
    return groups.map((g) => {
      const docs = db
        .select()
        .from(schema.kbDocuments)
        .where(eq(schema.kbDocuments.groupId, g.id))
        .orderBy(desc(schema.kbDocuments.createdAt))
        .all();
      const dup = docs.filter((d) => d.isDuplicateUpload).length;
      const rep = docs[0];
      return mapGroup(g, {
        duplicate_count: dup,
        representative_document_id: rep?.id ?? null,
        representative_file_name: rep?.fileName ?? null,
        representative_mime_type: rep?.mimeType ?? null,
        representative_file_size: rep?.fileSize ?? null,
      });
    });
  }

  getGroupDetail(groupId: string) {
    const db = getDb();
    const group = db.select().from(schema.kbGroups).where(eq(schema.kbGroups.id, groupId)).get();
    if (!group) notFound('分组不存在');
    const documents = db
      .select()
      .from(schema.kbDocuments)
      .where(eq(schema.kbDocuments.groupId, groupId))
      .orderBy(desc(schema.kbDocuments.createdAt))
      .all()
      .map(mapDocument);
    return { group: mapGroup(group), documents };
  }

  prepareUploadGroup(body: Record<string, unknown>) {
    const items = (body.items as unknown[]) || [];
    if (!items.length) badRequest('请至少选择一个文件');
    const now = nowIso();
    const groupId = randomUUID().replace(/-/g, '').slice(0, 32);
    const groupHash = createHash('sha256').update(JSON.stringify(items)).digest('hex').slice(0, 32);
    const title =
      String(body.root_folder_name || '').trim() ||
      String((items[0] as { name?: string })?.name || '上传批次');
    getDb()
      .insert(schema.kbGroups)
      .values({
        id: groupId,
        groupType: String(body.group_type || 'upload_selection'),
        groupHash,
        title,
        sourceCount: items.length,
        readyCount: 0,
        failedCount: 0,
        processingCount: items.length,
        status: 'processing',
        metadataJson: toJson(body),
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return {
      group_id: groupId,
      group_hash: groupHash,
      group_type: String(body.group_type || 'upload_selection'),
      title,
      source_count: items.length,
      duplicate: false,
    };
  }

  async saveUpload(
    file: { originalname: string; mimetype: string; size: number; buffer?: Buffer; path?: string },
    fields: Record<string, string>,
  ) {
    if (!file?.buffer?.length && !file?.path) badRequest('未收到上传文件');
    const uploadDir = path.join(getDataDir(), 'kb-uploads');
    await mkdir(uploadDir, { recursive: true });
    const storedName = `${Date.now()}-${file.originalname}`;
    const storedPath = path.join(uploadDir, storedName);
    if (file.buffer) await writeFile(storedPath, file.buffer);
    else if (file.path) {
      const { copyFile } = await import('node:fs/promises');
      await copyFile(file.path, storedPath);
    }

    const existing = fields.file_hash
      ? getDb()
          .select()
          .from(schema.kbDocuments)
          .where(eq(schema.kbDocuments.sourceFileHash, fields.file_hash))
          .limit(1)
          .get()
      : null;
    const doc = this.createDocument({
      title: fields.title || file.originalname,
      file_name: file.originalname,
      mime_type: file.mimetype,
      file_size: file.size,
      group_id: fields.group_id,
      source_type: 'file',
      source_file_path: storedPath,
      file_hash: fields.file_hash,
      is_duplicate_upload: Boolean(existing),
      duplicate_of_document_id: existing?.id ?? null,
    });
    if (!existing) await this.enqueueParse(doc.id as string);
    // Python upload response shape (frontend assets.tsx)
    return {
      ok: true,
      documentId: doc.id,
      queued: !existing,
      duplicate: Boolean(existing),
      duplicateOfDocumentId: existing?.id ?? null,
      fileName: existing?.fileName || existing?.title || null,
    };
  }

  getChunks(documentId: string) {
    this.getDocument(documentId);
    const rows = getDb()
      .select()
      .from(schema.kbChunks)
      .where(eq(schema.kbChunks.documentId, documentId))
      .orderBy(schema.kbChunks.chunkIndex)
      .all();
    return rows.map(mapChunk);
  }

  getSummary(documentId: string) {
    const doc = this.getDocument(documentId);
    return { document_id: documentId, summary_content: doc.summary_content };
  }

  /**
   * 基于正文生成一段客观中文摘要；返回空串/undefined 表示未产出（由调用方降级）。
   * 正文过长时截断送 LLM，避免超出上下文。
   */
  private async generateSummary(title: string | null, text: string): Promise<string | undefined> {
    const body = (text || '').trim().slice(0, 12000);
    if (!body) return undefined;
    const out = await chatText({
      system:
        '你是知识库文档总结助手。根据给定文档正文，输出一段简洁、客观的中文摘要（150-300字），' +
        '概括文档主题、核心要点与主要结论；用连贯段落，不要分点列表、不要使用 markdown、' +
        '不要补充原文没有的信息。',
      user: `文档标题：${title?.trim() || '（无标题）'}\n\n正文：\n${body}`,
      temperature: 0.3,
      maxTokens: 600,
      timeout: 120_000,
    });
    return out?.trim() || undefined;
  }

  checkHash(body: { hash?: string }) {
    const hash = String(body.hash || '').trim();
    if (!hash) badRequest('hash 不能为空');
    const row = getDb()
      .select()
      .from(schema.kbDocuments)
      .where(eq(schema.kbDocuments.sourceFileHash, hash))
      .limit(1)
      .get();
    return { duplicate: Boolean(row), document_id: row?.id ?? null };
  }

  async processDocuments(body: {
    document_id?: string;
    document_ids?: string[];
    all_pending?: boolean;
  }) {
    const db = getDb();
    // Python: `{ document_id }` single; Nest also keeps batch / all_pending.
    let ids = body.document_ids?.length
      ? body.document_ids
      : body.document_id
        ? [body.document_id]
        : [];
    if (body.all_pending) {
      ids = db
        .select({ id: schema.kbDocuments.id })
        .from(schema.kbDocuments)
        .where(or(eq(schema.kbDocuments.parseStatus, 'pending'), eq(schema.kbDocuments.parseStatus, 'failed')))
        .all()
        .map((r) => r.id);
    }
    if (!ids.length) badRequest('没有可处理的资料');
    const jobIds: string[] = [];
    for (const id of ids) {
      const r = await this.enqueueParse(id);
      jobIds.push(String(r.documentId));
    }
    if (ids.length === 1) {
      return { queued: true, document_id: ids[0], workflow_id: jobIds[0] };
    }
    return { queued: ids.length, document_ids: ids };
  }

  async enqueueParse(documentId: string) {
    const db = getDb();
    const now = nowIso();
    db.update(schema.kbDocuments)
      .set({ parseStatus: 'queued', status: 'processing', updatedAt: now })
      .where(eq(schema.kbDocuments.id, documentId))
      .run();
    await this.jobs.enqueue(JOB_NAMES.KB_PARSE, { documentId }, { jobId: `kb-parse-${documentId}` });
    return { documentId, queued: true };
  }

  async handleParseJob(documentId: string) {
    const db = getDb();
    const row = db.select().from(schema.kbDocuments).where(eq(schema.kbDocuments.id, documentId)).get();
    if (!row) return { skipped: true, reason: 'missing_document' };
    const now = nowIso();
    db.update(schema.kbDocuments)
      .set({ parseStatus: 'processing', updatedAt: now })
      .where(eq(schema.kbDocuments.id, documentId))
      .run();

    try {
    let text = row.contentText || '';
    let titlePatch: string | null = null;
    if (!text && row.sourceType === 'web_page' && row.sourceUri) {
      const fetched = await this.parser.fetchUrl(row.sourceUri);
      if (!fetched.success) {
        db.update(schema.kbDocuments)
          .set({
            parseStatus: 'failed',
            status: 'failed',
            errorMessage: fetched.error || '网页抓取失败',
            updatedAt: nowIso(),
          })
          .where(eq(schema.kbDocuments.id, documentId))
          .run();
        if (row.groupId) this.recomputeGroup(row.groupId);
        return { success: false, error: fetched.error };
      }
      text = fetched.content || '';
      if (fetched.title?.trim()) titlePatch = fetched.title.trim().slice(0, 200);
      if (text.trim().length < 200) {
        db.update(schema.kbDocuments)
          .set({
            parseStatus: 'failed',
            status: 'failed',
            errorMessage: '页面内容过短或低价值',
            updatedAt: nowIso(),
          })
          .where(eq(schema.kbDocuments.id, documentId))
          .run();
        if (row.groupId) this.recomputeGroup(row.groupId);
        return { success: false, error: '页面内容过短或低价值' };
      }
    } else if (!text && row.sourceFilePath) {
      const parsed = await this.parser.parseFile(row.sourceFilePath);
      if (!parsed.success) {
        db.update(schema.kbDocuments)
          .set({
            parseStatus: 'failed',
            status: 'failed',
            errorMessage: parsed.error || '解析失败',
            updatedAt: nowIso(),
          })
          .where(eq(schema.kbDocuments.id, documentId))
          .run();
        if (row.groupId) this.recomputeGroup(row.groupId);
        return { success: false, error: parsed.error };
      }
      text = parsed.text;
    }
    if (!text.trim()) {
      db.update(schema.kbDocuments)
        .set({ parseStatus: 'failed', status: 'failed', errorMessage: '未提取到正文', updatedAt: nowIso() })
        .where(eq(schema.kbDocuments.id, documentId))
        .run();
      if (row.groupId) this.recomputeGroup(row.groupId);
      return { success: false, error: '未提取到正文' };
    }

    const chunks = this.splitChunks(text);
    db.delete(schema.kbChunks).where(eq(schema.kbChunks.documentId, documentId)).run();
    this.rag.deleteByDocumentId(documentId);
    for (let i = 0; i < chunks.length; i++) {
      const chunkId = randomUUID().replace(/-/g, '').slice(0, 32);
      db.insert(schema.kbChunks)
        .values({
          id: chunkId,
          documentId,
          chunkIndex: i,
          content: chunks[i],
          createdAt: nowIso(),
        })
        .run();
      await this.rag.upsertChunk(null, chunks[i], {
        document_id: documentId,
        chunk_id: chunkId,
        category: 'kb',
      });
    }

    // 生成 AI 总结（LLM 失败降级为 failed，不阻断解析入库）
    let summaryContent: string | undefined;
    let summarizeStatus: 'done' | 'failed' = 'done';
    try {
      summaryContent = await this.generateSummary(titlePatch || row.title, text);
      if (!summaryContent) summarizeStatus = 'failed';
    } catch (err) {
      summarizeStatus = 'failed';
      this.logger.warn(
        `summarize ${documentId} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    // 与 Python KB 一致：parse/merge → done，整体 status → ready，证据进入 queued
    db.update(schema.kbDocuments)
      .set({
        contentText: text,
        ...(titlePatch ? { title: titlePatch } : {}),
        parseStatus: 'done',
        summarizeStatus,
        ...(summaryContent ? { summaryContent } : {}),
        mergeStatus: 'done',
        status: 'ready',
        progress: 1,
        chunkCount: chunks.length,
        evidenceStatus: 'queued',
        updatedAt: nowIso(),
      })
      .where(eq(schema.kbDocuments.id, documentId))
      .run();
    if (row.groupId) this.recomputeGroup(row.groupId);
    await this.jobs.enqueue(
      JOB_NAMES.KB_EVIDENCE,
      { documentId },
      { jobId: `kb-evidence-${documentId}-${Date.now()}` },
    );
      return { success: true, chunks: chunks.length };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`parse job failed ${documentId}: ${message}`);
      db.update(schema.kbDocuments)
        .set({ parseStatus: 'failed', status: 'failed', errorMessage: message.slice(0, 2000), updatedAt: nowIso() })
        .where(eq(schema.kbDocuments.id, documentId))
        .run();
      if (row.groupId) this.recomputeGroup(row.groupId);
      throw err;
    }
  }

  async enqueueEvidence(documentId: string) {
    await this.jobs.enqueue(
      JOB_NAMES.KB_EVIDENCE,
      { documentId },
      { jobId: `kb-evidence-${documentId}-${Date.now()}` },
    );
    return { documentId, queued: true };
  }

  async handleEvidenceJob(documentId: string) {
    const db = getDb();
    const doc = db.select().from(schema.kbDocuments).where(eq(schema.kbDocuments.id, documentId)).get();
    if (!doc) return { skipped: true, reason: 'document_not_found' };

    db.update(schema.kbDocuments)
      .set({ evidenceStatus: 'extracting', evidenceError: null, updatedAt: nowIso() })
      .where(eq(schema.kbDocuments.id, documentId))
      .run();

    try {
      const result = await extractEvidencesForDocument(documentId);
      if (result.skipped_reason === 'document_deleted_before_insert') {
        return { skipped: true, reason: result.skipped_reason };
      }
      const latest = db.select().from(schema.kbDocuments).where(eq(schema.kbDocuments.id, documentId)).get();
      if (!latest) return { skipped: true, reason: 'document_not_found' };

      db.update(schema.kbDocuments)
        .set({
          evidenceStatus: 'ready',
          evidenceError: null,
          evidenceCount: result.inserted,
          evidenceExtractedAt: nowIso(),
          updatedAt: nowIso(),
        })
        .where(eq(schema.kbDocuments.id, documentId))
        .run();
      return {
        success: true,
        evidenceCount: result.inserted,
        byType: result.by_type,
        skipped_reason: result.skipped_reason,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`evidence extract failed ${documentId}: ${message}`);
      db.update(schema.kbDocuments)
        .set({
          evidenceStatus: 'failed',
          evidenceError: message.slice(0, 2000),
          updatedAt: nowIso(),
        })
        .where(eq(schema.kbDocuments.id, documentId))
        .run();
      return { success: false, error: message };
    }
  }

  async extractEvidence(body: { document_id?: string; document_ids?: string[] }) {
    // Python: `{ document_id }` → `{ queued, document_id, task_id }`
    const ids = body.document_ids?.length
      ? body.document_ids
      : body.document_id
        ? [body.document_id]
        : [];
    if (!ids.length) badRequest('document_id 不能为空');
    if (ids.length === 1) {
      const r = await this.enqueueEvidence(ids[0]);
      return { queued: true, document_id: ids[0], task_id: r.documentId };
    }
    const results = await Promise.all(ids.map((id) => this.enqueueEvidence(id)));
    return { queued: true, document_ids: ids, results };
  }

  listEvidence(query: Record<string, string | undefined>) {
    const db = getDb();
    const page = Math.max(1, Number(query.page || 1));
    const pageSize = Math.min(100, Math.max(1, Number(query.page_size || query.limit || 20)));
    const search = (query.search || query.q || '').trim();
    const documentId = (query.document_id || '').trim();

    const conds = [eq(schema.evidence.status, 'active')];
    if (query.type) conds.push(eq(schema.evidence.type, query.type));
    if (search) {
      conds.push(or(like(schema.evidence.title, `%${search}%`), like(schema.evidence.content, `%${search}%`))!);
    }
    if (documentId) {
      // sourceLocator JSON: {"kbDocumentId":"..."} — also match assetId
      conds.push(
        or(
          eq(schema.evidence.assetId, documentId),
          like(schema.evidence.sourceLocator, `%"kbDocumentId":"${documentId}"%`),
          like(schema.evidence.sourceLocator, `%"kbDocumentId": "${documentId}"%`),
        )!,
      );
    }

    const where = and(...conds);
    const total =
      db.select({ c: sql<number>`count(*)` }).from(schema.evidence).where(where).get()?.c ?? 0;
    const rows = db
      .select()
      .from(schema.evidence)
      .where(where)
      .orderBy(desc(schema.evidence.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .all();

    const docIds = new Set<string>();
    for (const row of rows) {
      const loc = parseJson<Record<string, unknown>>(row.sourceLocator, {});
      if (typeof loc.kbDocumentId === 'string') docIds.add(loc.kbDocumentId);
      else if (row.assetId) docIds.add(row.assetId);
    }
    const docMeta = new Map<string, { fileName: string | null; title: string | null }>();
    if (docIds.size) {
      const docs = db
        .select()
        .from(schema.kbDocuments)
        .where(inArray(schema.kbDocuments.id, [...docIds]))
        .all();
      for (const d of docs) docMeta.set(d.id, { fileName: d.fileName, title: d.title });
    }

    // 与 Python 统计一致：已解析（parse done / status ready）且证据尚未 ready
    const pendingExtractionCount =
      db
        .select({ c: sql<number>`count(*)` })
        .from(schema.kbDocuments)
        .where(
          and(
            or(
              eq(schema.kbDocuments.parseStatus, 'done'),
              eq(schema.kbDocuments.status, 'ready'),
            ),
            sql`COALESCE(${schema.kbDocuments.evidenceStatus}, 'untracked') <> 'ready'`,
            eq(schema.kbDocuments.isDuplicateUpload, false),
          ),
        )
        .get()?.c ?? 0;

    const totalNum = Number(total);
    return {
      items: rows.map((r) => {
        const loc = parseJson<Record<string, unknown>>(r.sourceLocator, {});
        const kid =
          (typeof loc.kbDocumentId === 'string' && loc.kbDocumentId) || r.assetId || null;
        return mapEvidence(r, kid ? docMeta.get(kid) : null);
      }),
      total: totalNum,
      page,
      pageSize,
      totalPages: pageSize ? Math.ceil(totalNum / pageSize) : 0,
      pendingExtractionCount: Number(pendingExtractionCount),
    };
  }

  getEvidence(id: string) {
    const row = getDb().select().from(schema.evidence).where(eq(schema.evidence.id, id)).get();
    if (!row) notFound('证据不存在');
    return mapEvidence(row);
  }

  patchEvidence(id: string, body: Record<string, unknown>) {
    const db = getDb();
    const row = db.select().from(schema.evidence).where(eq(schema.evidence.id, id)).get();
    if (!row) notFound('证据不存在');
    db.update(schema.evidence)
      .set({
        title: (body.title as string) ?? row.title,
        content: (body.content as string) ?? row.content,
        type: (body.type as string) ?? row.type,
        tags: body.tags != null ? toJson(body.tags) : row.tags,
        metadata: body.metadata != null ? toJson(body.metadata) : row.metadata,
        updatedAt: nowIso(),
      })
      .where(eq(schema.evidence.id, id))
      .run();
    return this.getEvidence(id);
  }

  deleteEvidence(id: string) {
    getDb().delete(schema.evidence).where(eq(schema.evidence.id, id)).run();
    return { deleted: true };
  }

  deleteEvidenceBulk(body: { document_ids?: string[]; ids?: string[] }) {
    // Python: `{ document_ids: Evidence.id[] }` (legacy field name)
    const ids = body.document_ids?.length ? body.document_ids : body.ids || [];
    if (!ids.length) badRequest('document_ids required');
    getDb().delete(schema.evidence).where(inArray(schema.evidence.id, ids)).run();
    return { deleted: true, ids, count: ids.length };
  }

  async deleteDocument(id: string) {
    const db = getDb();
    if (!db.select().from(schema.kbDocuments).where(eq(schema.kbDocuments.id, id)).get()) notFound('资料不存在');
    await this.jobs.cancelByDocumentId(id);
    this.rag.deleteByDocumentId(id);
    db.delete(schema.kbChunks).where(eq(schema.kbChunks.documentId, id)).run();
    db.delete(schema.kbDocuments).where(eq(schema.kbDocuments.id, id)).run();
    return { deleted: true };
  }

  async batchDeleteDocuments(body: { document_ids?: string[] }) {
    const ids = body.document_ids || [];
    for (const id of ids) await this.deleteDocument(id);
    return { deleted: ids.length };
  }

  async deleteGroup(groupId: string) {
    if (!groupId) badRequest('group_id 不能为空');
    const db = getDb();
    if (!db.select().from(schema.kbGroups).where(eq(schema.kbGroups.id, groupId)).get()) {
      notFound('Group not found');
    }
    const docs = db.select().from(schema.kbDocuments).where(eq(schema.kbDocuments.groupId, groupId)).all();
    for (const d of docs) await this.deleteDocument(d.id);
    db.delete(schema.kbGroups).where(eq(schema.kbGroups.id, groupId)).run();
    return { deleted: true, group_id: groupId };
  }

  async deleteItems(body: { document_ids?: string[]; group_ids?: string[] }) {
    for (const id of body.document_ids || []) await this.deleteDocument(id);
    for (const id of body.group_ids || []) await this.deleteGroup(id);
    return { deleted: (body.document_ids?.length || 0) + (body.group_ids?.length || 0) };
  }

  resetKb(body: { confirm?: boolean }) {
    if (!body.confirm) badRequest('confirm=true required');
    const db = getDb();
    db.delete(schema.kbChunks).run();
    db.delete(schema.kbDocuments).run();
    db.delete(schema.kbGroups).run();
    db.delete(schema.kbSummaries).run();
    db.delete(schema.kbWebImportJobs).run();
    return { reset: true };
  }

  ragSearch(q: string, limit?: number) {
    return this.rag.search(q, limit ?? 10);
  }

  async webImport(body: { url?: string; max_pages?: number }) {
    const raw = String(body.url || '').trim();
    if (!raw) badRequest('url 不能为空');
    if (raw.length > 2048) badRequest('url 过长');
    const maxPages = Math.min(1000, Math.max(5, Number(body.max_pages || 500)));
    let normalizedRoot: string;
    try {
      normalizedRoot = normalizeUrl(raw);
    } catch {
      badRequest('url 无效');
    }
    const groupHash = buildUrlHash(normalizedRoot);
    const db = getDb();
    const existing = db
      .select()
      .from(schema.kbGroups)
      .where(and(eq(schema.kbGroups.groupType, 'web_import'), eq(schema.kbGroups.groupHash, groupHash)))
      .get();
    if (existing) {
      this.recomputeGroup(existing.id);
      const group = db.select().from(schema.kbGroups).where(eq(schema.kbGroups.id, existing.id)).get()!;
      const existingJob = db
        .select()
        .from(schema.kbWebImportJobs)
        .where(eq(schema.kbWebImportJobs.groupId, group.id))
        .orderBy(desc(schema.kbWebImportJobs.createdAt))
        .get();
      return {
        success: true,
        task_id: existingJob?.id ?? null,
        group_id: group.id,
        batch_id: existingJob?.batchId ?? group.id,
        discovered_pages: group.sourceCount,
        method: 'duplicate',
        message: 'Web import group already exists.',
        estimated_time_seconds: 0,
        duplicate: true,
      };
    }

    let { urls, method } = await discoverPages(normalizedRoot, maxPages);
    if (!urls.length) {
      urls = [normalizedRoot];
      method = 'root_fallback';
    }

    const now = nowIso();
    const groupId = randomUUID();
    const batchId = randomUUID();
    const jobId = randomUUID();
    const title = deriveTitleFromUrl(normalizedRoot);

    db.insert(schema.kbGroups)
      .values({
        id: groupId,
        groupType: 'web_import',
        groupHash,
        title,
        rootSourceUri: normalizedRoot,
        normalizedSourceUri: normalizedRoot,
        sourceCount: urls.length,
        readyCount: 0,
        failedCount: 0,
        processingCount: urls.length,
        status: 'pending',
        metadataJson: toJson({
          batch_id: batchId,
          root_url: normalizedRoot,
          requested_max_pages: maxPages,
        }),
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const items: Array<{ url: string; status: string; document_id: string | null }> = [];
    for (const pageUrl of urls) {
      const dup = db.select().from(schema.kbDocuments).where(eq(schema.kbDocuments.sourceUri, pageUrl)).get();
      if (dup) {
        items.push({ url: pageUrl, status: 'duplicate', document_id: dup.id });
        continue;
      }
      const doc = this.createDocument({
        title: deriveTitleFromUrl(pageUrl),
        group_id: groupId,
        group_type: 'web_import',
        group_hash: groupHash,
        source_type: 'web_page',
        source_uri: pageUrl,
        mime_type: 'text/html',
        source_metadata_json: {
          crawl_batch_id: batchId,
          root_url: normalizedRoot,
          source_kind: 'web_import',
        },
      });
      db.update(schema.kbDocuments)
        .set({
          uploadStatus: 'uploaded',
          parseStatus: 'pending',
          summarizeStatus: 'pending',
          mergeStatus: 'done',
          status: 'uploaded',
          progress: 0,
          errorMessage: null,
          updatedAt: nowIso(),
        })
        .where(eq(schema.kbDocuments.id, doc.id as string))
        .run();
      items.push({ url: pageUrl, status: 'pending', document_id: String(doc.id) });
    }

    db.insert(schema.kbWebImportJobs)
      .values({
        id: jobId,
        groupId,
        batchId,
        rootUrl: normalizedRoot,
        status: 'pending',
        totalPages: urls.length,
        processedPages: 0,
        metadataJson: toJson({
          discovery_method: method,
          max_pages_requested: maxPages,
          items,
        }),
        createdAt: now,
        updatedAt: now,
      })
      .run();

    this.recomputeGroup(groupId);

    return {
      success: true,
      task_id: jobId,
      group_id: groupId,
      batch_id: batchId,
      discovered_pages: urls.length,
      method,
      message: `Web import queued. Processing ${urls.length} pages in background.`,
      estimated_time_seconds: Math.max(1, Math.ceil(urls.length / 20)),
      duplicate: false,
    };
  }

  webImportStatus(batchId?: string, groupIdOrTaskId?: string) {
    if (!batchId && !groupIdOrTaskId) badRequest('taskId or batchId or groupId required');
    const db = getDb();
    let job =
      batchId != null
        ? db.select().from(schema.kbWebImportJobs).where(eq(schema.kbWebImportJobs.batchId, batchId)).get()
        : undefined;
    if (!job && groupIdOrTaskId) {
      job =
        db.select().from(schema.kbWebImportJobs).where(eq(schema.kbWebImportJobs.id, groupIdOrTaskId)).get() ||
        db.select().from(schema.kbWebImportJobs).where(eq(schema.kbWebImportJobs.groupId, groupIdOrTaskId)).get();
    }

    let group =
      groupIdOrTaskId != null
        ? db.select().from(schema.kbGroups).where(eq(schema.kbGroups.id, groupIdOrTaskId)).get()
        : undefined;
    if (!group && job?.groupId) {
      group = db.select().from(schema.kbGroups).where(eq(schema.kbGroups.id, job.groupId)).get();
    }
    if (!group) notFound('导入任务不存在');

    this.recomputeGroup(group.id);
    group = db.select().from(schema.kbGroups).where(eq(schema.kbGroups.id, group.id)).get()!;
    const documents = db
      .select()
      .from(schema.kbDocuments)
      .where(eq(schema.kbDocuments.groupId, group.id))
      .all();

    const isDup = (d: (typeof documents)[0]) => Boolean(d.isDuplicateUpload) || d.status === 'duplicate';
    const active = documents.filter((d) => !isDup(d));
    const queuedPages = active.filter((d) => d.status === 'queued' || d.parseStatus === 'queued').length;
    const processingPages = active.filter(
      (d) => d.status === 'processing' || d.parseStatus === 'processing',
    ).length;
    const duplicatePages = documents.filter(isDup).length;
    const processed = group.readyCount + group.failedCount;

    let progress = 0;
    if (documents.length) {
      let totalProgress = 0;
      for (const document of documents) {
        let docProgress = Number(document.progress || 0);
        // Nest docs use 0–1; Python UI expects 0–100 average
        if (docProgress > 0 && docProgress <= 1) docProgress = docProgress * 100;
        if (docProgress <= 0) {
          if (document.status === 'ready' || document.status === 'failed') docProgress = 100;
          else if (document.status === 'processing') docProgress = 10;
        }
        totalProgress += Math.max(0, Math.min(docProgress, 100));
      }
      progress = Math.round(totalProgress / documents.length);
    }

    if (job) {
      db.update(schema.kbWebImportJobs)
        .set({
          status: group.status,
          processedPages: processed,
          updatedAt: nowIso(),
        })
        .where(eq(schema.kbWebImportJobs.id, job.id))
        .run();
    }

    const metadata = parseJson<Record<string, unknown>>(group.metadataJson, {});
    const batch =
      String(metadata.batch_id || '') || job?.batchId || '';

    return {
      id: group.id,
      group_id: group.id,
      batch_id: batch,
      status: group.status,
      total_pages: group.sourceCount,
      processed_pages: processed,
      queued_pages: queuedPages,
      processing_pages: processingPages,
      ready_pages: group.readyCount,
      failed_pages: group.failedCount,
      duplicate_pages: duplicatePages,
      progress,
      created_at: group.createdAt,
      updated_at: group.updatedAt,
      metadata,
    };
  }

  /** Recompute kb_groups counters/status from member documents (Python recompute_group). */
  recomputeGroup(groupId: string) {
    const db = getDb();
    const group = db.select().from(schema.kbGroups).where(eq(schema.kbGroups.id, groupId)).get();
    if (!group) return null;
    const docs = db.select().from(schema.kbDocuments).where(eq(schema.kbDocuments.groupId, groupId)).all();
    const isDup = (d: (typeof docs)[0]) => Boolean(d.isDuplicateUpload) || d.status === 'duplicate';
    const active = docs.filter((d) => !isDup(d));
    const readyCount = active.filter((d) => d.status === 'ready').length;
    const failedCount = active.filter((d) => d.status === 'failed').length;
    const processingCount = active.filter(
      (d) =>
        d.status === 'processing' ||
        d.status === 'uploaded' ||
        d.parseStatus === 'pending' ||
        d.parseStatus === 'queued' ||
        d.parseStatus === 'processing',
    ).length;
    let status = 'pending';
    if (active.length === 0) status = readyCount || docs.length ? 'ready' : 'pending';
    else if (readyCount === active.length) status = 'ready';
    else if (failedCount === active.length) status = 'failed';
    else if (readyCount + failedCount === active.length) status = 'partial_failed';
    else if (processingCount > 0) status = 'processing';
    else status = 'pending';

    db.update(schema.kbGroups)
      .set({
        readyCount,
        failedCount,
        processingCount: Math.max(0, active.length - readyCount - failedCount),
        status,
        updatedAt: nowIso(),
      })
      .where(eq(schema.kbGroups.id, groupId))
      .run();
    return db.select().from(schema.kbGroups).where(eq(schema.kbGroups.id, groupId)).get();
  }

  resolveSourceFile(documentId: string): {
    filePath: string;
    fileName: string | null;
    mimeType: string | null;
  } | null {
    if (!documentId) return null;
    const row = getDb().select().from(schema.kbDocuments).where(eq(schema.kbDocuments.id, documentId)).get();
    if (!row?.sourceFilePath) return null;
    return { filePath: row.sourceFilePath, fileName: row.fileName, mimeType: row.mimeType };
  }

  sourceFolderForDocument(documentId: string) {
    const info = this.resolveSourceFile(documentId);
    if (!info) notFound('Source file not found');
    return {
      filePath: info.filePath,
      folderPath: path.dirname(info.filePath),
    };
  }

  private splitChunks(text: string, size = 1200): string[] {
    const parts: string[] = [];
    for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
    return parts.length ? parts : [''];
  }
}
