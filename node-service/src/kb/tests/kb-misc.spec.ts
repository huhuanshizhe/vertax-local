import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { nowIso } from '../../common/json.js';
import { JobsService } from '../../queue/jobs.service.js';
import { KbService } from '../kb.service.js';
import { RagService } from '../rag.service.js';
import { RemoteParserClient } from '../remote-parser.client.js';
import {
  cleanupTempDb,
  expectThrowDetail,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

/** KB 杂项纯 DB 方法：组重算、源文件解析。 */
describe('KbService recomputeGroup / source file', () => {
  let tmp: TempDbHandle;
  let svc: KbService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-kb-misc-');
    seedTaskSettings({ kbEnabled: true });
    const jobs = { cancelByDocumentId: vi.fn(async () => 0) } as unknown as JobsService;
    const parser = { fetchStats: vi.fn(() => ({})) } as unknown as RemoteParserClient;
    const rag = { deleteByDocumentId: vi.fn(), search: vi.fn(() => []) } as unknown as RagService;
    svc = new KbService(jobs, parser, rag);
  });

  afterEach(() => cleanupTempDb(tmp));

  const insertGroup = () => {
    const now = nowIso();
    const id = 'grp-' + Math.random().toString(36).slice(2, 8);
    getDb()
      .insert(schema.kbGroups)
      .values({ id, groupType: 'upload_selection', groupHash: 'h', title: '批次', sourceCount: 0, readyCount: 0, failedCount: 0, processingCount: 0, status: 'pending', metadataJson: '{}', createdAt: now, updatedAt: now })
      .run();
    return id;
  };

  const insertDoc = (groupId: string, over: Partial<Record<string, unknown>> = {}) => {
    const now = nowIso();
    const id = 'doc-' + Math.random().toString(36).slice(2, 10);
    getDb()
      .insert(schema.kbDocuments)
      .values({
        id,
        title: '资料',
        fileName: 'a.pdf',
        uploadStatus: 'ready',
        parseStatus: 'done',
        summarizeStatus: 'done',
        mergeStatus: 'done',
        status: 'ready',
        progress: 1,
        sourceType: 'file',
        isDuplicateUpload: false,
        evidenceStatus: 'ready',
        evidenceCount: 0,
        chunkCount: 0,
        createdAt: now,
        updatedAt: now,
        groupId,
        ...over,
      })
      .run();
    return id;
  };

  it('recomputeGroup 组不存在返回 null', () => {
    expect(svc.recomputeGroup('no-group')).toBeNull();
  });

  it('全部 ready → 组状态 ready，readyCount 正确', () => {
    const gid = insertGroup();
    insertDoc(gid, { status: 'ready' });
    insertDoc(gid, { status: 'ready' });
    const g = svc.recomputeGroup(gid);
    expect(g?.status).toBe('ready');
    expect(g?.readyCount).toBe(2);
  });

  it('全部 failed → 组状态 failed', () => {
    const gid = insertGroup();
    insertDoc(gid, { status: 'failed' });
    insertDoc(gid, { status: 'failed' });
    const g = svc.recomputeGroup(gid);
    expect(g?.status).toBe('failed');
    expect(g?.failedCount).toBe(2);
  });

  it('ready+failed 混合 → partial_failed', () => {
    const gid = insertGroup();
    insertDoc(gid, { status: 'ready' });
    insertDoc(gid, { status: 'failed' });
    const g = svc.recomputeGroup(gid);
    expect(g?.status).toBe('partial_failed');
  });

  it('存在处理中 → 组状态 processing', () => {
    const gid = insertGroup();
    insertDoc(gid, { status: 'processing' });
    insertDoc(gid, { status: 'ready' });
    const g = svc.recomputeGroup(gid);
    expect(g?.status).toBe('processing');
  });

  it('重复上传文档不计入 active', () => {
    const gid = insertGroup();
    insertDoc(gid, { isDuplicateUpload: true });
    insertDoc(gid, { status: 'ready' });
    const g = svc.recomputeGroup(gid);
    // 仅 1 个 active 且 ready → ready；重复项被排除
    expect(g?.status).toBe('ready');
    expect(g?.readyCount).toBe(1);
  });

  it('resolveSourceFile：空 id / 无源文件 → null；有则返回 filePath', () => {
    expect(svc.resolveSourceFile('')).toBeNull();
    expect(svc.resolveSourceFile('missing')).toBeNull();
    const id = insertDoc(insertGroup(), { sourceFilePath: 'D:/data/up/a.pdf' });
    const info = svc.resolveSourceFile(id);
    expect(info?.filePath).toBe('D:/data/up/a.pdf');
    expect(info?.fileName).toBe('a.pdf');
  });

  it('sourceFolderForDocument：无文件抛 notFound；有则返回所在目录', () => {
    expectThrowDetail(() => svc.sourceFolderForDocument('missing'), 'Source file not found');
    const id = insertDoc(insertGroup(), { sourceFilePath: 'D:/data/up/sub/a.pdf' });
    const r = svc.sourceFolderForDocument(id);
    expect(r.filePath).toBe('D:/data/up/sub/a.pdf');
    expect(r.folderPath).toBe('D:/data/up/sub');
  });
});

/** handleParseJob 未预期异常兜底：回写 failed 后 rethrow，避免假排队。 */
describe('KbService.handleParseJob 异常兜底', () => {
  let tmp: TempDbHandle;
  let svc: KbService;
  let parser: { parseFile: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    tmp = prepareTempDb('vertax-kb-parse-err-');
    seedTaskSettings({ kbEnabled: true });
    parser = { parseFile: vi.fn(async () => { throw new Error('remote parser down'); }) };
    const jobs = { cancelByDocumentId: vi.fn(async () => 0), enqueue: vi.fn(async () => ({})) } as unknown as JobsService;
    const rag = { deleteByDocumentId: vi.fn(), upsertChunk: vi.fn(async () => 0) } as unknown as RagService;
    svc = new KbService(jobs, parser as unknown as RemoteParserClient, rag);
  });

  afterEach(() => cleanupTempDb(tmp));

  const insertDoc = (over: Partial<Record<string, unknown>> = {}) => {
    const now = nowIso();
    const id = 'doc-' + Math.random().toString(36).slice(2, 10);
    getDb()
      .insert(schema.kbDocuments)
      .values({
        id,
        title: '资料',
        fileName: 'a.pdf',
        uploadStatus: 'ready',
        parseStatus: 'queued',
        summarizeStatus: 'pending',
        mergeStatus: 'pending',
        status: 'processing',
        progress: 0,
        sourceType: 'file',
        sourceFilePath: 'D:/data/up/a.pdf',
        isDuplicateUpload: false,
        evidenceStatus: 'untracked',
        evidenceCount: 0,
        chunkCount: 0,
        createdAt: now,
        updatedAt: now,
        ...over,
      })
      .run();
    return id;
  };

  it('parser 抛错时回写 failed/errorMessage 并 rethrow', async () => {
    const id = insertDoc();
    await expect(svc.handleParseJob(id)).rejects.toThrow('remote parser down');
    const row = getDb().select().from(schema.kbDocuments).where(eq(schema.kbDocuments.id, id)).get();
    expect(row?.parseStatus).toBe('failed');
    expect(row?.status).toBe('failed');
    expect(row?.errorMessage).toContain('remote parser down');
  });
});
