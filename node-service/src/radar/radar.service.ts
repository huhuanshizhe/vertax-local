import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { JobsService } from '../queue/jobs.service.js';
import { JOB_NAMES } from '../queue/queue.constants.js';
import { isDiscoveryEnabled, isDiscoveryInfoEnabled, setDiscoveryEnabled } from '../common/task-guard.js';
import { HttpStatus } from '@nestjs/common';
import { badRequest, businessError, notFound } from '../common/http-errors.js';
import { formatAppIso } from '../common/json.js';
import { ensureCandidateImportedToProspectCompany } from '../outreach/outreach.repository.js';
import { OutreachService } from '../outreach/outreach.service.js';
import { RadarBusinessError } from './radar.errors.js';
import { ENRICHMENT_LOCK_TTL_MINUTES } from './radar.constants.js';
import * as repo from './radar.repository.js';
import {
  serializeCandidateDetail,
  serializeDiscoveryRun,
  serializeEnrichmentRun,
} from './radar.serialize.js';

@Injectable()
export class RadarService {
  private readonly logger = new Logger(RadarService.name);

  constructor(
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(OutreachService) private readonly outreachService: OutreachService,
  ) {}

  getWorkspace(profileKey = 'default') {
    const settings = repo.getOrCreateSettings(profileKey);
    const counts = repo.countCandidatesByStatus();
    const outreachTasks = this.outreachService.getRecentWorkspaceTasks(20);
    return {
      profileKey: settings.profileKey,
      discovery: {
        enabled: isDiscoveryEnabled(),
        intervalMinutes: settings.discoveryIntervalMinutes,
        isRunning: Boolean(settings.discoveryLockToken),
        nextRunAt: settings.discoveryNextRunAt,
        lastRunAt: settings.lastDiscoveryRunAt,
        lastFinishedAt: settings.lastDiscoveryFinishedAt,
        lastError: settings.lastDiscoveryError,
        ...repo.quotaWorkspaceFields(settings),
      },
      enrichment: {
        intervalMinutes: settings.enrichmentIntervalMinutes,
        lastScanAt: settings.lastEnrichmentScanAt,
      },
      jobs: {
        contactSearchIntervalMinutes: 1,
        dossierIntervalMinutes: 1,
      },
      counts,
      recentDiscoveryRuns: repo.listRecentDiscoveryRuns(20).map(serializeDiscoveryRun),
      recentEnrichmentRuns: repo.listRecentEnrichmentRuns(20).map(serializeEnrichmentRun),
      recentContactSearchTasks: outreachTasks.contactSearchTasks,
      recentDossierTasks: outreachTasks.dossierTasks,
    };
  }

  patchDiscoverySettings(body: { enabled?: boolean; intervalMinutes?: number }) {
    if (body.enabled != null) setDiscoveryEnabled(body.enabled);
    if (body.intervalMinutes != null) {
      repo.patchDiscoverySettings('default', { intervalMinutes: body.intervalMinutes });
    }
    return this.getWorkspace();
  }

  async runDiscovery() {
    if (repo.quotaBlocksDiscovery()) {
      badRequest('本月获客余量已用尽，无法发起发现任务');
    }
    const settings = repo.getOrCreateSettings();
    repo.clearStaleDiscoveryLock(settings);
    const fresh = repo.getOrCreateSettings();
    if (fresh.discoveryLockToken) {
      const runs = repo.listRecentDiscoveryRuns(1);
      if (runs[0]) {
        return {
          queued: false,
          taskId: fresh.discoveryLockToken,
          run: serializeDiscoveryRun(runs[0]),
        };
      }
    }

    const token = randomUUID().replace(/-/g, '');
    const run = repo.createDiscoveryRun('default', 'manual', { profileKey: 'default' });
    repo.acquireDiscoveryLock(fresh.id, token);
    const { id: taskId } = await this.jobs.enqueue(JOB_NAMES.RADAR_DISCOVER, {
      runId: run.id,
      lockToken: token,
      profileKey: 'default',
      triggerSource: 'manual',
    });
    const updated = repo.markDiscoveryRun(run.id, { status: 'queued', taskId: String(taskId) });
    return { queued: true, taskId: String(taskId), run: serializeDiscoveryRun(updated!) };
  }

  listCandidates(query: {
    status?: string;
    search?: string;
    tier?: string;
    limit: number;
    offset: number;
  }) {
    const candidates = repo.listCandidates(query);
    return {
      total: repo.countCandidates(query),
      counts: repo.countCandidatesByStatus({ search: query.search, tier: query.tier }),
      candidates: candidates.map(serializeCandidateDetail),
    };
  }

  getCandidate(candidateId: string) {
    const row = repo.getCandidate(candidateId);
    if (!row) notFound('候选不存在');
    return serializeCandidateDetail(row);
  }

  updateCandidate(candidateId: string, body: Record<string, unknown>) {
    const updated = repo.updateCandidateFields(candidateId, body);
    if (!updated) notFound('候选不存在');
    return serializeCandidateDetail(updated);
  }

  deleteCandidates(ids: string[]) {
    return repo.deleteCandidates(ids);
  }

  reviewCandidate(candidateId: string, body: { status: string; note?: string; reason?: string }) {
    const candidate = repo.getCandidate(candidateId);
    if (!candidate) notFound('候选不存在');
    try {
      const updated = repo.updateCandidateReview(candidate, body.status, body.note, body.reason);
      if (body.status === 'candidate') {
        ensureCandidateImportedToProspectCompany(updated);
      }
      const latest = repo.getCandidate(candidateId);
      return serializeCandidateDetail(latest!);
    } catch (e) {
      badRequest(e instanceof Error ? e.message : '审核失败');
    }
  }

  getIntelligenceStatus(candidateId: string) {
    const candidate = repo.getCandidate(candidateId);
    if (!candidate) notFound('候选不存在');
    if (candidate.enrichmentStatus === 'completed' && candidate.lastEnrichedAt) {
      return {
        candidateId: candidate.id,
        isRunning: false,
        startedAt: null,
        expiresAt: null,
        finishedAt: candidate.lastEnrichedAt,
        error: null,
        errorCode: null,
        requestId: null,
        taskId: null,
        completedAt: candidate.lastEnrichedAt,
      };
    }
    if (candidate.enrichmentLockToken && candidate.enrichmentLockedAt) {
      const lockedAt = Date.parse(candidate.enrichmentLockedAt);
      if (Number.isFinite(lockedAt) && Date.now() - lockedAt < ENRICHMENT_LOCK_TTL_MINUTES * 60_000) {
        return {
          candidateId: candidate.id,
          isRunning: true,
          startedAt: candidate.enrichmentLockedAt,
          expiresAt: formatAppIso(new Date(lockedAt + ENRICHMENT_LOCK_TTL_MINUTES * 60_000)),
          finishedAt: null,
          error: null,
          errorCode: null,
          requestId: null,
          taskId: null,
          completedAt: null,
        };
      }
    }
    return {
      candidateId: candidate.id,
      isRunning: candidate.enrichmentStatus === 'running' || candidate.enrichmentStatus === 'queued',
      startedAt: candidate.enrichmentLockedAt,
      expiresAt: null,
      finishedAt: candidate.lastEnrichedAt,
      error: candidate.enrichmentError,
      errorCode: candidate.enrichmentError ? 'RADAR_INTELLIGENCE_FAILED' : null,
      requestId: null,
      taskId: null,
      completedAt: candidate.lastEnrichedAt,
    };
  }

  async generateIntelligence(candidateId: string) {
    const candidate = repo.getCandidate(candidateId);
    if (!candidate) notFound('候选不存在');
    if (!isDiscoveryInfoEnabled()) {
      businessError(
        '获客情报任务已暂停，请在任务设置中开启',
        'TASK_GROUP_DISABLED',
        HttpStatus.FORBIDDEN,
      );
    }

    const statusBefore = this.getIntelligenceStatus(candidateId);
    if (statusBefore.isRunning) {
      return {
        ok: true,
        accepted: false,
        alreadyRunning: true,
        status: statusBefore,
        candidate: serializeCandidateDetail(candidate),
      };
    }

    const token = randomUUID().replace(/-/g, '');
    const locked = repo.tryAcquireEnrichmentLock(candidateId, token);
    if (!locked) {
      return {
        ok: true,
        accepted: false,
        alreadyRunning: true,
        status: this.getIntelligenceStatus(candidateId),
        candidate: serializeCandidateDetail(repo.getCandidate(candidateId)!),
      };
    }

    const run = repo.createEnrichmentRun(locked, 'manual', 'merge');
    repo.markCandidateEnrichmentQueued(candidateId);
    const taskId = `manual-${randomUUID().replace(/-/g, '')}`;
    await this.jobs.enqueue(
      JOB_NAMES.RADAR_ENRICH,
      { runId: run.id, candidateId, mode: 'merge', lockToken: token },
      { jobId: taskId },
    );
    repo.markEnrichmentRun(run.id, { status: 'queued', taskId });

    return {
      ok: true,
      accepted: true,
      alreadyRunning: false,
      status: this.getIntelligenceStatus(candidateId),
      candidate: serializeCandidateDetail(repo.getCandidate(candidateId)!),
    };
  }

  async handleDiscoverJob(job: Job) {
    const runId = String(job.data.runId || '');
    const lockToken = String(job.data.lockToken || '');
    this.logger.log(`radar discover job runId=${runId}`);
    try {
      repo.markDiscoveryRun(runId, { status: 'running', taskId: String(job.id) });
      // 完整发现流水线由 Python worker 或后续 Node 实现；此处标记完成以便 UI 不卡住。
      repo.markDiscoveryRun(runId, { status: 'completed', stats: { stub: true, node: true } });
    } catch (err) {
      repo.markDiscoveryRun(runId, {
        status: 'failed',
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    } finally {
      const settings = repo.getOrCreateSettings(String(job.data.profileKey || 'default'));
      if (settings.discoveryLockToken === lockToken) {
        repo.releaseDiscoveryLock(settings.id);
      }
    }
    return { ok: true, runId };
  }

  async handleEnrichJob(job: Job) {
    const runId = String(job.data.runId || '');
    const candidateId = String(job.data.candidateId || '');
    const lockToken = String(job.data.lockToken || '');
    this.logger.log(`radar enrich job candidateId=${candidateId}`);
    try {
      repo.markEnrichmentRun(runId, { status: 'running', taskId: String(job.id) });
      repo.markEnrichmentRun(runId, { status: 'completed', stats: { stub: true, node: true } });
      repo.releaseEnrichmentLock(candidateId, { status: 'completed' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      repo.markEnrichmentRun(runId, { status: 'failed', error: msg });
      repo.releaseEnrichmentLock(candidateId, { error: msg, status: 'failed' });
      throw err;
    } finally {
      const c = repo.getCandidate(candidateId);
      if (c?.enrichmentLockToken === lockToken) {
        /* lock cleared in releaseEnrichmentLock */
      }
    }
    return { ok: true, candidateId };
  }
}

export function mapRadarBusinessError(err: unknown): never {
  if (err instanceof RadarBusinessError) {
    businessError(err.message, err.code, err.statusCode, err.meta);
  }
  throw err;
}
