import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { isDiscoveryInfoEnabled } from '../common/task-guard.js';
import { nowIso, parseJson, toJson } from '../common/json.js';
import { getDb, schema } from '../db/index.js';
import {
  findCandidateOpportunities,
  searchCandidateIntelligence,
  type OpportunityItem,
} from '../outreach/candidate-intelligence.js';
import * as outreachRepo from '../outreach/outreach.repository.js';
import {
  collectCandidateContactData,
  normalizeContactEmails,
  sanitizePhoneCandidates,
} from './enrichment-contacts.js';
import * as repo from './radar.repository.js';

const logger = new Logger('RadarEnrichmentRun');

type CandidateRow = typeof schema.pyRadarCandidates.$inferSelect;

function normalizeScore(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value > 1) return Math.max(0, Math.min(value / 100, 1));
  return Math.max(0, Math.min(value, 1));
}

export function buildActivityScore(
  candidate: CandidateRow,
  contacts: Array<Record<string, unknown>>,
  opportunities: OpportunityItem[],
  intelligence: Record<string, unknown>,
): Record<string, number> {
  let funding = 0;
  let news = 40;
  let opportunity = 0;
  let contact = 0;

  const fundingSignal =
    intelligence.funding && typeof intelligence.funding === 'object' && !Array.isArray(intelligence.funding)
      ? (intelligence.funding as Record<string, unknown>)
      : {};
  const newsSignal =
    intelligence.news && typeof intelligence.news === 'object' && !Array.isArray(intelligence.news)
      ? (intelligence.news as Record<string, unknown>)
      : {};
  const competitorsSignal =
    intelligence.competitors &&
    typeof intelligence.competitors === 'object' &&
    !Array.isArray(intelligence.competitors)
      ? (intelligence.competitors as Record<string, unknown>)
      : {};

  const fundingSummary = String(fundingSignal.summary || '').trim();
  if (fundingSummary && fundingSummary !== '数据待补充') funding += 50;
  funding += Math.min(50, (Array.isArray(fundingSignal.details) ? fundingSignal.details.length : 0) * 15);

  const newsSummary = String(newsSignal.summary || '').trim();
  if (newsSummary && newsSummary !== '数据待补充') news += 30;
  news += Math.min(30, (Array.isArray(newsSignal.highlights) ? newsSignal.highlights.length : 0) * 10);
  const competitorsSummary = String(competitorsSignal.summary || '').trim();
  if (competitorsSummary && competitorsSummary !== '数据待补充') news += 10;

  opportunity += Math.min(100, opportunities.length * 25);
  if (opportunities.some((item) => String(item.deadline || '').trim())) {
    opportunity = Math.min(100, opportunity + 15);
  }

  const candidateEmails = parseJson<string[]>(candidate.emails, []);
  const candidatePhones = parseJson<string[]>(candidate.phones, []);
  if (contacts.length) {
    contact += Math.min(70, contacts.length * 20);
    if (contacts.some((item) => String(item.email || '').trim())) contact += 20;
    if (contacts.some((item) => String(item.phone || '').trim())) contact += 10;
  } else {
    if (candidateEmails.length) contact += 35;
    if (candidatePhones.length) contact += 25;
  }

  funding = Math.min(100, funding);
  news = Math.min(100, news);
  opportunity = Math.min(100, opportunity);
  contact = Math.min(100, contact);
  const overall = Math.round(funding * 0.3 + news * 0.25 + opportunity * 0.25 + contact * 0.2);

  return {
    fundingSignal: funding,
    newsSignal: news,
    opportunitySignal: opportunity,
    contactSignal: contact,
    overallScore: overall,
  };
}

function loadImportedOutreachContacts(candidate: CandidateRow): Array<Record<string, unknown>> {
  if (candidate.importedToType !== 'ProspectCompany' || !candidate.importedToId) return [];
  const company = outreachRepo.getProspectCompanyRow(candidate.importedToId);
  if (!company) return [];
  const contacts = outreachRepo.listProspectContacts(company.id);
  return contacts.map((contact) => ({
    name: contact.name,
    role: contact.role,
    department: contact.department,
    seniority: contact.seniority,
    email: contact.email,
    phone: contact.phone,
    linkedInUrl: contact.linkedInUrl,
    sourceUrl: contact.sourceUrl,
    companyId: company.id,
  }));
}

function persistCandidateIntelligence(
  candidate: CandidateRow,
  opts: {
    emails: string[];
    phones: string[];
    opportunities: OpportunityItem[];
    intelligence: Record<string, unknown>;
    activityScore: Record<string, number>;
    sourceErrors: Record<string, unknown>;
  },
): CandidateRow {
  const rawPayload = parseJson<Record<string, unknown>>(candidate.rawPayload, {});
  const existingIntelligence =
    rawPayload.intelligence &&
    typeof rawPayload.intelligence === 'object' &&
    !Array.isArray(rawPayload.intelligence)
      ? (rawPayload.intelligence as Record<string, unknown>)
      : {};

  const intelligence = opts.intelligence;
  const updatedRawPayload = {
    ...rawPayload,
    intelligence: {
      ...existingIntelligence,
      ...intelligence,
    },
    opportunities: opts.opportunities,
    activityScore: opts.activityScore,
    intelligenceMeta: {
      completedAt: nowIso(),
      sourceErrors: opts.sourceErrors,
    },
  };

  const fundingSummary = String(
    ((intelligence.funding as Record<string, unknown> | undefined)?.summary as string) || '',
  ).trim();
  const newsSummary = String(
    ((intelligence.news as Record<string, unknown> | undefined)?.summary as string) || '',
  ).trim();
  const competitorSummary = String(
    ((intelligence.competitors as Record<string, unknown> | undefined)?.summary as string) || '',
  ).trim();
  const fundingGap = !fundingSummary || fundingSummary === '数据待补充';
  const newsGap = !newsSummary || newsSummary === '数据待补充';
  const competitorGap = !competitorSummary || competitorSummary === '数据待补充';

  const removedGaps = new Set([
    '商机情报待获取',
    '融资/财务动态待获取',
    '新闻动态待获取',
    '竞品态势待获取',
    '联系方式待获取',
  ]);
  const dataGaps = parseJson<string[]>(candidate.dataGaps, []).filter(
    (item) => typeof item === 'string' && item.trim() && !removedGaps.has(item),
  );
  if (!opts.opportunities.length) dataGaps.push('商机情报待获取');
  if (fundingGap) dataGaps.push('融资/财务动态待获取');
  if (newsGap) dataGaps.push('新闻动态待获取');
  if (competitorGap) dataGaps.push('竞品态势待获取');

  const currentEmails = normalizeContactEmails(
    parseJson<string[]>(candidate.emails, []).filter((item) => typeof item === 'string'),
  );
  const currentPhones = sanitizePhoneCandidates(
    candidate,
    parseJson<string[]>(candidate.phones, []).filter((item) => typeof item === 'string'),
  );
  const mergedEmails = normalizeContactEmails([...currentEmails, ...opts.emails]);
  const mergedPhones = sanitizePhoneCandidates(candidate, [...currentPhones, ...opts.phones]);
  if (!mergedEmails.length && !mergedPhones.length) dataGaps.push('联系方式待获取');

  const confidence = normalizeScore(opts.activityScore.overallScore);
  const now = nowIso();
  let nextStatus = candidate.status;
  if (candidate.status === 'pending_enrichment' && (mergedEmails.length || mergedPhones.length)) {
    nextStatus = 'pending_review';
  }

  getDb()
    .update(schema.pyRadarCandidates)
    .set({
      confidence,
      rawPayload: toJson(updatedRawPayload),
      dataGaps: toJson([...new Set(dataGaps)].sort()),
      emails: toJson(mergedEmails),
      phones: toJson(mergedPhones),
      enrichmentLockToken: null,
      enrichmentLockedAt: null,
      enrichmentStatus: 'completed',
      enrichmentError: null,
      lastEnrichedAt: now,
      status: nextStatus,
      updatedAt: now,
    })
    .where(eq(schema.pyRadarCandidates.id, candidate.id))
    .run();

  return repo.getCandidate(candidate.id)!;
}

export async function runCandidateIntelligencePipeline(
  candidate: CandidateRow,
): Promise<[CandidateRow, Record<string, unknown>]> {
  const contacts = loadImportedOutreachContacts(candidate);
  const opportunitiesResult = await findCandidateOpportunities(candidate);
  const intelligence = await searchCandidateIntelligence(candidate);
  const contactData = await collectCandidateContactData(candidate);

  const opportunities = opportunitiesResult.opportunities || [];
  const sourceErrors = {
    contacts: (contactData.stats.sourceErrors as Record<string, unknown>) || {},
    opportunities: opportunitiesResult.sourceErrors || {},
    intelligence: (intelligence.sourceErrors as Record<string, unknown>) || {},
  };

  const activityScore = buildActivityScore(candidate, contacts, opportunities, intelligence);
  const persisted = persistCandidateIntelligence(candidate, {
    emails: contactData.emails,
    phones: contactData.phones,
    opportunities,
    intelligence,
    activityScore,
    sourceErrors,
  });

  const stats = {
    companyName: candidate.companyName,
    ...contactData.stats,
    contactCount: contacts.length,
    opportunityCount: opportunities.length,
    sourceErrors,
    activityScore,
  };
  return [persisted, stats];
}

export async function executeEnrichmentRun(opts: {
  runId?: string;
  candidateId: string;
  mode?: string;
  taskId?: string | null;
  lockToken?: string | null;
}): Promise<Record<string, unknown>> {
  const mode = opts.mode || 'merge';
  let runId = String(opts.runId || '');
  const candidateId = String(opts.candidateId || '');
  let taskId = opts.taskId || null;
  let lockToken = opts.lockToken || null;
  let acquiredInRun = false;

  if (!isDiscoveryInfoEnabled()) {
    if (lockToken) {
      const current = repo.getCandidate(candidateId);
      if (current?.enrichmentLockToken === lockToken) {
        repo.releaseEnrichmentLock(candidateId, {
          error: '获客情报任务已暂停，请在任务设置中开启',
          status: 'failed',
        });
      }
    }
    if (runId) {
      repo.markEnrichmentRun(runId, {
        status: 'completed',
        taskId: taskId || undefined,
        stats: { skipped: true, skipReason: 'discovery_info_disabled' },
      });
    }
    return {
      skipped: true,
      reason: 'discovery_info_disabled',
      candidateId,
      runId: runId || null,
    };
  }

  let candidate = repo.getCandidate(candidateId);
  let run = runId
    ? getDb().select().from(schema.pyRadarEnrichmentRuns).where(eq(schema.pyRadarEnrichmentRuns.id, runId)).get()
    : null;

  if (run && !candidate) {
    repo.markEnrichmentRun(run.id, {
      status: 'completed',
      stats: { ...(parseJson<Record<string, unknown>>(run.stats, {}) || {}), candidateDeleted: true },
      error: undefined,
    });
    return {
      skipped: true,
      reason: 'candidate deleted before enrichment execution',
      candidateId,
      runId: run.id,
    };
  }

  if (!candidate) {
    return {
      skipped: true,
      reason: 'enrichment run or candidate not found',
      candidateId,
      runId: runId || null,
    };
  }

  if (!run) {
    run = repo.createEnrichmentRun(candidate, 'scheduler', mode);
    runId = run.id;
    repo.markCandidateEnrichmentQueued(candidateId);
  }

  taskId = taskId || run.taskId || '';

  const statusSnapshot = {
    isRunning: candidate.enrichmentStatus === 'running' || candidate.enrichmentStatus === 'queued',
    finishedAt: candidate.lastEnrichedAt,
    completedAt: candidate.lastEnrichedAt,
    taskId: run.taskId,
    requestId: run.id,
    startedAt: candidate.enrichmentLockedAt,
  };

  const sameTaskReplayed =
    !statusSnapshot.isRunning &&
    Boolean(statusSnapshot.finishedAt || statusSnapshot.completedAt) &&
    (statusSnapshot.taskId === taskId || statusSnapshot.requestId === String(run.id));
  const isManualRerun = String(taskId).startsWith('manual-');
  const persistedCompletionReplayed = !isManualRerun && Boolean(candidate.lastEnrichedAt);

  if (sameTaskReplayed || persistedCompletionReplayed) {
    logger.warn(
      `skip replayed candidate intelligence task: candidate_id=${candidateId} run_id=${runId} task_id=${taskId}`,
    );
    if (
      candidate.enrichmentStatus !== 'completed' ||
      candidate.enrichmentLockToken ||
      candidate.enrichmentLockedAt ||
      candidate.enrichmentError
    ) {
      getDb()
        .update(schema.pyRadarCandidates)
        .set({
          enrichmentLockToken: null,
          enrichmentLockedAt: null,
          enrichmentStatus: 'completed',
          enrichmentError: null,
          updatedAt: nowIso(),
        })
        .where(eq(schema.pyRadarCandidates.id, candidate.id))
        .run();
      candidate = repo.getCandidate(candidateId)!;
    }
    repo.markEnrichmentRun(run.id, {
      status: 'completed',
      taskId: taskId || undefined,
      stats: {
        ...(parseJson<Record<string, unknown>>(run.stats, {}) || {}),
        skipped: true,
        skipReason: 'already_completed',
      },
    });
    const completedAt = candidate.lastEnrichedAt || statusSnapshot.completedAt;
    return {
      skipped: true,
      reason: 'candidate intelligence already completed',
      candidateId,
      runId: run.id,
      status: {
        candidateId,
        isRunning: false,
        startedAt: statusSnapshot.startedAt,
        expiresAt: null,
        finishedAt: completedAt,
        error: null,
        errorCode: null,
        requestId: statusSnapshot.requestId,
        taskId: statusSnapshot.taskId || taskId,
        completedAt,
      },
    };
  }

  if (!lockToken || candidate.enrichmentLockToken !== lockToken) {
    const token = randomUUID().replace(/-/g, '');
    const locked = repo.tryAcquireEnrichmentLock(candidateId, token);
    if (!locked) {
      const latest = repo.getCandidate(candidateId);
      const isRunning = Boolean(
        latest?.enrichmentLockToken &&
          latest.enrichmentLockedAt &&
          Date.now() - Date.parse(latest.enrichmentLockedAt) < 30 * 60_000,
      );
      repo.markEnrichmentRun(run.id, {
        status: 'completed',
        taskId: taskId || undefined,
        stats: {
          ...(parseJson<Record<string, unknown>>(run.stats, {}) || {}),
          skipped: true,
          skipReason: isRunning ? 'already_running' : 'already_completed',
        },
      });
      return {
        skipped: true,
        reason: isRunning
          ? 'candidate intelligence already running'
          : 'candidate intelligence already completed',
        candidateId,
        runId: run.id,
      };
    }
    lockToken = token;
    acquiredInRun = true;
    candidate = locked;
  }

  try {
    repo.markEnrichmentRun(run.id, { status: 'running', taskId: taskId || undefined });
    const [persisted, stats] = await runCandidateIntelligencePipeline(candidate);
    repo.markEnrichmentRun(run.id, {
      status: 'completed',
      taskId: taskId || undefined,
      stats: { ...stats, mode },
    });
    return {
      ...stats,
      candidateId: persisted.id,
      runId: run.id,
      lastEnrichedAt: persisted.lastEnrichedAt,
    };
  } catch (exc) {
    const message = exc instanceof Error ? exc.message : String(exc);
    logger.error(`radar enrichment run failed: ${message}`);
    repo.markEnrichmentRun(run.id, { status: 'failed', error: message, taskId: taskId || undefined });
    const current = repo.getCandidate(candidateId);
    if (current && lockToken && current.enrichmentLockToken === lockToken) {
      repo.releaseEnrichmentLock(candidateId, { error: message, status: 'failed', emails: [], phones: [] });
    } else if (acquiredInRun && current?.enrichmentLockToken === lockToken) {
      repo.releaseEnrichmentLock(candidateId, { error: message, status: 'failed', emails: [], phones: [] });
    }
    throw exc;
  }
}
