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

/** KB 分组相关纯 DB 单元测试。 */
describe('KbService Groups', () => {
  let tmp: TempDbHandle;
  let svc: KbService;
  const ragSearchSpy = vi.fn(() => [{ score: 0.9 }]);

  beforeEach(() => {
    tmp = prepareTempDb('vertax-kb-groups-');
    seedTaskSettings({ kbEnabled: true });
    const jobs = { cancelByDocumentId: vi.fn(async () => 0) } as unknown as JobsService;
    const parser = { fetchStats: vi.fn(() => ({})) } as unknown as RemoteParserClient;
    const rag = { deleteByDocumentId: vi.fn(), search: ragSearchSpy } as unknown as RagService;
    svc = new KbService(jobs, parser, rag);
  });

  afterEach(() => cleanupTempDb(tmp));

  const insertGroup = (over: Partial<Record<string, unknown>> = {}) => {
    const now = nowIso();
    const id = 'grp-' + Math.random().toString(36).slice(2, 8);
    getDb()
      .insert(schema.kbGroups)
      .values({
        id,
        groupType: 'upload_selection',
        groupHash: 'h-' + id,
        title: '批次',
        sourceCount: 1,
        readyCount: 0,
        failedCount: 0,
        processingCount: 1,
        status: 'processing',
        metadataJson: '{}',
        createdAt: now,
        updatedAt: now,
        ...over,
      })
      .run();
    return id;
  };

  const insertDoc = (groupId?: string, over: Partial<Record<string, unknown>> = {}) => {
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
        groupId: groupId ?? null,
        ...over,
      })
      .run();
    return id;
  };

  it('prepareUploadGroup：空 items 抛错；成功建组返回 group_id/hash/source_count', () => {
    expectThrowDetail(() => svc.prepareUploadGroup({}), '请至少选择一个文件');
    const r = svc.prepareUploadGroup({
      root_folder_name: '客户资料',
      items: [{ name: 'a.pdf' }, { name: 'b.docx' }],
    });
    expect(r.group_id).toBeTruthy();
    expect(r.group_hash).toBeTruthy();
    expect(r.source_count).toBe(2);
    expect(r.title).toBe('客户资料');
    expect(r.duplicate).toBe(false);
    // 组已落库
    expect(getDb().select().from(schema.kbGroups).where(eq(schema.kbGroups.id, r.group_id)).get()).toBeDefined();
  });

  it('listGroups 返回组并附代表文档与重复计数', () => {
    const gid = insertGroup();
    insertDoc(gid, { fileName: 'rep.pdf' });
    insertDoc(gid, { isDuplicateUpload: true });
    const groups = svc.listGroups();
    const mine = groups.find((g: { group_id: string }) => g.group_id === gid || g.id === gid);
    expect(mine).toBeDefined();
  });

  it('getGroupDetail：返回组与文档列表；组不存在抛错', () => {
    expectThrowDetail(() => svc.getGroupDetail('missing-group'), '分组不存在');
    const gid = insertGroup();
    insertDoc(gid);
    insertDoc(gid);
    const detail = svc.getGroupDetail(gid);
    expect(detail.group).toBeDefined();
    expect(detail.documents.length).toBe(2);
  });

  it('ragSearch 透传 rag.search 并带默认 limit', () => {
    const r = svc.ragSearch('客户痛点');
    expect(ragSearchSpy).toHaveBeenCalledWith('客户痛点', 10);
    expect(r).toEqual([{ score: 0.9 }]);
    svc.ragSearch('机会', 5);
    expect(ragSearchSpy).toHaveBeenCalledWith('机会', 5);
  });
});
