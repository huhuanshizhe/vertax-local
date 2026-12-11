import { afterEach, beforeEach, describe, expect } from 'vitest';
import { getDb, schema } from '../../db/index.js';
import { eq } from 'drizzle-orm';
import { setDiscoveryEnabled } from '../../common/task-guard.js';
import {
  acquireDiscoveryLock,
  countCandidates,
  countCandidatesByStatus,
  createDiscoveryRun,
  createEnrichmentRun,
  deductMonthlyLeads,
  deleteCandidates,
  getCandidate,
  getDiscoveryRun,
  getOrCreateSettings,
  listCandidates,
  markCandidateEnrichmentQueued,
  markDiscoveryRun,
  markEnrichmentRun,
  releaseDiscoveryLock,
  releaseEnrichmentLock,
  tryAcquireEnrichmentLock,
  updateCandidateFields,
  updateCandidateReview,
  upsertCandidateFromDiscovery,
} from '../radar.repository.js';
import { UNLIMITED_LEADS } from '../radar.constants.js';
import {
  cleanupTempDb,
  expectThrowDetail,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

describe('radar.repository candidate 裸表（喂临时库）', () => {
  let tmp: TempDbHandle;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-radar-cand-');
    seedTaskSettings({});
    setDiscoveryEnabled(false);
  });
  afterEach(() => {
    setDiscoveryEnabled(false);
    cleanupTempDb(tmp);
  });

  it('upsertCandidateFromDiscovery：空名称抛错；首次创建 created=true，二次幂等 created=false', () => {
    expectThrowDetail(() => upsertCandidateFromDiscovery({}), 'company name is required');
    const first = upsertCandidateFromDiscovery({ name: 'WeldTech GmbH', website: 'https://weldtech.de', country: 'DE' });
    expect(first.created).toBe(true);
    expect(first.candidate.companyName).toBe('WeldTech GmbH');
    const again = upsertCandidateFromDiscovery({ name: 'WeldTech GmbH', website: 'https://weldtech.de', country: 'DE' });
    expect(again.created).toBe(false);
    expect(again.candidate.id).toBe(first.candidate.id);
  });

  it('getCandidate：不存在返回 null', () => {
    expect(getCandidate('missing-id')).toBeNull();
  });

  it('countCandidates：总数 / status 过滤 / search 关键词过滤', () => {
    upsertCandidateFromDiscovery({ name: 'Alpha Robotics', country: 'DE' });
    upsertCandidateFromDiscovery({ name: 'Beta Welding', country: 'DE' });
    expect(countCandidates({})).toBe(2);
    expect(countCandidates({ status: 'pending_enrichment' })).toBe(2);
    expect(countCandidates({ search: 'Alpha' })).toBe(1);
    expect(countCandidates({ search: 'Nope' })).toBe(0);
  });

  it('countCandidatesByStatus：分桶计数并汇总 total', () => {
    upsertCandidateFromDiscovery({ name: 'Alpha', country: 'DE' });
    upsertCandidateFromDiscovery({ name: 'Beta', country: 'DE' });
    const counts = countCandidatesByStatus({});
    expect(counts.total).toBe(2);
    expect(counts.pending_enrichment).toBe(2);
  });

  it('listCandidates：返回映射，limit/offset 生效', () => {
    upsertCandidateFromDiscovery({ name: 'Alpha', country: 'DE' });
    upsertCandidateFromDiscovery({ name: 'Beta', country: 'DE' });
    const page = listCandidates({ limit: 1, offset: 0 });
    expect(page).toHaveLength(1);
    expect(page[0].companyName).toBeTruthy();
    const rest = listCandidates({ limit: 1, offset: 1 });
    expect(rest).toHaveLength(1);
    expect(rest[0].id).not.toBe(page[0].id);
  });

  it('updateCandidateReview：合法状态更新；非法状态抛错；excluded 写 excludedReason', () => {
    const { candidate } = upsertCandidateFromDiscovery({ name: 'Review Co', country: 'DE' });
    const reviewed = updateCandidateReview(candidate, 'candidate', '已纳入');
    expect(reviewed.status).toBe('candidate');
    expect(reviewed.reviewNote).toBe('已纳入');

    const excluded = updateCandidateReview(getCandidate(candidate.id)!, 'excluded', null, '重复');
    expect(excluded.status).toBe('excluded');
    expect(excluded.excludedReason).toBe('重复');

    expectThrowDetail(() => updateCandidateReview(getCandidate(candidate.id)!, 'bogus'), '无效的候选状态');
  });

  it('updateCandidateFields：映射 company_name/website/tier/emails/phones；非法 tier 置 null；不存在返回 null', () => {
    const { candidate } = upsertCandidateFromDiscovery({ name: 'Fields Co', country: 'DE' });
    const updated = updateCandidateFields(candidate.id, {
      company_name: 'Fields GmbH',
      website: 'https://fields.example',
      tier: 'A',
      emails: ['a@fields.example', '  '],
      phones: ['+49 123'],
    });
    expect(updated!.companyName).toBe('Fields GmbH');
    expect(updated!.website).toBe('https://fields.example');
    expect(updated!.tier).toBe('A');
    expect(updated!.emails).toContain('a@fields.example');
    expect(updated!.phones).toContain('+49 123');

    const badTier = updateCandidateFields(candidate.id, { tier: 'X' });
    expect(badTier!.tier).toBeNull();
    expect(updateCandidateFields('missing', { company_name: 'x' })).toBeNull();
  });

  it('deleteCandidates：删除返回 deletedCount/deletedIds，缺失进 missingIds；空入参全 missing', () => {
    const { candidate } = upsertCandidateFromDiscovery({ name: 'Delete Me', country: 'DE' });
    const res = deleteCandidates([candidate.id]);
    expect(res.deletedCount).toBe(1);
    expect(res.deletedIds).toContain(candidate.id);
    expect(getCandidate(candidate.id)).toBeNull();

    const empty = deleteCandidates([]);
    expect(empty.deletedCount).toBe(0);
    expect(empty.missingIds).toEqual([]);
  });
});

describe('radar.repository discovery run / 锁（喂临时库）', () => {
  let tmp: TempDbHandle;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-radar-drun-');
    seedTaskSettings({});
    setDiscoveryEnabled(false);
  });
  afterEach(() => {
    setDiscoveryEnabled(false);
    cleanupTempDb(tmp);
  });

  it('createDiscoveryRun + markDiscoveryRun：queued→running→completed 写起止时间；不存在返回 null', () => {
    const run = createDiscoveryRun('default', 'manual', { q: 'welding' });
    expect(run.status).toBe('queued');
    expect(getDiscoveryRun(run.id)!.id).toBe(run.id);

    const running = markDiscoveryRun(run.id, { status: 'running', taskId: 't-1' });
    expect(running!.status).toBe('running');
    expect(running!.startedAt).toBeTruthy();

    const done = markDiscoveryRun(run.id, { status: 'completed', stats: { fetched: 3 } });
    expect(done!.status).toBe('completed');
    expect(done!.finishedAt).toBeTruthy();
    expect(markDiscoveryRun('missing', { status: 'failed' })).toBeNull();
  });

  it('acquireDiscoveryLock / releaseDiscoveryLock：写锁、清 nextRunAt，释放清 token', () => {
    const settings = getOrCreateSettings('default');
    acquireDiscoveryLock(settings.id, 'lock-token-1');
    const locked = getDb().select().from(schema.pyRadarDiscoverySettings).where(eq(schema.pyRadarDiscoverySettings.id, settings.id)).get()!;
    expect(locked.discoveryLockToken).toBe('lock-token-1');
    expect(locked.discoveryNextRunAt).toBeNull();

    releaseDiscoveryLock(settings.id, { error: null });
    const released = getDb().select().from(schema.pyRadarDiscoverySettings).where(eq(schema.pyRadarDiscoverySettings.id, settings.id)).get()!;
    expect(released.discoveryLockToken).toBeNull();
    expect(released.lastDiscoveryFinishedAt).toBeTruthy();
  });
});

describe('radar.repository enrichment run / 锁（喂临时库）', () => {
  let tmp: TempDbHandle;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-radar-ern-');
    seedTaskSettings({});
    setDiscoveryEnabled(false);
  });
  afterEach(() => {
    setDiscoveryEnabled(false);
    cleanupTempDb(tmp);
  });

  it('createEnrichmentRun + markEnrichmentRun：queued→running→completed；不存在返回 null', () => {
    const { candidate } = upsertCandidateFromDiscovery({ name: 'Enrich Co', country: 'DE' });
    const run = createEnrichmentRun(candidate, 'manual', 'full');
    expect(run.status).toBe('queued');
    const running = markEnrichmentRun(run.id, { status: 'running' });
    expect(running!.startedAt).toBeTruthy();
    const done = markEnrichmentRun(run.id, { status: 'completed', stats: { contacts: 2 } });
    expect(done!.status).toBe('completed');
    expect(done!.finishedAt).toBeTruthy();
    expect(markEnrichmentRun('missing', { status: 'failed' })).toBeNull();
  });

  it('tryAcquireEnrichmentLock：首次获锁，TTL 内重复获取返回 null；release 清锁写联系人', () => {
    const { candidate } = upsertCandidateFromDiscovery({ name: 'Lock Co', country: 'DE' });
    const first = tryAcquireEnrichmentLock(candidate.id, 'tok-A');
    expect(first!.enrichmentLockToken).toBe('tok-A');
    expect(tryAcquireEnrichmentLock(candidate.id, 'tok-B')).toBeNull();

    releaseEnrichmentLock(candidate.id, { status: 'completed', emails: ['hi@lock.co'], phones: [] });
    const released = getCandidate(candidate.id)!;
    expect(released.enrichmentLockToken).toBeNull();
    expect(released.enrichmentStatus).toBe('completed');
    expect(released.emails).toContain('hi@lock.co');
  });

  it('markCandidateEnrichmentQueued：enrichmentStatus 置 queued', () => {
    const { candidate } = upsertCandidateFromDiscovery({ name: 'Queued Co', country: 'DE' });
    markCandidateEnrichmentQueued(candidate.id);
    expect(getCandidate(candidate.id)!.enrichmentStatus).toBe('queued');
  });
});

describe('radar.repository 配额 deductMonthlyLeads（喂临时库）', () => {
  let tmp: TempDbHandle;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-radar-quota-');
    seedTaskSettings({});
    setDiscoveryEnabled(false);
  });
  afterEach(() => {
    setDiscoveryEnabled(false);
    cleanupTempDb(tmp);
  });

  it('inserted<=0：不扣减返回原余量；无限额返回 unlimited', () => {
    const zero = deductMonthlyLeads(0);
    expect(zero.quotaDeducted).toBe(0);
    expect(zero.unlimited).toBe(true);

    const s = getOrCreateSettings('default');
    getDb().update(schema.pyRadarDiscoverySettings).set({ monthlyLeadsRemaining: 5 }).where(eq(schema.pyRadarDiscoverySettings.id, s.id)).run();
    const noOp = deductMonthlyLeads(0);
    expect(noOp.quotaRemainingAfter).toBe(5);
  });

  it('有限额：扣减后剩余；扣到 0 且启用时自动停用 disabled=true', () => {
    const s = getOrCreateSettings('default');
    getDb().update(schema.pyRadarDiscoverySettings).set({ monthlyLeadsRemaining: 5 }).where(eq(schema.pyRadarDiscoverySettings.id, s.id)).run();
    const after3 = deductMonthlyLeads(3);
    expect(after3.quotaDeducted).toBe(3);
    expect(after3.quotaRemainingAfter).toBe(2);
    expect(after3.unlimited).toBe(false);

    setDiscoveryEnabled(true);
    const last = deductMonthlyLeads(2);
    expect(last.quotaRemainingAfter).toBe(0);
    expect(last.disabled).toBe(true);
  });

  it('默认无限额：deductMonthlyLeads 不扣减', () => {
    const r = deductMonthlyLeads(4);
    expect(r.unlimited).toBe(true);
    expect(r.quotaRemainingAfter).toBe(UNLIMITED_LEADS);
  });
});
