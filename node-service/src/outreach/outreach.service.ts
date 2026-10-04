import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { getDb, schema } from '../db/index.js';
import { JobsService } from '../queue/jobs.service.js';
import { JOB_NAMES } from '../queue/queue.constants.js';
import { isDiscoveryInfoEnabled } from '../common/task-guard.js';
import { badRequest, businessError, notFound } from '../common/errors.js';
import { requireOwnerUserId, resolveOwnerUserId } from '../common/owner.js';
import { nowIso } from '../common/json.js';
import { executeProspectContactSearchRun } from './contact-search-run.js';
import { executeProspectDossierRun, evaluateContactPrerequisite, validateDossierPrerequisites } from './dossier-run.js';
import { OutreachBusinessError } from './outreach.errors.js';
import { beginJobState, completeJobState, readJobState } from './outreach.job-state.js';
import { executeOutreachPackRun } from './outreach-pack-run.js';
import * as repo from './outreach.repository.js';
import {
  serializeCompany,
  serializeContact,
  serializeDossier,
  serializeOutreachPack,
  serializeOutreachRecord,
} from './outreach.serialize.js';

@Injectable()
export class OutreachService {
  private readonly logger = new Logger(OutreachService.name);

  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

  private requireOwner() {
    try {
      return requireOwnerUserId();
    } catch {
      badRequest('未找到默认用户，请先完成桌面登录');
    }
  }

  getRecentWorkspaceTasks(limit = 20) {
    const owner = resolveOwnerUserId();
    if (!owner) return { contactSearchTasks: [] as unknown[], dossierTasks: [] as unknown[] };

    const { companies } = repo.listProspectCompaniesQuery({
      limit: 200,
      offset: 0,
      includeExcludedImported: true,
    });

    const contactTasks: Record<string, unknown>[] = [];
    const dossierTasks: Record<string, unknown>[] = [];

    for (const item of companies) {
      const status = readJobState(item.company.id, 'contactSearch');
      if (status.startedAt || status.finishedAt || status.error) {
        contactTasks.push({
          id: `contact-search:${item.company.id}:${status.taskId || item.company.id}`,
          companyId: item.company.id,
          companyName: item.company.name,
          taskLabel: '寻找联系人',
          status: status.isRunning ? 'running' : status.error ? 'failed' : 'completed',
          createdAt: status.queuedAt || status.startedAt,
          finishedAt: status.finishedAt,
          errorMessage: status.error,
          summary: status.error
            ? String(status.error)
            : `联系人任务 ${item.company.name}`,
          stats: {
            personCount: Number(status.personCount || 0),
            createdCount: Number(status.createdCount || 0),
            updatedCount: Number(status.updatedCount || 0),
          },
        });
      }
      const dossier = repo.getLatestDossier(item.company.id);
      const dStatus = readJobState(item.company.id, 'dossier');
      if (dStatus.startedAt || dossier) {
        dossierTasks.push({
          id: `dossier:${item.company.id}:${dStatus.taskId || dossier?.id || item.company.id}`,
          companyId: item.company.id,
          companyName: item.company.name,
          taskLabel: '生成背调简报',
          status: dStatus.isRunning ? 'running' : dStatus.error ? 'failed' : 'completed',
          createdAt: dStatus.queuedAt || dStatus.startedAt || dossier?.createdAt,
          finishedAt: dStatus.finishedAt || dossier?.updatedAt,
          errorMessage: dStatus.error,
          summary: dStatus.error ? String(dStatus.error) : `背调简报 ${item.company.name}`,
          stats: {},
        });
      }
    }

    contactTasks.sort((a, b) =>
      String(b.finishedAt || b.createdAt || '').localeCompare(String(a.finishedAt || a.createdAt || '')),
    );
    dossierTasks.sort((a, b) =>
      String(b.finishedAt || b.createdAt || '').localeCompare(String(a.finishedAt || a.createdAt || '')),
    );

    return {
      contactSearchTasks: contactTasks.slice(0, limit),
      dossierTasks: dossierTasks.slice(0, limit),
    };
  }

  listCompanies(query: {
    status?: string;
    tier?: string;
    search?: string;
    limit: number;
    offset: number;
    includeExcludedImported: boolean;
  }) {
    this.requireOwner();
    const { companies, total } = repo.listProspectCompaniesQuery(query);
    return {
      companies: companies.map(({ company, candidateStatus, contactCount }) => {
        const dossier = repo.getLatestDossier(company.id);
        return serializeCompany(company, candidateStatus, contactCount, dossier);
      }),
      total,
      includeExcludedImported: query.includeExcludedImported,
    };
  }

  getCompany(companyId: string) {
    this.requireOwner();
    const bundle = repo.getProspectCompanyBundle(companyId);
    if (!bundle) notFound('线索公司不存在');
    const dossier = repo.getLatestDossier(companyId);
    return serializeCompany(bundle.company, bundle.candidateStatus, bundle.contactCount, dossier);
  }

  listContacts(companyId: string) {
    this.requireOwner();
    if (!repo.getProspectCompanyRow(companyId)) badRequest('线索公司不存在');
    return repo.listProspectContacts(companyId).map(serializeContact);
  }

  getContactSearchStatus(companyId: string) {
    this.requireOwner();
    if (!repo.getProspectCompanyRow(companyId)) notFound('线索公司不存在');
    return readJobState(companyId, 'contactSearch');
  }

  createContact(payload: Record<string, unknown>) {
    this.requireOwner();
    if (!payload.companyId || !payload.name) badRequest('companyId 与 name 为必填项');
    return serializeContact(repo.createProspectContact(payload));
  }

  updateContact(contactId: string, payload: Record<string, unknown>) {
    this.requireOwner();
    const updated = repo.updateProspectContact(contactId, payload);
    if (!updated) notFound('联系人不存在');
    return serializeContact(updated);
  }

  deleteContact(contactId: string) {
    this.requireOwner();
    if (!repo.getProspectContact(contactId)) notFound('联系人不存在');
    repo.softDeleteProspectContact(contactId);
    return { ok: true };
  }

  async enrichCompany(companyId: string, overwriteExisting: boolean) {
    this.requireOwner();
    if (!isDiscoveryInfoEnabled()) badRequest('外联情报任务已暂停，请在任务设置中开启');
    const bundle = repo.getProspectCompanyBundle(companyId);
    if (!bundle) notFound('线索公司不存在');

    const taskId = `manual-${randomUUID().replace(/-/g, '')}`;
    const status = beginJobState(companyId, 'contactSearch', taskId);
    await this.jobs.enqueue(JOB_NAMES.OUTREACH_CONTACTS, {
      companyId,
      overwriteExisting,
      taskId,
    });

    getDb()
      .update(schema.prospectCompany)
      .set({ enrichmentStatus: 'queued', updatedAt: nowIso() })
      .where(eq(schema.prospectCompany.id, companyId))
      .run();

    return {
      success: true,
      accepted: true,
      alreadyRunning: false,
      personCount: status.personCount ?? null,
      createdCount: status.createdCount ?? null,
      updatedCount: status.updatedCount ?? null,
      status,
      company: this.getCompany(companyId),
    };
  }

  async enrichCompaniesBatch(companyIds: string[]) {
    const results: Record<string, unknown>[] = [];
    for (const companyId of companyIds) {
      try {
        const result = await this.enrichCompany(companyId, false);
        const company = (result.company || {}) as Record<string, unknown>;
        results.push({
          companyId,
          companyName: company.name || companyId,
          success: true,
          personCount: Number(result.personCount || 0),
        });
      } catch (err) {
        results.push({
          companyId,
          success: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return { results };
  }

  getLatestDossier(companyId: string) {
    this.requireOwner();
    if (!repo.getProspectCompanyRow(companyId)) badRequest('线索公司不存在');
    return serializeDossier(repo.getLatestDossier(companyId));
  }

  getDossierStatus(companyId: string) {
    this.requireOwner();
    const bundle = repo.getProspectCompanyBundle(companyId);
    if (!bundle) notFound('线索公司不存在');
    const latest = repo.getLatestDossier(companyId);
    const status = readJobState(companyId, 'dossier');
    return {
      ...status,
      hasDossier: Boolean(latest),
      latestVersion: latest?.version ?? null,
    };
  }

  async generateDossier(companyId: string) {
    const userId = this.requireOwner();
    const bundle = repo.getProspectCompanyBundle(companyId);
    if (!bundle) notFound('线索公司不存在');
    if (!isDiscoveryInfoEnabled()) {
      businessError(
        '背调简报任务已暂停，请在任务设置中开启',
        'TASK_GROUP_DISABLED',
        HttpStatus.FORBIDDEN,
      );
    }

    const prerequisites = validateDossierPrerequisites(bundle.company);
    const taskId = `manual-${randomUUID().replace(/-/g, '')}`;
    const status = beginJobState(companyId, 'dossier', taskId);
    await this.jobs.enqueue(JOB_NAMES.OUTREACH_DOSSIER, { companyId, taskId, userId });

    const latest = repo.getLatestDossier(companyId);
    return {
      ok: true,
      accepted: true,
      alreadyRunning: false,
      status,
      latest: serializeDossier(latest),
      contactContext: {
        generatedBefore: Boolean(prerequisites.contactContext.generatedBefore),
        contactCount: Number(prerequisites.contactContext.contactCount || 0),
        contactDataGap: Boolean(prerequisites.contactContext.contactDataGap),
      },
    };
  }

  listRecords(query: { limit: number; offset: number; status?: string; filter: string }) {
    if (!resolveOwnerUserId()) badRequest('未授权，请先登录');
    const { records, total, stats } = repo.listOutreachRecords({
      limit: query.limit,
      offset: query.offset,
      status: query.status,
      filterName: query.filter,
    });
    const db = getDb();
    const candidateIds = records.map((r) => r.candidateId).filter(Boolean) as string[];
    const candidates =
      candidateIds.length > 0
        ? db
            .select()
            .from(schema.pyRadarCandidates)
            .where(inArray(schema.pyRadarCandidates.id, candidateIds))
            .all()
        : [];
    const map = new Map(candidates.map((c) => [c.id, c]));
    return {
      records: records.map((r) => serializeOutreachRecord(r, map.get(r.candidateId || '') ?? null)),
      stats,
      total,
    };
  }

  generateEmailDraft(body: {
    candidateId?: string;
    prospectCompanyId?: string;
    overrideEmail?: string;
  }) {
    if (!resolveOwnerUserId()) return { success: false, error: '未授权，请先登录' };
    if (!body.candidateId && !body.prospectCompanyId) {
      return { success: false, error: '需要提供 candidateId 或 prospectCompanyId' };
    }
    const companyId = body.prospectCompanyId;
    if (companyId) {
      const bundle = repo.getProspectCompanyBundle(companyId);
      if (!bundle) return { success: false, error: '线索公司不存在' };
      const contacts = repo.listProspectContacts(companyId);
      const email =
        body.overrideEmail?.trim() ||
        contacts.find((c) => c.email)?.email ||
        '';
      if (!email) return { success: false, error: '该联系人没有邮箱地址' };
      return {
        success: true,
        subject: `Introduction — ${bundle.company.name}`,
        body: `Hi,\n\nWe would like to connect regarding a potential partnership with ${bundle.company.name}.\n\nBest regards,`,
        toEmail: email,
        toName: contacts[0]?.name || '',
        prospectCompanyId: companyId,
      };
    }
    return { success: false, error: '暂不支持仅 candidateId 的邮件生成，请先导入外联库' };
  }

  getEmailDraftStatus(companyId: string) {
    this.requireOwner();
    if (!repo.getProspectCompanyRow(companyId)) badRequest('线索公司不存在');
    return readJobState(companyId, 'draftEmail');
  }

  getDraftGenerationStatuses(companyId: string) {
    this.requireOwner();
    if (!repo.getProspectCompanyRow(companyId)) badRequest('线索公司不存在');
    return {
      email: readJobState(companyId, 'draftEmail'),
      linkedIn: readJobState(companyId, 'draftLinkedIn'),
      whatsApp: readJobState(companyId, 'draftWhatsApp'),
    };
  }

  sendEmailDraft(draft: Record<string, unknown>) {
    const userId = this.requireOwner();
    const record = repo.insertOutreachRecord(draft, userId);
    return { success: true, recordId: record.id, status: record.status };
  }

  generateLinkedInDraft(body: {
    candidateId?: string;
    prospectCompanyId?: string;
    linkedInUrl?: string;
  }) {
    if (!resolveOwnerUserId()) return { success: false, error: '未授权，请先登录' };
    const companyId = body.prospectCompanyId;
    if (!companyId) return { success: false, error: '需要提供 prospectCompanyId' };
    const bundle = repo.getProspectCompanyBundle(companyId);
    if (!bundle) return { success: false, error: '线索公司不存在' };
    return {
      success: true,
      message: `Hi, I'd like to connect regarding ${bundle.company.name}.`,
      linkedInUrl: body.linkedInUrl || '',
      prospectCompanyId: companyId,
    };
  }

  generateWhatsAppDraft(body: {
    candidateId?: string;
    prospectCompanyId?: string;
    phone?: string;
  }) {
    if (!resolveOwnerUserId()) return { success: false, error: '未授权，请先登录' };
    const companyId = body.prospectCompanyId;
    if (!companyId) return { success: false, error: '需要提供 prospectCompanyId' };
    const bundle = repo.getProspectCompanyBundle(companyId);
    if (!bundle) return { success: false, error: '线索公司不存在' };
    const phone = body.phone || bundle.company.phone || '';
    if (!phone) return { success: false, error: '该联系人没有电话号码' };
    return {
      success: true,
      message: `Hello, we are reaching out about ${bundle.company.name}.`,
      phone,
      prospectCompanyId: companyId,
    };
  }

  getOutreachPack(companyId: string) {
    this.requireOwner();
    if (!repo.getProspectCompanyRow(companyId)) badRequest('线索公司不存在');
    return serializeOutreachPack(repo.getOutreachPack(companyId));
  }

  getOutreachPackStatus(companyId: string) {
    this.requireOwner();
    if (!repo.getProspectCompanyRow(companyId)) badRequest('线索公司不存在');
    return readJobState(companyId, 'outreachPack');
  }

  async generateOutreachPack(companyId: string) {
    const userId = this.requireOwner();
    const company = repo.getProspectCompanyRow(companyId);
    if (!company) return { ok: false, error: '线索公司不存在' };

    const contacts = repo.listProspectContacts(companyId);
    const contactStatus = readJobState(companyId, 'contactSearch');
    evaluateContactPrerequisite(company, contacts, contactStatus);

    const prev = readJobState(companyId, 'outreachPack');
    if (prev.isRunning || prev.isQueued) {
      return {
        ok: true,
        accepted: false,
        alreadyRunning: true,
        status: prev,
        pack: serializeOutreachPack(repo.getOutreachPack(companyId)),
      };
    }

    const taskId = `manual-${randomUUID().replace(/-/g, '')}`;
    const status = beginJobState(companyId, 'outreachPack', taskId);
    await this.jobs.enqueue(
      JOB_NAMES.OUTREACH_PACK,
      { companyId, taskId, requestId: taskId, userId },
      { jobId: `outreach-pack-${companyId}-${taskId}` },
    );

    return {
      ok: true,
      accepted: true,
      alreadyRunning: false,
      status,
      pack: serializeOutreachPack(repo.getOutreachPack(companyId)),
    };
  }

  async handleOutreachPackJob(job: Job) {
    const companyId = String(job.data.companyId || '');
    const userId = String(job.data.userId || resolveOwnerUserId() || 'system');
    const taskId = String(job.data.taskId || job.id || `pack-${companyId}`);
    this.logger.log(`outreach pack job companyId=${companyId}`);

    try {
      const result = await executeOutreachPackRun({
        companyId,
        taskId,
        requestId: String(job.data.requestId || taskId),
        userId,
      });
      return { ok: true, companyId, ...result };
    } catch (err) {
      if (err instanceof OutreachBusinessError) {
        return {
          ok: false,
          skipped: true,
          reason: err.code,
          companyId,
          error: err.message,
        };
      }
      throw err;
    }
  }

  async handleContactSearchJob(job: Job) {
    const companyId = String(job.data.companyId || '');
    const taskId = String(job.data.taskId || job.id || `scheduler-${companyId}`);
    const overwriteExisting = Boolean(job.data.overwriteExisting);
    this.logger.log(`outreach contacts job companyId=${companyId}`);

    if (!isDiscoveryInfoEnabled()) {
      this.logger.warn(`skip outreach contacts job: discovery_info_disabled companyId=${companyId}`);
      const prev = readJobState(companyId, 'contactSearch');
      if (prev.isRunning || prev.isQueued) {
        completeJobState(companyId, 'contactSearch', {
          error: '外联情报任务已暂停',
          errorCode: 'TASK_GROUP_DISABLED',
        });
      }
      return { ok: true, skipped: true, reason: 'discovery_info_disabled', companyId };
    }

    const result = await executeProspectContactSearchRun({
      companyId,
      taskId,
      requestId: String(job.data.requestId || taskId),
      overwriteExisting,
    });
    return { ok: true, companyId, ...result };
  }

  async handleDossierJob(job: Job) {
    const companyId = String(job.data.companyId || '');
    const userId = String(job.data.userId || resolveOwnerUserId() || 'system');
    const taskId = String(job.data.taskId || job.id || `scheduler-${companyId}`);
    this.logger.log(`outreach dossier job companyId=${companyId}`);

    if (!isDiscoveryInfoEnabled()) {
      this.logger.warn(`skip outreach dossier job: discovery_info_disabled companyId=${companyId}`);
      const prev = readJobState(companyId, 'dossier');
      if (prev.isRunning || prev.isQueued) {
        completeJobState(companyId, 'dossier', {
          error: '外联情报任务已暂停',
          errorCode: 'TASK_GROUP_DISABLED',
        });
      }
      return { ok: true, skipped: true, reason: 'discovery_info_disabled', companyId };
    }

    try {
      const result = await executeProspectDossierRun({
        companyId,
        taskId,
        requestId: String(job.data.requestId || taskId),
        userId,
      });
      return { ok: true, companyId, ...result };
    } catch (err) {
      // Business prerequisite failures are already persisted in job state; avoid BullMQ retries.
      if (err instanceof OutreachBusinessError) {
        return {
          ok: false,
          skipped: true,
          reason: err.code,
          companyId,
          error: err.message,
        };
      }
      throw err;
    }
  }
}

export function mapOutreachBusinessError(err: unknown): never {
  if (err instanceof OutreachBusinessError) {
    businessError(err.message, err.code, err.statusCode, err.meta);
  }
  throw err;
}
