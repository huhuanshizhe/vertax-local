import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, schema } from '../src/db/index.js';
import { nowIso } from '../src/common/json.js';
import { JobsService } from '../src/queue/jobs.service.js';
import { OutreachService } from '../src/outreach/outreach.service.js';
import { RadarService } from '../src/radar/radar.service.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedOwnerUser,
  seedTaskSettings,
  type TempDbHandle,
} from './helpers/temp-db.js';

function seedCandidate(opts: {
  id: string;
  name: string;
  status?: string;
  tier?: string | null;
}): void {
  const now = nowIso();
  getDb()
    .insert(schema.pyRadarCandidates)
    .values({
      id: opts.id,
      candidateHash: `hash-${opts.id}`,
      companyName: opts.name,
      normalizedName: opts.name.toLowerCase(),
      status: opts.status || 'pending_review',
      tier: opts.tier ?? 'B',
      confidence: 0.5,
      matchReasons: '[]',
      dataGaps: '[]',
      emails: '[]',
      phones: '[]',
      rawPayload: '{}',
      enrichmentStatus: 'pending',
      createdAt: now,
      updatedAt: now,
      lastDiscoveredAt: now,
    })
    .run();
}

describe('RadarService', () => {
  let tmp: TempDbHandle;
  let svc: RadarService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-radar-');
    seedOwnerUser();
    seedTaskSettings({ discoveryEnabled: true });
    const jobs = new JobsService();
    const outreach = new OutreachService(jobs);
    svc = new RadarService(jobs, outreach);
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it('getWorkspace returns recent discovery fields and counts', () => {
    const now = nowIso();
    getDb()
      .insert(schema.pyRadarDiscoveryRuns)
      .values({
        id: 'run-unit-1',
        profileKey: 'default',
        triggerSource: 'manual',
        status: 'completed',
        querySnapshot: '{}',
        stats: '{"stub":true}',
        createdAt: now,
        updatedAt: now,
        finishedAt: now,
      })
      .run();
    seedCandidate({ id: 'cand-ws-1', name: 'Workspace Co', status: 'pending_review' });

    const ws = svc.getWorkspace();
    expect(ws.discovery).toBeTruthy();
    expect(ws.discovery.enabled).toBe(true);
    expect(Array.isArray(ws.recentDiscoveryRuns)).toBe(true);
    expect(ws.recentDiscoveryRuns.some((r: { id: string }) => r.id === 'run-unit-1')).toBe(true);
    expect(ws.counts).toBeTruthy();
    expect(Array.isArray(ws.recentContactSearchTasks)).toBe(true);
    expect(Array.isArray(ws.recentDossierTasks)).toBe(true);
  });

  it('patchDiscoverySettings pause/resume and interval', () => {
    let ws = svc.patchDiscoverySettings({ enabled: false });
    expect(ws.discovery.enabled).toBe(false);
    ws = svc.patchDiscoverySettings({ enabled: true, intervalMinutes: 45 });
    expect(ws.discovery.enabled).toBe(true);
    expect(ws.discovery.intervalMinutes).toBe(45);
  });

  it('listCandidates filters by status and tier; getCandidate detail', () => {
    seedCandidate({ id: 'cand-a', name: 'Alpha Vet', status: 'pending_review', tier: 'A' });
    seedCandidate({ id: 'cand-b', name: 'Beta Clinic', status: 'excluded', tier: 'C' });

    const all = svc.listCandidates({ limit: 50, offset: 0 });
    expect(all.candidates.length).toBeGreaterThanOrEqual(2);

    const filtered = svc.listCandidates({ status: 'excluded', tier: 'C', limit: 50, offset: 0 });
    expect(filtered.candidates.every((c: { status: string }) => c.status === 'excluded')).toBe(true);
    expect(filtered.candidates.some((c: { id: string }) => c.id === 'cand-b')).toBe(true);

    const search = svc.listCandidates({ search: 'Alpha', limit: 50, offset: 0 });
    expect(search.candidates.some((c: { companyName: string }) => c.companyName.includes('Alpha'))).toBe(
      true,
    );

    const detail = svc.getCandidate('cand-a');
    expect(detail.id).toBe('cand-a');
    expect(detail.companyName).toBe('Alpha Vet');
  });

  it('reviewCandidate follow-up and exclude; updateCandidate tier', () => {
    seedCandidate({ id: 'cand-rev', name: 'Review Co', status: 'pending_review', tier: 'B' });

    const followed = svc.reviewCandidate('cand-rev', { status: 'candidate', note: '跟进' });
    expect(followed.status).toBe('candidate');

    seedCandidate({ id: 'cand-ex', name: 'Exclude Co', status: 'pending_review' });
    const excluded = svc.reviewCandidate('cand-ex', {
      status: 'excluded',
      reason: '不匹配',
    });
    expect(excluded.status).toBe('excluded');
    expect(excluded.excludedReason).toBe('不匹配');

    const tiered = svc.updateCandidate('cand-rev', { tier: 'A' });
    expect(tiered.tier).toBe('A');
  });
});
