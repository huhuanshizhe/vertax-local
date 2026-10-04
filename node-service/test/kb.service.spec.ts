import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, schema } from '../src/db/index.js';
import { nowIso, toJson } from '../src/common/json.js';
import { JobsService } from '../src/queue/jobs.service.js';
import { KbService } from '../src/kb/kb.service.js';
import { RagService } from '../src/kb/rag.service.js';
import { RemoteParserClient } from '../src/kb/remote-parser.client.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from './helpers/temp-db.js';

describe('KbService', () => {
  let tmp: TempDbHandle;
  let svc: KbService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-kb-');
    seedTaskSettings({ kbEnabled: true });
    const rag = new RagService();
    rag.ensureSchema();
    svc = new KbService(new JobsService(), new RemoteParserClient(), rag);
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it('listDocuments; getSummary; getChunks; evidence list/filter/patch/delete', () => {
    const now = nowIso();
    const docId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    getDb()
      .insert(schema.kbDocuments)
      .values({
        id: docId,
        title: '单元测试资料',
        fileName: 'unit.pdf',
        uploadStatus: 'ready',
        parseStatus: 'ready',
        summarizeStatus: 'ready',
        mergeStatus: 'ready',
        status: 'ready',
        progress: 1,
        sourceType: 'upload',
        isDuplicateUpload: false,
        contentText: '正文',
        summaryContent: '这是总结',
        chunkCount: 1,
        evidenceStatus: 'ready',
        evidenceCount: 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    getDb()
      .insert(schema.kbChunks)
      .values({
        id: 'chunk-unit-1',
        documentId: docId,
        chunkIndex: 0,
        content: '片段内容一',
        createdAt: now,
      })
      .run();

    getDb()
      .insert(schema.kbSummaries)
      .values({
        id: 'sum-unit-1',
        documentId: docId,
        version: 1,
        summaryContent: '表内总结',
        createdAt: now,
      })
      .run();

    const evidenceId = 'ev-unit-1';
    getDb()
      .insert(schema.evidence)
      .values({
        id: evidenceId,
        title: '产品痛点证据',
        content: '客户反馈交付周期长',
        type: 'pain_point',
        sourceLocator: toJson({ kbDocumentId: docId }),
        assetId: docId,
        tags: '[]',
        status: 'active',
        metadata: '{}',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const docs = svc.listDocuments();
    expect(docs.some((d: { id: string }) => d.id === docId)).toBe(true);

    const summary = svc.getSummary(docId);
    expect(summary.summary_content).toBeTruthy();

    const chunks = svc.getChunks(docId);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    expect(chunks[0].content || chunks[0]).toBeTruthy();

    const evList = svc.listEvidence({ search: '痛点', type: 'pain_point', document_id: docId });
    expect(evList.items.some((e: { id: string }) => e.id === evidenceId)).toBe(true);

    const patched = svc.patchEvidence(evidenceId, { title: '产品痛点证据-已编辑' });
    expect(patched.title).toContain('已编辑');

    svc.deleteEvidence(evidenceId);
    expect(() => svc.getEvidence(evidenceId)).toThrow();
  });
});
