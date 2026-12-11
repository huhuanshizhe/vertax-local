import { afterEach, beforeEach, describe, expect, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../../db/index.js';
import { nowIso } from '../../common/json.js';
import { ScannersScheduler } from '../scanners.scheduler.js';
import { parseSchedulerAnchorDelayMs } from '../schedule-recurring.js';
import {
  resetTimedScanOnStartup,
} from '../scan-timing.js';
import { getOrCreateSettings, upsertCandidateFromDiscovery } from '../../radar/radar.repository.js';
import { JOB_NAMES } from '../../queue/queue.constants.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

/**
 * ScannersScheduler 守卫/分支补测：
 * 不调 onModuleInit（避免真实定时器/锚点），直接驱动 private scan 方法。
 * 真跑 DB 开关与 due 判断；昂贵末端（BullMQ enqueue、license 评估、social 扫描）全部 mock。
 */
describe('ScannersScheduler 守卫与分支（mock 末端 enqueue / license / social）', () => {
  let tmp: TempDbHandle;
  let enqueue: ReturnType<typeof vi.fn>;
  let evaluateExpiry: ReturnType<typeof vi.fn>;
  let refreshCampaignStatuses: ReturnType<typeof vi.fn>;
  let isSocialAutoGenerateEnabled: ReturnType<typeof vi.fn>;
  let scanPregenerateContentPrompts: ReturnType<typeof vi.fn>;
  let isSocialAutoPublishEnabled: ReturnType<typeof vi.fn>;
  let scanDueBrowserPublish: ReturnType<typeof vi.fn>;
  let scheduler: ScannersScheduler;
  let dateSpy: ReturnType<typeof vi.spyOn> | null = null;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-sched-');
    seedTaskSettings({});
    enqueue = vi.fn(async () => ({}));
    evaluateExpiry = vi.fn();
    refreshCampaignStatuses = vi.fn(() => ({ checked: 0, updated: 0 }));
    isSocialAutoGenerateEnabled = vi.fn(() => false);
    scanPregenerateContentPrompts = vi.fn(async () => ({ checked: 0, enqueued: 0, skipped: 0 }));
    isSocialAutoPublishEnabled = vi.fn(() => false);
    scanDueBrowserPublish = vi.fn(async () => ({ checked: 0, enqueued: 0, skipped: 0 }));
    scheduler = new ScannersScheduler(
      { enqueue } as never,
      { evaluateExpiry } as never,
      {
        refreshCampaignStatuses,
        isSocialAutoGenerateEnabled,
        scanPregenerateContentPrompts,
        isSocialAutoPublishEnabled,
        scanDueBrowserPublish,
      } as never,
    );
  });

  afterEach(() => {
    dateSpy?.mockRestore();
    dateSpy = null;
    cleanupTempDb(tmp);
  });

  /** 把某 timed scan 推进到到期：先按真实 now 重置，再把 Date.now 快进到到期点之后。 */
  function makeDue(name: 'enrichment' | 'contact_search' | 'dossier', periodMs = 60_000) {
    const base = Date.now();
    resetTimedScanOnStartup(name, periodMs, 0);
    dateSpy = vi.spyOn(Date, 'now').mockReturnValue(base + periodMs + 1_000);
  }

  // ── discoveryScan ──────────────────────────────────────────────────────
  it('discoveryScan：discovery 开关关 → 不入队', async () => {
    seedTaskSettings({ discoveryEnabled: false });
    await (scheduler as unknown as { discoveryScan(): Promise<void> }).discoveryScan();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('discoveryScan：到期且开关开 → 入队 RADAR_DISCOVER', async () => {
    seedTaskSettings({ discoveryEnabled: true });
    const settings = getOrCreateSettings();
    getDb()
      .update(schema.pyRadarDiscoverySettings)
      .set({ discoveryNextRunAt: new Date(Date.now() - 60_000).toISOString(), updatedAt: nowIso() })
      .where(eq(schema.pyRadarDiscoverySettings.id, settings.id))
      .run();
    await (scheduler as unknown as { discoveryScan(): Promise<void> }).discoveryScan();
    expect(enqueue).toHaveBeenCalledWith(JOB_NAMES.RADAR_DISCOVER, { triggerSource: 'scheduler' });
  });

  // ── enrichmentScan ────────────────────────────────────────────────────
  it('enrichmentScan：discoveryInfo 关 → 不入队', async () => {
    seedTaskSettings({ discoveryInfoEnabled: false });
    await (scheduler as unknown as { enrichmentScan(): Promise<void> }).enrichmentScan();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('enrichmentScan：开关开但未到期（未 reset）→ 不入队', async () => {
    seedTaskSettings({ discoveryInfoEnabled: true });
    await (scheduler as unknown as { enrichmentScan(): Promise<void> }).enrichmentScan();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('enrichmentScan：到期且有 pending_enrichment candidate → 逐个入队 RADAR_ENRICH', async () => {
    seedTaskSettings({ discoveryInfoEnabled: true });
    makeDue('enrichment');
    upsertCandidateFromDiscovery({ name: 'WeldTech GmbH', website: 'https://weldtech.de', country: 'DE' });
    await (scheduler as unknown as { enrichmentScan(): Promise<void> }).enrichmentScan();
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(
      JOB_NAMES.RADAR_ENRICH,
      expect.objectContaining({ candidateId: expect.any(String) }),
      expect.objectContaining({ jobId: expect.stringContaining('radar-enrich-') }),
    );
  });

  // ── contactSearchScan / dossierScan ─────────────────────────────────────
  it('contactSearchScan：discoveryInfo 关 → 不入队', async () => {
    seedTaskSettings({ discoveryInfoEnabled: false });
    await (scheduler as unknown as { contactSearchScan(): Promise<void> }).contactSearchScan();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('contactSearchScan：开关开但未到期 → 不入队', async () => {
    seedTaskSettings({ discoveryInfoEnabled: true });
    await (scheduler as unknown as { contactSearchScan(): Promise<void> }).contactSearchScan();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('dossierScan：discoveryInfo 关 → 不入队', async () => {
    seedTaskSettings({ discoveryInfoEnabled: false });
    await (scheduler as unknown as { dossierScan(): Promise<void> }).dossierScan();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('dossierScan：开关开但未到期 → 不入队', async () => {
    seedTaskSettings({ discoveryInfoEnabled: true });
    await (scheduler as unknown as { dossierScan(): Promise<void> }).dossierScan();
    expect(enqueue).not.toHaveBeenCalled();
  });

  // ── kbPendingScan ───────────────────────────────────────────────────────
  it('kbPendingScan：kb 开关关 → 不入队', async () => {
    seedTaskSettings({ kbEnabled: false });
    await (scheduler as unknown as { kbPendingScan(): Promise<void> }).kbPendingScan();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('kbPendingScan：有 parseStatus=pending 文档 → 入队 KB_PARSE', async () => {
    seedTaskSettings({ kbEnabled: true });
    const now = nowIso();
    getDb()
      .insert(schema.kbDocuments)
      .values({
        id: 'doc-sched-1',
        title: '待解析资料',
        fileName: 'a.pdf',
        uploadStatus: 'ready',
        parseStatus: 'pending',
        summarizeStatus: 'none',
        mergeStatus: 'none',
        status: 'ready',
        progress: 0,
        sourceType: 'file',
        isDuplicateUpload: false,
        contentText: '',
        summaryContent: '',
        chunkCount: 0,
        evidenceStatus: 'untracked',
        evidenceCount: 0,
        sourceFileHash: 'hash-sched',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    await (scheduler as unknown as { kbPendingScan(): Promise<void> }).kbPendingScan();
    expect(enqueue).toHaveBeenCalledWith(
      JOB_NAMES.KB_PARSE,
      { documentId: 'doc-sched-1' },
      expect.objectContaining({ jobId: 'kb-parse-doc-sched-1' }),
    );
  });

  // ── licenseCheck ───────────────────────────────────────────────────────
  it('licenseCheck：正常调用 evaluateExpiry；抛错被吞不向外抛', () => {
    expect(() =>
      (scheduler as unknown as { licenseCheck(): void }).licenseCheck(),
    ).not.toThrow();
    expect(evaluateExpiry).toHaveBeenCalledTimes(1);

    evaluateExpiry.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    expect(() =>
      (scheduler as unknown as { licenseCheck(): void }).licenseCheck(),
    ).not.toThrow();
  });

  // ── campaignStatusRefresh ───────────────────────────────────────────────
  it('campaignStatusRefresh：透传 refreshCampaignStatuses，updated 多少都不抛', () => {
    refreshCampaignStatuses.mockReturnValue({ checked: 3, updated: 2 });
    expect(() =>
      (scheduler as unknown as { campaignStatusRefresh(): void }).campaignStatusRefresh(),
    ).not.toThrow();
    expect(refreshCampaignStatuses).toHaveBeenCalledTimes(1);
  });

  // ── socialContentPregenerate ───────────────────────────────────────────
  it('socialContentPregenerate：自动生成关 → 不扫描', async () => {
    isSocialAutoGenerateEnabled.mockReturnValue(false);
    await (scheduler as unknown as { socialContentPregenerate(): Promise<void> }).socialContentPregenerate();
    expect(scanPregenerateContentPrompts).not.toHaveBeenCalled();
  });

  it('socialContentPregenerate：自动生成开 → 扫描预生成提示词', async () => {
    isSocialAutoGenerateEnabled.mockReturnValue(true);
    await (scheduler as unknown as { socialContentPregenerate(): Promise<void> }).socialContentPregenerate();
    expect(scanPregenerateContentPrompts).toHaveBeenCalledTimes(1);
  });

  // ── socialAutoPublish ───────────────────────────────────────────────────
  it('socialAutoPublish：自动发布关 → 不扫描', async () => {
    isSocialAutoPublishEnabled.mockReturnValue(false);
    await (scheduler as unknown as { socialAutoPublish(): Promise<void> }).socialAutoPublish();
    expect(scanDueBrowserPublish).not.toHaveBeenCalled();
  });

  it('socialAutoPublish：自动发布开 → 扫描到期浏览器发布', async () => {
    isSocialAutoPublishEnabled.mockReturnValue(true);
    await (scheduler as unknown as { socialAutoPublish(): Promise<void> }).socialAutoPublish();
    expect(scanDueBrowserPublish).toHaveBeenCalledTimes(1);
  });
});

describe('parseSchedulerAnchorDelayMs 纯函数（env 解析）', () => {
  const saved = process.env.SCHEDULER_STARTUP_DELAY_MS;
  afterEach(() => {
    if (saved === undefined) delete process.env.SCHEDULER_STARTUP_DELAY_MS;
    else process.env.SCHEDULER_STARTUP_DELAY_MS = saved;
  });

  it('未设置 → 默认 30000', () => {
    delete process.env.SCHEDULER_STARTUP_DELAY_MS;
    expect(parseSchedulerAnchorDelayMs()).toBe(30_000);
  });

  it('合法整数 → 原样返回', () => {
    process.env.SCHEDULER_STARTUP_DELAY_MS = '15000';
    expect(parseSchedulerAnchorDelayMs()).toBe(15_000);
  });

  it('小数 → 向下取整', () => {
    process.env.SCHEDULER_STARTUP_DELAY_MS = '15000.9';
    expect(parseSchedulerAnchorDelayMs()).toBe(15_000);
  });

  it('负数 → 回退默认', () => {
    process.env.SCHEDULER_STARTUP_DELAY_MS = '-5';
    expect(parseSchedulerAnchorDelayMs()).toBe(30_000);
  });

  it('非数字 / 空串 → 回退默认', () => {
    process.env.SCHEDULER_STARTUP_DELAY_MS = 'abc';
    expect(parseSchedulerAnchorDelayMs()).toBe(30_000);
    process.env.SCHEDULER_STARTUP_DELAY_MS = '';
    expect(parseSchedulerAnchorDelayMs()).toBe(30_000);
  });
});
