import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { nowIso } from '../../common/json.js';
import { JobsService } from '../../queue/jobs.service.js';
import { KbService } from '../kb.service.js';
import { RagService } from '../rag.service.js';
import { RemoteParserClient } from '../remote-parser.client.js';
import { chatText } from '../../agent/llm.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

vi.mock('../../agent/llm.js', () => ({ chatText: vi.fn() }));
const mockChatText = vi.mocked(chatText);

/** handleParseJob 内的 AI 总结生成：成功写入 summaryContent，LLM 失败降级为 failed 但不阻断解析。 */
describe('KbService.handleParseJob AI 总结生成', () => {
  let tmp: TempDbHandle;
  let svc: KbService;
  let parser: { parseFile: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    tmp = prepareTempDb('vertax-kb-summary-');
    seedTaskSettings({ kbEnabled: true });
    mockChatText.mockReset();
    parser = {
      parseFile: vi.fn(async () => ({
        success: true,
        text: '这是一份关于企业获客方法论的较长正文，涵盖线索挖掘、触达节奏与转化跟进的核心要点，用于知识库归档。'.repeat(3),
      })),
    };
    const jobs = {
      cancelByDocumentId: vi.fn(async () => 0),
      enqueue: vi.fn(async () => ({})),
    } as unknown as JobsService;
    const rag = {
      deleteByDocumentId: vi.fn(),
      upsertChunk: vi.fn(async () => 0),
    } as unknown as RagService;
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

  it('chatText 成功时写入 summaryContent 并标记 summarize done', async () => {
    mockChatText.mockResolvedValue('这是文档的 AI 摘要。');
    const id = insertDoc();

    await svc.handleParseJob(id);

    const row = getDb()
      .select()
      .from(schema.kbDocuments)
      .where(eq(schema.kbDocuments.id, id))
      .get();
    expect(row?.parseStatus).toBe('done');
    expect(row?.summarizeStatus).toBe('done');
    expect(row?.status).toBe('ready');
    expect(row?.summaryContent).toBe('这是文档的 AI 摘要。');
    expect(mockChatText).toHaveBeenCalledTimes(1);
    // getSummary 透出
    expect(svc.getSummary(id).summary_content).toBe('这是文档的 AI 摘要。');
  });

  it('chatText 抛错时降级为 summarize failed，但解析仍 ready、不写空摘要', async () => {
    mockChatText.mockRejectedValue(new Error('llm down'));
    const id = insertDoc();

    await svc.handleParseJob(id);

    const row = getDb()
      .select()
      .from(schema.kbDocuments)
      .where(eq(schema.kbDocuments.id, id))
      .get();
    expect(row?.parseStatus).toBe('done');
    expect(row?.status).toBe('ready');
    expect(row?.summarizeStatus).toBe('failed');
    expect(row?.summaryContent == null || row?.summaryContent === '').toBe(true);
  });
});
