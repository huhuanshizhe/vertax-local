import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { eq, inArray } from 'drizzle-orm';
import { getDb, schema } from '../db/index.js';
import { LicenseService } from '../license/license.service.js';
import { JobsService } from '../queue/jobs.service.js';
import { JOB_NAMES } from '../queue/queue.constants.js';
import { SocialService } from '../social/social.service.js';

@Injectable()
export class ScannersScheduler {
  private readonly logger = new Logger(ScannersScheduler.name);
  private campaignStatusRefreshRunning = false;

  constructor(
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(LicenseService) private readonly license: LicenseService,
    @Inject(SocialService) private readonly social: SocialService,
  ) {}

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

  @Cron(CronExpression.EVERY_MINUTE, { waitForCompletion: true, name: 'radar-scan' })
  async radarScan() {
    const flags = this.taskFlags();
    if (!flags.discovery) return;
    try {
      await this.jobs.enqueue(JOB_NAMES.RADAR_DISCOVER, { triggerSource: 'scheduler' });
    } catch (err) {
      this.logger.warn(`radar scan enqueue failed: ${String(err)}`);
    }

    if (!flags.discoveryInfo) return;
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
    } catch (err) {
      this.logger.warn(`radar enrich enqueue failed: ${String(err)}`);
    }
  }

  @Cron(CronExpression.EVERY_MINUTE, { waitForCompletion: true, name: 'outreach-scan' })
  async outreachScan() {
    const flags = this.taskFlags();
    if (!flags.discoveryInfo) return;
    const db = getDb();
    try {
      const companies = db
        .select({ id: schema.prospectCompany.id })
        .from(schema.prospectCompany)
        .limit(20)
        .all();
      for (const row of companies) {
        await this.jobs.enqueue(
          JOB_NAMES.OUTREACH_CONTACTS,
          { companyId: row.id },
          { jobId: `outreach-contacts-${row.id}` },
        );
        await this.jobs.enqueue(
          JOB_NAMES.OUTREACH_DOSSIER,
          { companyId: row.id },
          { jobId: `outreach-dossier-${row.id}` },
        );
      }
    } catch (err) {
      this.logger.warn(`outreach scan enqueue failed: ${String(err)}`);
    }
  }

  @Cron('*/30 * * * * *', { waitForCompletion: true, name: 'kb-pending-scan' })
  async kbPendingScan() {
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
    // Python 调度：evidence_status in (untracked, failed) → queued 后入队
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

  @Cron(CronExpression.EVERY_5_MINUTES, { waitForCompletion: true, name: 'license-check' })
  async licenseCheck() {
    try {
      this.license.evaluateExpiry();
    } catch (err) {
      this.logger.warn(`license check failed: ${String(err)}`);
    }
  }

  /** Sync campaign lifecycle status from dates; skip if previous tick still running. */
  @Cron(CronExpression.EVERY_5_MINUTES, {
    waitForCompletion: true,
    name: 'campaign-status-refresh',
  })
  async campaignStatusRefresh() {
    if (this.campaignStatusRefreshRunning) {
      this.logger.debug('campaign status refresh skipped (already running)');
      return;
    }
    this.campaignStatusRefreshRunning = true;
    try {
      const result = this.social.refreshCampaignStatuses();
      if (result.updated > 0) {
        this.logger.log(
          `campaign status refresh: checked=${result.checked} updated=${result.updated}`,
        );
      }
    } catch (err) {
      this.logger.warn(`campaign status refresh failed: ${String(err)}`);
    } finally {
      this.campaignStatusRefreshRunning = false;
    }
  }
}
