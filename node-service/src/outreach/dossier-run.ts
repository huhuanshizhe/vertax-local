import { HttpStatus, Logger } from '@nestjs/common';
import { chatJsonSchema, readLlmEnv, type JsonSchemaSpec } from '../agent/llm.js';
import { parseJson } from '../common/json.js';
import { resolveOwnerUserId } from '../common/owner.js';
import type { schema } from '../db/index.js';
import { coerceStringList } from './outreach-json.js';
import { OutreachBusinessError } from './outreach.errors.js';
import {
  beginJobState,
  completeJobState,
  readJobState,
} from './outreach.job-state.js';
import * as repo from './outreach.repository.js';

const logger = new Logger('OutreachDossier');
const DOSSIER_GENERATION_TIMEOUT_MS = 240_000;

const STRING_ARRAY = { type: 'array', items: { type: 'string' } } as const;

const DOSSIER_SCHEMA: JsonSchemaSpec = {
  name: 'prospect_dossier',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['dossier'],
    properties: {
      dossier: {
        type: 'object',
        additionalProperties: false,
        required: [
          'companyOverview',
          'decisionMakerAnalysis',
          'businessOpportunities',
          'intelligenceSummary',
          'matchAnalysis',
          'riskAlerts',
          'recommendedApproach',
        ],
        properties: {
          companyOverview: {
            type: 'object',
            additionalProperties: false,
            required: ['summary', 'keyFacts', 'dataGaps'],
            properties: {
              summary: { type: 'string' },
              keyFacts: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['label', 'value', 'source'],
                  properties: {
                    label: { type: 'string' },
                    value: { type: 'string' },
                    source: { type: 'string' },
                  },
                },
              },
              dataGaps: STRING_ARRAY,
            },
          },
          decisionMakerAnalysis: {
            type: 'object',
            additionalProperties: false,
            required: ['contacts', 'orgStructureInsight', 'dataGaps'],
            properties: {
              contacts: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['name', 'role', 'seniority', 'influence', 'approachAngle', 'source'],
                  properties: {
                    name: { type: 'string' },
                    role: { type: 'string' },
                    seniority: { type: 'string' },
                    influence: { type: 'string' },
                    approachAngle: { type: 'string' },
                    source: { type: 'string' },
                  },
                },
              },
              orgStructureInsight: { type: 'string' },
              dataGaps: STRING_ARRAY,
            },
          },
          businessOpportunities: {
            type: 'object',
            additionalProperties: false,
            required: ['opportunities', 'dataGaps'],
            properties: {
              opportunities: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['title', 'stage', 'value', 'deadline', 'relevance', 'source'],
                  properties: {
                    title: { type: 'string' },
                    stage: { type: 'string' },
                    value: { type: 'string' },
                    deadline: { type: 'string' },
                    relevance: { type: 'string' },
                    source: { type: 'string' },
                  },
                },
              },
              dataGaps: STRING_ARRAY,
            },
          },
          intelligenceSummary: {
            type: 'object',
            additionalProperties: false,
            required: ['funding', 'news', 'competitors', 'dataGaps'],
            properties: {
              funding: { type: 'string' },
              news: { type: 'string' },
              competitors: { type: 'string' },
              dataGaps: STRING_ARRAY,
            },
          },
          matchAnalysis: {
            type: 'object',
            additionalProperties: false,
            required: ['overallScore', 'matchReasons', 'relevanceInsights', 'dataGaps'],
            properties: {
              overallScore: { type: 'number' },
              matchReasons: STRING_ARRAY,
              relevanceInsights: STRING_ARRAY,
              dataGaps: STRING_ARRAY,
            },
          },
          riskAlerts: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['risk', 'severity', 'basis'],
              properties: {
                risk: { type: 'string' },
                severity: { type: 'string', enum: ['high', 'medium', 'low'] },
                basis: { type: 'string' },
              },
            },
          },
          recommendedApproach: {
            type: 'object',
            additionalProperties: false,
            required: ['nextSteps', 'talkingPoints', 'avoidTopics'],
            properties: {
              nextSteps: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['action', 'priority', 'rationale'],
                  properties: {
                    action: { type: 'string' },
                    priority: { type: 'string', enum: ['high', 'medium', 'low'] },
                    rationale: { type: 'string' },
                  },
                },
              },
              talkingPoints: STRING_ARRAY,
              avoidTopics: STRING_ARRAY,
            },
          },
        },
      },
    },
  },
};

type CompanyRow = typeof schema.prospectCompany.$inferSelect;
type ContactRow = typeof schema.prospectContact.$inferSelect;
type CandidateRow = typeof schema.pyRadarCandidates.$inferSelect;

function normalizeContactNameKey(value: unknown): string | null {
  const textValue = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
  return textValue || null;
}

function contactRolePriority(role: unknown, title: unknown): number {
  const textValue = `${role || ''} ${title || ''}`.toLowerCase();
  if (['founder', 'owner'].some((k) => textValue.includes(k))) return 300;
  if (
    [
      'ceo',
      'chief executive',
      'president',
      'managing director',
      'general manager',
      'coo',
      'chief operating officer',
    ].some((k) => textValue.includes(k))
  ) {
    return 200;
  }
  if (
    [
      'business development director',
      'commercial director',
      'sales director',
      'operations director',
      'supply chain director',
    ].some((k) => textValue.includes(k))
  ) {
    return 150;
  }
  if (
    ['procurement manager', 'purchasing manager', 'procurement', 'purchase', 'sourcing'].some((k) =>
      textValue.includes(k),
    )
  ) {
    return 100;
  }
  if (
    [
      'operations manager',
      'supply chain manager',
      'logistics manager',
      'sales manager',
      'business development manager',
      'commercial manager',
    ].some((k) => textValue.includes(k))
  ) {
    return 80;
  }
  return 0;
}

function dedupePersistedContacts(contacts: ContactRow[]): ContactRow[] {
  const keyed = new Map<string, ContactRow>();
  for (const item of contacts) {
    const dedupeKey = normalizeContactNameKey(item.name);
    if (!dedupeKey) continue;
    const existing = keyed.get(dedupeKey);
    if (!existing) {
      keyed.set(dedupeKey, item);
      continue;
    }
    if (contactRolePriority(item.role, item.role) > contactRolePriority(existing.role, existing.role)) {
      keyed.set(dedupeKey, item);
    }
  }
  return [...keyed.values()].sort((a, b) => {
    const pri = contactRolePriority(b.role, b.role) - contactRolePriority(a.role, a.role);
    if (pri !== 0) return pri;
    return String(a.name || '')
      .toLowerCase()
      .localeCompare(String(b.name || '').toLowerCase());
  });
}

function extractCandidateContext(candidate: CandidateRow | null): Record<string, unknown> | null {
  if (!candidate) return null;
  const payload = parseJson<Record<string, unknown>>(candidate.rawPayload, {});
  const intelligence =
    payload.intelligence && typeof payload.intelligence === 'object' && !Array.isArray(payload.intelligence)
      ? (payload.intelligence as Record<string, unknown>)
      : {};

  const summarizeSignal = (key: string): Record<string, unknown> | null => {
    const value = intelligence[key];
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    const summary = typeof row.summary === 'string' ? row.summary : null;
    let items: unknown[] | null = null;
    for (const candidateKey of ['details', 'highlights', 'competitors']) {
      const current = row[candidateKey];
      if (Array.isArray(current)) {
        items = current.slice(0, 3);
        break;
      }
    }
    return { summary, items: items || [] };
  };

  return {
    tier: candidate.tier,
    confidence: candidate.confidence,
    source: candidate.source,
    sourceUrl: candidate.sourceUrl,
    matchReasons: parseJson(candidate.matchReasons, []),
    approachAngle: candidate.approachAngle,
    intelligence: {
      funding: summarizeSignal('funding'),
      news: summarizeSignal('news'),
      competitors: summarizeSignal('competitors'),
    },
  };
}

export function extractCandidateDossierInputs(candidate: CandidateRow | null): {
  intelligence: Record<string, unknown>;
  opportunities: unknown[];
  activityScore: Record<string, unknown>;
  sourceErrors: Record<string, unknown>;
} {
  if (!candidate) {
    throw new OutreachBusinessError(
      '当前公司缺少来源候选，无法生成背调简报。',
      'CANDIDATE_CONTEXT_REQUIRED',
      HttpStatus.CONFLICT,
    );
  }

  const payload = parseJson<Record<string, unknown>>(candidate.rawPayload, {});
  const intelligence =
    payload.intelligence && typeof payload.intelligence === 'object' && !Array.isArray(payload.intelligence)
      ? (payload.intelligence as Record<string, unknown>)
      : {};
  const opportunities = Array.isArray(payload.opportunities) ? payload.opportunities : [];
  const activityScore =
    payload.activityScore && typeof payload.activityScore === 'object' && !Array.isArray(payload.activityScore)
      ? (payload.activityScore as Record<string, unknown>)
      : {};
  const intelligenceMeta =
    payload.intelligenceMeta &&
    typeof payload.intelligenceMeta === 'object' &&
    !Array.isArray(payload.intelligenceMeta)
      ? (payload.intelligenceMeta as Record<string, unknown>)
      : {};
  const sourceErrors =
    intelligenceMeta.sourceErrors &&
    typeof intelligenceMeta.sourceErrors === 'object' &&
    !Array.isArray(intelligenceMeta.sourceErrors)
      ? (intelligenceMeta.sourceErrors as Record<string, unknown>)
      : {};

  const hasIntelligence = ['funding', 'news', 'competitors'].some((key) => {
    const block = intelligence[key];
    if (!block || typeof block !== 'object' || Array.isArray(block)) return false;
    const summary = String((block as Record<string, unknown>).summary || '').trim();
    return Boolean(summary) && summary !== '数据待补充';
  });

  if (!hasIntelligence) {
    const details: string[] = [];
    const intelligenceSourceErrors =
      sourceErrors.intelligence &&
      typeof sourceErrors.intelligence === 'object' &&
      !Array.isArray(sourceErrors.intelligence)
        ? (sourceErrors.intelligence as Record<string, unknown>)
        : {};
    if (Object.keys(intelligenceSourceErrors).length) {
      details.push(
        '最近一次「获取情报」时的情报源异常：' +
          Object.entries(intelligenceSourceErrors)
            .map(([k, v]) => `${k}=${v}`)
            .join('；'),
      );
    }
    throw new OutreachBusinessError(
      '需先在候选池执行“获取情报”，当前公司尚未沉淀可用公司情报。' +
        (details[0] ? ` ${details[0]}` : ''),
      'CANDIDATE_INTELLIGENCE_REQUIRED',
      HttpStatus.CONFLICT,
      { candidateId: String(candidate.id), sourceErrors },
    );
  }

  if (typeof activityScore.overallScore !== 'number') {
    throw new OutreachBusinessError(
      '需先在候选池执行“获取情报”，当前公司尚未生成活跃度。',
      'CANDIDATE_ACTIVITY_REQUIRED',
      HttpStatus.CONFLICT,
      { candidateId: String(candidate.id), sourceErrors },
    );
  }

  return { intelligence, opportunities, activityScore, sourceErrors };
}

export function evaluateContactPrerequisite(
  company: CompanyRow,
  contacts: ContactRow[],
  status: Record<string, unknown>,
): Record<string, unknown> {
  const contactCount = contacts.length;
  const completedBefore = Boolean(
    contactCount > 0 ||
      company.enrichmentStatus === 'completed' ||
      company.lastEnrichedAt != null ||
      (status.finishedAt && !status.error),
  );
  if (!completedBefore) {
    throw new OutreachBusinessError(
      '需先生成联系人信息，当前公司尚未完成联系人搜索。',
      'CONTACT_SEARCH_REQUIRED',
      HttpStatus.CONFLICT,
      { contactStatus: status },
    );
  }
  return {
    generatedBefore: completedBefore,
    contactCount,
    contactStatus: status,
    contactDataGap: contactCount === 0,
  };
}

export function validateDossierPrerequisites(company: CompanyRow): {
  contacts: ContactRow[];
  contactStatus: Record<string, unknown>;
  contactContext: Record<string, unknown>;
  candidate: CandidateRow | null;
  candidateInputs: ReturnType<typeof extractCandidateDossierInputs>;
} {
  const contacts = dedupePersistedContacts(repo.listProspectContacts(company.id));
  const contactStatus = readJobState(company.id, 'contactSearch');
  const contactContext = evaluateContactPrerequisite(company, contacts, contactStatus);
  const candidate = repo.getSourceCandidate(company);
  const candidateInputs = extractCandidateDossierInputs(candidate);
  return { contacts, contactStatus, contactContext, candidate, candidateInputs };
}

function ensureList(target: Record<string, unknown>, key: string): unknown[] {
  const value = target[key];
  if (!Array.isArray(value)) {
    target[key] = [];
    return target[key] as unknown[];
  }
  return value;
}

function normalizeDossierContent(
  content: Record<string, unknown>,
  opts: {
    contactContext: Record<string, unknown>;
    opportunities: unknown[];
    opportunitySourceErrors: Record<string, unknown>;
    intelligence: Record<string, unknown>;
  },
): Record<string, unknown> {
  const dossier =
    content.dossier && typeof content.dossier === 'object' && !Array.isArray(content.dossier)
      ? (content.dossier as Record<string, unknown>)
      : content;
  content.dossier = dossier;

  const companyOverview =
    dossier.companyOverview && typeof dossier.companyOverview === 'object'
      ? (dossier.companyOverview as Record<string, unknown>)
      : { summary: '', keyFacts: [], dataGaps: [] };
  dossier.companyOverview = companyOverview;

  const decisionAnalysis =
    dossier.decisionMakerAnalysis && typeof dossier.decisionMakerAnalysis === 'object'
      ? (dossier.decisionMakerAnalysis as Record<string, unknown>)
      : { contacts: [], orgStructureInsight: '', dataGaps: [] };
  dossier.decisionMakerAnalysis = decisionAnalysis;

  const matchAnalysis =
    dossier.matchAnalysis && typeof dossier.matchAnalysis === 'object'
      ? (dossier.matchAnalysis as Record<string, unknown>)
      : { overallScore: 0, matchReasons: [], relevanceInsights: [], dataGaps: [] };
  dossier.matchAnalysis = matchAnalysis;

  const businessOpportunities =
    dossier.businessOpportunities && typeof dossier.businessOpportunities === 'object'
      ? (dossier.businessOpportunities as Record<string, unknown>)
      : { opportunities: [], dataGaps: [] };
  dossier.businessOpportunities = businessOpportunities;

  const intelligenceSummary =
    dossier.intelligenceSummary && typeof dossier.intelligenceSummary === 'object'
      ? (dossier.intelligenceSummary as Record<string, unknown>)
      : { funding: '', news: '', competitors: '', dataGaps: [] };
  dossier.intelligenceSummary = intelligenceSummary;

  if (!Array.isArray(dossier.riskAlerts)) dossier.riskAlerts = [];
  if (!dossier.recommendedApproach || typeof dossier.recommendedApproach !== 'object') {
    dossier.recommendedApproach = { nextSteps: [], talkingPoints: [], avoidTopics: [] };
  }

  if (opts.contactContext.contactDataGap) {
    ensureList(decisionAnalysis, 'dataGaps').push('联系人检索已执行，但当前未沉淀可用联系人。');
  }
  if (!opts.opportunities.length) {
    ensureList(businessOpportunities, 'dataGaps').push('未检索到明确可用的公开商机。');
  }
  if (Object.keys(opts.opportunitySourceErrors).length) {
    ensureList(businessOpportunities, 'dataGaps').push(
      '部分商机数据源失败：' +
        Object.entries(opts.opportunitySourceErrors)
          .map(([k, v]) => `${k}: ${v}`)
          .join('；'),
    );
  }

  const fundingSummary =
    opts.intelligence.funding && typeof opts.intelligence.funding === 'object'
      ? (opts.intelligence.funding as Record<string, unknown>)
      : {};
  const newsSummary =
    opts.intelligence.news && typeof opts.intelligence.news === 'object'
      ? (opts.intelligence.news as Record<string, unknown>)
      : {};
  const competitorsSummary =
    opts.intelligence.competitors && typeof opts.intelligence.competitors === 'object'
      ? (opts.intelligence.competitors as Record<string, unknown>)
      : {};
  if (!String(fundingSummary.summary || '').trim()) {
    ensureList(intelligenceSummary, 'dataGaps').push('融资/财务动态数据待补充');
  }
  if (!String(newsSummary.summary || '').trim()) {
    ensureList(intelligenceSummary, 'dataGaps').push('新闻动态数据待补充');
  }
  if (!String(competitorsSummary.summary || '').trim()) {
    ensureList(intelligenceSummary, 'dataGaps').push('竞品态势数据待补充');
  }
  if (!companyOverview.summary) {
    ensureList(companyOverview, 'dataGaps').push('公司概览摘要需补充');
  }
  if (!matchAnalysis.matchReasons) {
    ensureList(matchAnalysis, 'dataGaps').push('匹配理由不足');
  }

  matchAnalysis.matchReasons = coerceStringList(matchAnalysis.matchReasons);
  matchAnalysis.relevanceInsights = coerceStringList(matchAnalysis.relevanceInsights);
  matchAnalysis.dataGaps = coerceStringList(matchAnalysis.dataGaps);

  const overallScore = matchAnalysis.overallScore;
  if (typeof overallScore === 'number') {
    let normalizedScore = overallScore;
    if (normalizedScore > 1) normalizedScore = normalizedScore / 100;
    matchAnalysis.overallScore = Math.max(0, Math.min(normalizedScore, 1));
  }

  return content;
}

function buildDossierPrompt(opts: {
  company: CompanyRow;
  contacts: ContactRow[];
  candidateContext: Record<string, unknown> | null;
  opportunities: unknown[];
  opportunitySourceErrors: Record<string, unknown>;
  intelligence: Record<string, unknown>;
  contactContext: Record<string, unknown>;
}): { system: string; user: string } {
  const system =
    '你是 B2B 客户背调分析师。请只基于提供的数据生成结构化背调简报。' +
    '不能编造事实；若信息缺失，必须在对应 dataGaps 中显式标明。' +
    '严格按 schema 输出 JSON 对象（根字段 dossier）。';
  const user = JSON.stringify({
    task: 'generate_prospect_dossier',
    company: {
      name: opts.company.name,
      website: opts.company.website,
      country: opts.company.country,
      city: opts.company.city,
      industry: opts.company.industry,
      description: opts.company.description,
      tier: opts.company.tier,
      status: opts.company.status,
      matchReasons: parseJson(opts.company.matchReasons, null),
      approachAngle: opts.company.approachAngle,
    },
    contactContext: {
      generatedBefore: opts.contactContext.generatedBefore,
      contactCount: opts.contactContext.contactCount,
      dataGap: opts.contactContext.contactDataGap,
    },
    contacts: opts.contacts.map((contact) => ({
      name: contact.name,
      role: contact.role,
      department: contact.department,
      seniority: contact.seniority,
      email: contact.email,
      phone: contact.phone,
      linkedInUrl: contact.linkedInUrl,
      source: contact.sourceUrl,
    })),
    opportunities: opts.opportunities,
    opportunitySourceErrors: opts.opportunitySourceErrors,
    candidateSignals: opts.candidateContext,
    intelligence: opts.intelligence,
  });
  return { system, user };
}

async function runProspectDossierJob(opts: {
  companyId: string;
  taskId: string;
  userId: string;
}): Promise<Record<string, unknown>> {
  const company = repo.getProspectCompanyRow(opts.companyId);
  if (!company) throw new Error('prospect company not found');

  const prerequisites = validateDossierPrerequisites(company);
  const { contacts, contactContext, candidate, candidateInputs } = prerequisites;
  const opportunities = candidateInputs.opportunities;
  let opportunitySourceErrors: Record<string, unknown> = {};
  if (
    candidateInputs.sourceErrors.opportunities &&
    typeof candidateInputs.sourceErrors.opportunities === 'object' &&
    !Array.isArray(candidateInputs.sourceErrors.opportunities)
  ) {
    opportunitySourceErrors = candidateInputs.sourceErrors.opportunities as Record<string, unknown>;
  }
  const intelligence = candidateInputs.intelligence;
  const candidateContext = extractCandidateContext(candidate);
  if (candidateContext) {
    candidateContext.activityScore = candidateInputs.activityScore;
  }

  const prompt = buildDossierPrompt({
    company,
    contacts,
    candidateContext,
    opportunities,
    opportunitySourceErrors,
    intelligence,
    contactContext,
  });
  let content = await chatJsonSchema<Record<string, unknown>>({
    system: prompt.system,
    user: prompt.user,
    schema: DOSSIER_SCHEMA,
    temperature: 0.2,
    timeout: DOSSIER_GENERATION_TIMEOUT_MS,
    maxTokens: 4000,
  });
  content = normalizeDossierContent(content, {
    contactContext,
    opportunities,
    opportunitySourceErrors,
    intelligence,
  });

  const modelName = readLlmEnv().model;
  const persisted = repo.upsertDossierContent(opts.companyId, opts.userId, content, {
    generatedBy: 'node-ai',
    model: modelName,
  });
  const status = completeJobState(opts.companyId, 'dossier', {
    createdAt: persisted.updatedAt || persisted.createdAt,
  });

  logger.log(
    `prospect dossier generated: company_id=${opts.companyId} task_id=${opts.taskId} dossier_id=${persisted.id}`,
  );
  return {
    latest: {
      id: persisted.id,
      content: parseJson(persisted.content, {}),
      createdAt: persisted.updatedAt || persisted.createdAt,
    },
    status,
  };
}

export async function executeProspectDossierRun(opts: {
  companyId: string;
  taskId: string;
  requestId?: string;
  userId?: string;
}): Promise<Record<string, unknown>> {
  const companyId = opts.companyId;
  const taskId = opts.taskId;
  const requestId = opts.requestId || taskId;
  const userId = opts.userId || resolveOwnerUserId() || 'system';

  if (!repo.getProspectCompanyRow(companyId)) {
    logger.warn(
      `skip orphan prospect dossier task: company_id=${companyId} request_id=${requestId} task_id=${taskId}`,
    );
    return {
      skipped: true,
      reason: 'prospect company not found',
      status: {
        companyId,
        isQueued: false,
        isRunning: false,
        finishedAt: null,
        error: null,
        errorCode: null,
        requestId,
        taskId,
        createdAt: null,
      },
    };
  }

  const latestDossier = repo.getLatestDossier(companyId);
  const currentStatus = readJobState(companyId, 'dossier');
  const sameTaskReplayed =
    !currentStatus.isRunning &&
    !currentStatus.isQueued &&
    Boolean(currentStatus.finishedAt || currentStatus.createdAt) &&
    (currentStatus.taskId === taskId || currentStatus.requestId === requestId);
  const isManualRerun = String(taskId).startsWith('manual-');
  const persistedCompletionReplayed = !isManualRerun && latestDossier != null;

  if (sameTaskReplayed || persistedCompletionReplayed) {
    logger.warn(
      `skip replayed prospect dossier task: company_id=${companyId} request_id=${requestId} task_id=${taskId}`,
    );
    const latestCreatedAt = latestDossier
      ? latestDossier.updatedAt || latestDossier.createdAt
      : currentStatus.createdAt;
    return {
      skipped: true,
      reason: 'dossier task already completed',
      latest: latestDossier
        ? {
            id: latestDossier.id,
            content: parseJson(latestDossier.content, {}),
            createdAt: latestCreatedAt,
          }
        : null,
      status: {
        companyId,
        isQueued: false,
        isRunning: false,
        startedAt: currentStatus.startedAt ?? null,
        finishedAt: latestCreatedAt || currentStatus.finishedAt || null,
        error: null,
        errorCode: null,
        requestId: currentStatus.requestId || requestId,
        taskId: currentStatus.taskId || taskId,
        createdAt: latestCreatedAt ?? null,
      },
    };
  }

  beginJobState(companyId, 'dossier', taskId);

  try {
    return await runProspectDossierJob({ companyId, taskId, userId });
  } catch (exc) {
    const message = exc instanceof Error ? exc.message : String(exc);
    const errorCode =
      exc instanceof OutreachBusinessError ? exc.code : 'DOSSIER_GENERATION_FAILED';
    completeJobState(companyId, 'dossier', { error: message, errorCode });
    if (exc instanceof OutreachBusinessError) {
      logger.warn(`prospect dossier blocked: company_id=${companyId} code=${exc.code}`);
    } else {
      logger.error(
        `prospect dossier generation failed: company_id=${companyId} request_id=${requestId} task_id=${taskId}`,
        exc instanceof Error ? exc.stack : String(exc),
      );
    }
    throw exc;
  }
}
