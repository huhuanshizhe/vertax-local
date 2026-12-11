import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { nowIso, toJson } from '../../common/json.js';
import { JobsService } from '../../queue/jobs.service.js';
import { KbService } from '../kb.service.js';
import { RagService } from '../rag.service.js';
import { RemoteParserClient } from '../remote-parser.client.js';
import {
  cleanupTempDb,
  expectRejectDetail,
  expectThrowDetail,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

describe('KbService CRUD / Evidence / Delete', () => {
  let tmp: TempDbHandle;
  let svc: KbService;
  const cancelSpy = vi.fn(async () => 0);
  const ragDeleteSpy = vi.fn();
  const ragSearchSpy = vi.fn(() => []);
  const parserStatsSpy = vi.fn(() => ({ online: true }));

  beforeEach(() => {
    tmp = prepareTempDb('vertax-kb-crud-');
    seedTaskSettings({ kbEnabled: true });
    const jobs = { cancelByDocumentId: cancelSpy } as unknown as JobsService;
    const parser = { fetchStats: parserStatsSpy } as unknown as RemoteParserClient;
    const rag = { deleteByDocumentId: ragDeleteSpy, search: ragSearchSpy } as unknown as RagService;
    svc = new KbService(jobs, parser, rag);
  });

  afterEach(() => {
    cleanupTempDb(tmp);
    cancelSpy.mockClear();
    ragDeleteSpy.mockClear();
    ragSearchSpy.mockClear();
    parserStatsSpy.mockClear();
  });

  const insertDoc = (over: Partial<Record<string, unknown>> = {}) => {
    const now = nowIso();
    const id = 'doc-' + Math.random().toString(36).slice(2, 10);
    getDb()
      .insert(schema.kbDocuments)
      .values({
        id,
        title: '测试资料',
        fileName: 'a.pdf',
        uploadStatus: 'ready',
        parseStatus: 'done',
        summarizeStatus: 'done',
        mergeStatus: 'done',
        status: 'ready',
        progress: 1,
        sourceType: 'file',
        isDuplicateUpload: false,
        contentText: '正文',
        summaryContent: '总结',
        chunkCount: 1,
        evidenceStatus: 'ready',
        evidenceCount: 1,
        sourceFileHash: 'hash-1',
        createdAt: now,
        updatedAt: now,
        ...over,
      })
      .run();
    return id;
  };

  it('health 返回固定状态', () => {
    expect(svc.health()).toEqual({ status: 'ok', module: 'kb' });
  });

  it('parserStats 透传 parser.fetchStats', () => {
    expect(svc.parserStats()).toEqual({ online: true });
    expect(parserStatsSpy).toHaveBeenCalled();
  });

  it('createDocument 缺标题抛 badRequest，成功后可 getDocument 读回', () => {
    expectThrowDetail(() => svc.createDocument({}), '标题不能为空');
    const created = svc.createDocument({ title: '新建资料', source_type: 'file' });
    expect(created.title).toBe('新建资料');
    const got = svc.getDocument(created.id);
    expect(got.id).toBe(created.id);
  });

  it('getDocument 不存在抛 notFound', () => {
    expectThrowDetail(() => svc.getDocument('missing-id'), '资料不存在');
  });

  it('listDocuments 返回已建文档', () => {
    const id = insertDoc();
    const list = svc.listDocuments();
    expect(list.some((d: { id: string }) => d.id === id)).toBe(true);
  });

  it('checkHash：空 hash 抛错；命中 sourceFileHash 返回 duplicate', () => {
    expectThrowDetail(() => svc.checkHash({}), 'hash 不能为空');
    insertDoc({ sourceFileHash: 'match-hash' });
    expect(svc.checkHash({ hash: 'match-hash' }).duplicate).toBe(true);
    expect(svc.checkHash({ hash: 'nope' }).duplicate).toBe(false);
  });

  it('getChunks 按 chunkIndex 返回；文档不存在抛错', () => {
    const id = insertDoc();
    const now = nowIso();
    getDb()
      .insert(schema.kbChunks)
      .values({ id: 'c2', documentId: id, chunkIndex: 1, content: '第二片', createdAt: now })
      .run();
    getDb()
      .insert(schema.kbChunks)
      .values({ id: 'c1', documentId: id, chunkIndex: 0, content: '第一片', createdAt: now })
      .run();
    const chunks = svc.getChunks(id);
    expect(chunks.length).toBe(2);
    expectThrowDetail(() => svc.getChunks('missing'), '资料不存在');
  });

  it('getSummary 返回 summary_content', () => {
    const id = insertDoc({ summaryContent: '这份的总结' });
    expect(svc.getSummary(id).summary_content).toBe('这份的总结');
  });

  // ---- Evidence ----
  const insertEvidence = (docId: string, over: Partial<Record<string, unknown>> = {}) => {
    const now = nowIso();
    const id = 'ev-' + Math.random().toString(36).slice(2, 10);
    getDb()
      .insert(schema.evidence)
      .values({
        id,
        title: '痛点证据',
        content: '客户反馈周期长',
        type: 'pain_point',
        sourceLocator: toJson({ kbDocumentId: docId }),
        assetId: docId,
        tags: '[]',
        status: 'active',
        metadata: '{}',
        createdAt: now,
        updatedAt: now,
        ...over,
      })
      .run();
    return id;
  };

  it('listEvidence 按 type / search / document_id 过滤，返回分页', () => {
    const docId = insertDoc();
    const e1 = insertEvidence(docId, { title: '交付痛点' });
    insertEvidence(docId, { title: '报价机会', type: 'opportunity' });
    const res = svc.listEvidence({ type: 'pain_point' });
    expect(res.items.some((e: { id: string }) => e.id === e1)).toBe(true);
    expect(res.items.every((e: { type: string }) => e.type === 'pain_point')).toBe(true);

    const search = svc.listEvidence({ search: '交付' });
    expect(search.items.some((e: { id: string }) => e.id === e1)).toBe(true);

    const byDoc = svc.listEvidence({ document_id: docId });
    expect(byDoc.total).toBe(2);
  });

  it('getEvidence 不存在抛错；patchEvidence 改字段；deleteEvidence 删除', () => {
    const docId = insertDoc();
    const id = insertEvidence(docId);
    expectThrowDetail(() => svc.getEvidence('missing-ev'), '证据不存在');
    const patched = svc.patchEvidence(id, { title: '痛点证据-已编辑' });
    expect(patched.title).toContain('已编辑');
    svc.deleteEvidence(id);
    expectThrowDetail(() => svc.getEvidence(id), '证据不存在');
  });

  it('deleteEvidenceBulk 批量删除；空 ids 抛 badRequest', () => {
    const docId = insertDoc();
    const a = insertEvidence(docId);
    const b = insertEvidence(docId);
    expectThrowDetail(() => svc.deleteEvidenceBulk({}), 'document_ids required');
    const r = svc.deleteEvidenceBulk({ document_ids: [a, b] });
    expect(r.count).toBe(2);
    expectThrowDetail(() => svc.getEvidence(a), '证据不存在');
    expectThrowDetail(() => svc.getEvidence(b), '证据不存在');
  });

  // ---- Delete ----
  it('deleteDocument：调 cancelByDocumentId 与 rag.deleteByDocumentId，删除 DB 行', async () => {
    const id = insertDoc();
    await svc.deleteDocument(id);
    expect(cancelSpy).toHaveBeenCalledWith(id);
    expect(ragDeleteSpy).toHaveBeenCalledWith(id);
    expectThrowDetail(() => svc.getDocument(id), '资料不存在');
  });

  it('deleteDocument 文档不存在抛 notFound，不调副作用', async () => {
    await expectRejectDetail(svc.deleteDocument('missing'), '资料不存在');
    expect(cancelSpy).not.toHaveBeenCalled();
  });

  it('batchDeleteDocuments / deleteItems 批量删文档', async () => {
    const a = insertDoc();
    const b = insertDoc();
    const r = await svc.batchDeleteDocuments({ document_ids: [a, b] });
    expect(r.deleted).toBe(2);
    expectThrowDetail(() => svc.getDocument(a), '资料不存在');
    expectThrowDetail(() => svc.getDocument(b), '资料不存在');
  });

  it('deleteGroup：删组内全部文档并删组；空 groupId / 不存在抛错', async () => {
    await expectRejectDetail(svc.deleteGroup(''), 'group_id 不能为空');
    await expectRejectDetail(svc.deleteGroup('no-group'), 'Group not found');
    const now = nowIso();
    const groupId = 'grp-1';
    getDb()
      .insert(schema.kbGroups)
      .values({ id: groupId, groupType: 'upload_selection', groupHash: 'grp-hash', title: '批次', sourceCount: 1, readyCount: 0, failedCount: 0, processingCount: 1, status: 'processing', metadataJson: '{}', createdAt: now, updatedAt: now })
      .run();
    const d = insertDoc({ groupId });
    await svc.deleteGroup(groupId);
    expectThrowDetail(() => svc.getDocument(d), '资料不存在');
    expect(getDb().select().from(schema.kbGroups).where(eq(schema.kbGroups.id, groupId)).get()).toBeUndefined();
  });

  it('deleteItems 同时删文档与组，返回合计数', async () => {
    const doc = insertDoc();
    const now = nowIso();
    const groupId = 'grp-items';
    getDb()
      .insert(schema.kbGroups)
      .values({ id: groupId, groupType: 'upload_selection', groupHash: 'h', title: '批次', sourceCount: 0, readyCount: 0, failedCount: 0, processingCount: 0, status: 'ready', metadataJson: '{}', createdAt: now, updatedAt: now })
      .run();
    const r = await svc.deleteItems({ document_ids: [doc], group_ids: [groupId] });
    expect(r.deleted).toBe(2);
    expectThrowDetail(() => svc.getDocument(doc), '资料不存在');
    expect(getDb().select().from(schema.kbGroups).where(eq(schema.kbGroups.id, groupId)).get()).toBeUndefined();
  });

  it('resetKb 需 confirm=true，清空 chunks/documents/groups/summaries/importJobs', () => {
    expectThrowDetail(() => svc.resetKb({}), 'confirm=true');
    insertDoc();
    const r = svc.resetKb({ confirm: true });
    expect(r.reset).toBe(true);
    expect(svc.listDocuments().length).toBe(0);
  });

  it('headerStatus：空库 assetsTotal=0，step1 未完成', () => {
    const hs = svc.headerStatus();
    expect(hs.counts.assetsTotal).toBe(0);
    expect(hs.steps).toHaveLength(4);
    expect(hs.steps[0].status).toBe('IN_PROGRESS');
  });

  it('headerStatus：插入就绪文档后 assetsTotal/assetsParsed 计数正确', () => {
    insertDoc();
    const hs = svc.headerStatus();
    expect(hs.counts.assetsTotal).toBe(1);
    expect(hs.counts.assetsParsed).toBe(1);
    expect(hs.rawCounts.assetsParsedReady).toBe(1);
  });

  it('webImportStatus：无参抛 badRequest，缺失 group 抛 notFound', () => {
    expectThrowDetail(() => svc.webImportStatus(), 'required');
    expectThrowDetail(() => svc.webImportStatus(undefined, 'no-group'), '导入任务不存在');
  });

  it('webImportStatus：返回 group 关联文档计数', () => {
    const now = nowIso();
    const gid = 'grp-web-1';
    getDb()
      .insert(schema.kbGroups)
      .values({ id: gid, groupType: 'web_import', groupHash: 'wh', title: '网页批次', sourceCount: 2, readyCount: 1, failedCount: 0, processingCount: 1, status: 'processing', metadataJson: '{}', createdAt: now, updatedAt: now })
      .run();
    insertDoc({ groupId: gid, status: 'ready', parseStatus: 'done', progress: 1 });
    insertDoc({ groupId: gid, status: 'processing', parseStatus: 'processing', progress: 0.1 });
    const s = svc.webImportStatus(undefined, gid);
    expect(s.group_id).toBe(gid);
    expect(s.total_pages).toBe(2);
    expect(s.duplicate_pages).toBe(0);
    expect(typeof s.progress).toBe('number');
  });
});
