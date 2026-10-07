import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { getDb, schema } from '../db/index.js';
import { LicenseService } from '../license/license.service.js';
import { JobsService } from '../queue/jobs.service.js';
import { JOB_NAMES } from '../queue/queue.constants.js';
import { SocialService } from '../social/social.service.js';
import * as radarRepo from '../radar/radar.repository.js';
import * as outreachRepo from '../outreach/outreach.repository.js';
import { beginJobState, readJobState } from '../outreach/outreach.job-state.js';
import { nowIso } from '../common/json.js';
import {
  isTimedScanDue,
  markTimedScanRan,
  resetTimedScanOnStartup,
  type TimedScanName,
} from './scan-timing.js';
import { parseSchedulerAnchorDelayMs, scheduleRecurringAfterAnchor } from './schedule-recurring.js';

const MS_MINUTE = 60_000;
const MS_5_MINUTES = 5 * MS_MINUTE;
const MS_30_SECONDS = 30_000;
/** 到期门控轮询：比业务周期更短，首次仍严格等到 anchor+period */
const MS_DUE_POLL = 15_000;

@Injectable()
export class ScannersScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ScannersScheduler.name);
  private readonly disposers: Array<() => void> = [];

  constructor(
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(LicenseService) private readonly license: LicenseService,
    @Inject(SocialService) private readonly social: SocialService,
  ) {}

  onModuleInit() {
    const anchorDelayMs = parseSchedulerAnchorDelayMs();
    const enrichmentPeriodMs = this.enrichmentPeriodMs();

    // 发现：DB next_run = 现在 + 锚点 + 发现间隔
    try {
      const settings = radarRepo.getOrCreateSettings();
      radarRepo.clearStaleDiscoveryLock(settings);
      const reset = radarRepo.resetDiscoveryNextRunOnStartup({ extraDelayMs: anchorDelayMs });
      if (reset.reset) {
        this.logger.log(
          `Reset radar discovery next run on startup: next_run_at=${reset.nextRunAt} (anchor=${anchorDelayMs}ms + interval)`,
        );
      }
    } catch (err) {
      this.logger.warn(`reset discovery next run on startup failed: ${String(err)}`);
    }

    // 情报 / 联系人 / 背调：进程内 next = 现在 + 锚点 + 各自周期（首次不会立刻跑）
    const timed: Array<{ name: TimedScanName; periodMs: number }> = [
      { name: 'enrichment', periodMs: enrichmentPeriodMs },
      { name: 'contact_search', periodMs: MS_MINUTE },
      { name: 'dossier', periodMs: MS_MINUTE },
    ];
    for (const t of timed) {
      const nextAt = resetTimedScanOnStartup(t.name, t.periodMs, anchorDelayMs);
      this.logger.log(
        `${t.name}: 首次可执行约 ${nextAt}（启动 + 锚点 ${anchorDelayMs}ms + 周期 ${t.periodMs}ms）`,
      );
    }

    const specs: Array<{ name: string; periodMs: number; run: () => void | Promise<void> }> = [
      // 发现仍按 1 分钟轮询 + DB due；首次轮询也等锚点+1 分钟
      { name: 'radar-discovery-scan', periodMs: MS_MINUTE, run: () => this.discoveryScan() },
      // 以下用短轮询 + timed due，保证严格等到 anchor+period
      { name: 'radar-enrichment-scan', periodMs: MS_DUE_POLL, run: () => this.enrichmentScan() },
      { name: 'outreach-contact-scan', periodMs: MS_DUE_POLL, run: () => this.contactSearchScan() },
      { name: 'outreach-dossier-scan', periodMs: MS_DUE_POLL, run: () => this.dossierScan() },
      { name: 'kb-pending-scan', periodMs: MS_30_SECONDS, run: () => this.kbPendingScan() },
      { name: 'license-check', periodMs: MS_5_MINUTES, run: () => this.licenseCheck() },
      { name: 'campaign-status-refresh', periodMs: MS_5_MINUTES, run: () => this.campaignStatusRefresh() },
      { name: 'social-content-pregenerate', periodMs: MS_5_MINUTES, run: () => this.socialContentPregenerate() },
      { name: 'social-auto-publish', periodMs: MS_5_MINUTES, run: () => this.socialAutoPublish() },
    ];

    for (const spec of specs) {
      const { dispose } = scheduleRecurringAfterAnchor({
        ...spec,
        anchorDelayMs,
        logger: this.logger,
        waitForCompletion: true,
      });
      this.disposers.push(dispose);
    }

    this.logger.log(
      `定时扫描已注册 ${specs.length} 项；锚点 ${anchorDelayMs}ms；情报/联系人/背调另有 due 门控`,
    );
  }

  onModuleDestroy() {
    for (const dispose of this.disposers) dispose();
    this.disposers.length = 0;
  }

  private enrichmentPeriodMs(): number {
    const settings = radarRepo.getOrCreateSettings();
    const minutes = Math.max(1, settings.enrichmentIntervalMinutes ?? 1);
    return minutes * MS_MINUTE;
  }

  private taskFlags() {
    const db = getDb();
    const row = db.select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get();
    return {
      discovery: Boolean(row?.discoveryEnabled),
      discoveryInfo: Boolean(row?.discoveryInfoEnabled),
      kb: row?.kbEnabled !== false,
      growth: row?.growthEnabled !== false,
    };
  }

  private async discoveryScan() {
    const flags = this.taskFlags();
    if (!flags.discovery) return;
    try {
      const settings = radarRepo.getOrCreateSettings();
      radarRepo.clearStaleDiscoveryLock(settings);
      const fresh = radarRepo.getOrCreateSettings();
      if (!radarRepo.dueForDiscovery(fresh)) return;
      await this.jobs.enqueue(JOB_NAMES.RADAR_DISCOVER, { triggerSource: 'scheduler' });
    } catch (err) {
      this.logger.warn(`radar discovery scan enqueue failed: ${String(err)}`);
    }
  }

  private async enrichmentScan() {
    const flags = this.taskFlags();
    if (!flags.discoveryInfo) return;
    if (!isTimedScanDue('enrichment')) return;

    const periodMs = this.enrichmentPeriodMs();
    try {
      const pending = getDb()
        .select({ id: schema.pyRadarCandidates.id })
        .from(schema.pyRadarCandidates)
        .where(eq(schema.pyRadarCandidates.status, 'pending_enrichment'))
        .limit(20)
        .all();
      for (const row of pending) {
        await this.jobs.enqueue(
          JOB_NAMES.RADAR_ENRICH,
          { candidateId: row.id },
          { jobId: `radar-enrich-${row.id}` },
        );
      }
      getDb()
        .update(schema.pyRadarDiscoverySettings)
        .set({ lastEnrichmentScanAt: nowIso(), updatedAt: nowIso() })
        .where(eq(schema.pyRadarDiscoverySettings.profileKey, 'default'))
        .run();
    } catch (err) {
      this.logger.warn(`radar enrich scan enqueue failed: ${String(err)}`);
    } finally {
      markTimedScanRan('enrichment', periodMs);
    }
  }

  private async contactSearchScan() {
    const flags = this.taskFlags();
    if (!flags.discoveryInfo) return;
    if (!isTimedScanDue('contact_search')) return;

    try {
      const companyIds = outreachRepo.listCompaniesPendingContactSearch(5);
      for (const companyId of companyIds) {
        const status = readJobState(companyId, 'contactSearch');
        if (status.isRunning || status.isQueued) continue;
        const taskId = `scheduler-${randomUUID().replace(/-/g, '')}`;
        beginJobState(companyId, 'contactSearch', taskId);
        await this.jobs.enqueue(
          JOB_NAMES.OUTREACH_CONTACTS,
          { companyId, taskId, overwriteExisting: false },
          { jobId: `outreach-contacts-${companyId}` },
        );
        getDb()
          .update(schema.prospectCompany)
          .set({ enrichmentStatus: 'queued', updatedAt: nowIso() })
          .where(eq(schema.prospectCompany.id, companyId))
          .run();
      }
    } catch (err) {
      this.logger.warn(`outreach contact scan enqueue failed: ${String(err)}`);
    } finally {
      markTimedScanRan('contact_search', MS_MINUTE);
    }
  }

  private async dossierScan() {
    const flags = this.taskFlags();
    if (!flags.discoveryInfo) return;
    if (!isTimedScanDue('dossier')) return;

    try {
      const companyIds = outreachRepo.listCompaniesPendingDossier(5);
      for (const companyId of companyIds) {
        const status = readJobState(companyId, 'dossier');
        if (status.isRunning || status.isQueued) continue;
        const taskId = `scheduler-${randomUUID().replace(/-/g, '')}`;
        beginJobState(companyId, 'dossier', taskId);
        await this.jobs.enqueue(
          JOB_NAMES.OUTREACH_DOSSIER,
          { companyId, taskId },
          { jobId: `outreach-dossier-${companyId}` },
        );
      }
    } catch (err) {
      this.logger.warn(`outreach dossier scan enqueue failed: ${String(err)}`);
    } finally {
      markTimedScanRan('dossier', MS_MINUTE);
    }
  }

  private async kbPendingScan() {
    const flags = this.taskFlags();
    if (!flags.kb) return;
    const db = getDb();
    const pending = db
      .select({ id: schema.kbDocuments.id })
      .from(schema.kbDocuments)
      .where(eq(schema.kbDocuments.parseStatus, 'pending'))
      .limit(10)
      .all();
    for (const row of pending) {
      try {
        await this.jobs.enqueue(JOB_NAMES.KB_PARSE, { documentId: row.id }, { jobId: `kb-parse-${row.id}` });
      } catch (err) {
        this.logger.warn(`kb parse enqueue failed: ${String(err)}`);
      }
    }
    const evidencePending = db
      .select({ id: schema.kbDocuments.id })
      .from(schema.kbDocuments)
      .where(inArray(schema.kbDocuments.evidenceStatus, ['untracked', 'failed']))
      .limit(10)
      .all();
    for (const row of evidencePending) {
      try {
        getDb()
          .update(schema.kbDocuments)
          .set({ evidenceStatus: 'queued' })
          .where(eq(schema.kbDocuments.id, row.id))
          .run();
        await this.jobs.enqueue(
          JOB_NAMES.KB_EVIDENCE,
          { documentId: row.id },
          { jobId: `kb-evidence-${row.id}` },
        );
      } catch (err) {
        this.logger.warn(`kb evidence enqueue failed: ${String(err)}`);
      }
    }
  }

  private licenseCheck() {
    try {
      this.license.evaluateExpiry();
    } catch (err) {
      this.logger.warn(`license check failed: ${String(err)}`);
    }
  }

  private campaignStatusRefresh() {
    const result = this.social.refreshCampaignStatuses();
    if (result.updated > 0) {
      this.logger.log(
        `campaign status refresh: checked=${result.checked} updated=${result.updated}`,
      );
    }
  }

  private async socialContentPregenerate() {
    if (!this.social.isSocialAutoGenerateEnabled()) {
      this.logger.debug('social content pregenerate skipped (auto-generate disabled)');
      return;
    }
    const result = await this.social.scanPregenerateContentPrompts();
    if (result.enqueued > 0) {
      this.logger.log(
        `social content pregenerate: checked=${result.checked} enqueued=${result.enqueued} skipped=${result.skipped}`,
      );
    }
  }

  private async socialAutoPublish() {
    if (!this.social.isSocialAutoPublishEnabled()) {
      this.logger.debug('social auto-publish skipped (auto-publish disabled)');
      return;
    }
    const result = await this.social.scanDueBrowserPublish();
    if (result.enqueued > 0) {
      this.logger.log(
        `social auto-publish: checked=${result.checked} enqueued=${result.enqueued} skipped=${result.skipped}`,
      );
    }
  }
}
