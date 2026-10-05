import { Logger } from '@nestjs/common';
import { asc, desc, eq } from 'drizzle-orm';
import { chatJsonSchema, readLlmEnv, type JsonSchemaSpec } from '../agent/llm.js';
import { parseJson } from '../common/json.js';
import { resolveOwnerUserId } from '../common/owner.js';
import { getDb, schema } from '../db/index.js';
import { OutreachBusinessError } from './outreach.errors.js';
import { completeJobState, readJobState } from './outreach.job-state.js';
import { evaluateContactPrerequisite } from './dossier-run.js';
import * as repo from './outreach.repository.js';

const logger = new Logger('OutreachPack');

const STRING_ARRAY = { type: 'array', items: { type: 'string' } } as const;

const OUTREACH_PACK_SCHEMA: JsonSchemaSpec = {
  name: 'outreach_pack',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['outreachPack'],
    properties: {
      outreachPack: {
        type: 'object',
        additionalProperties: false,
        required: [
          'forPersona',
          'forTier',
          'openings',
          'emails',
          'playbook',
          'evidenceMap',
          'warnings',
        ],
        properties: {
          forPersona: { type: 'string' },
          forTier: { type: 'string', enum: ['A', 'B', 'C'] },
          openings: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['text', 'evidenceIds'],
              properties: {
                text: { type: 'string' },
                evidenceIds: STRING_ARRAY,
              },
            },
          },
          emails: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['subject', 'body', 'evidenceIds'],
              properties: {
                subject: { type: 'string' },
                body: { type: 'string' },
                evidenceIds: STRING_ARRAY,
              },
            },
          },
          playbook: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['replyType', 'goal', 'responseTemplate', 'nextStepTasks', 'evidenceIds'],
              properties: {
                replyType: { type: 'string' },
                goal: { type: 'string' },
                responseTemplate: { type: 'string' },
                nextStepTasks: STRING_ARRAY,
                evidenceIds: STRING_ARRAY,
              },
            },
          },
          evidenceMap: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['label', 'evidenceId', 'why'],
              properties: {
                label: { type: 'string' },
                evidenceId: { type: 'string' },
                why: { type: 'string' },
              },
            },
          },
          warnings: STRING_ARRAY,
        },
      },
    },
  },
};

type EvidenceItem = {
  id: string;
  label: string;
  title: string;
  content: string;
  type: string;
  tags: unknown[];
};

function buildCompanySignatureName(companyName: unknown): string {
  const rawName = String(companyName || '').trim();
  if (!rawName) return '我司';
  const collapsed = rawName.replace(/\s+/g, ' ');
  let cleaned = collapsed.replace(
    /\b(company|co\.?|co\.,? ltd\.?|limited|ltd\.?|inc\.?|incorporated|corp\.?|corporation|group|holdings?)\b/gi,
    '',
  );
  cleaned = cleaned.replace(/(有限公司|有限责任公司|股份有限公司|公司|集团)$/u, '').trim();
  cleaned = cleaned.replace(/\s{2,}/g, ' ').replace(/^[ ,.\-_/()[\]{}]+|[ ,.\-_/()[\]{}]+$/g, '');
  return cleaned || collapsed || '我司';
}

function replaceSignaturePlaceholder(text: unknown, signatureName: string): string {
  let normalized = String(text || '');
  if (!normalized) return '';
  normalized = normalized.replace(/\[(?:Your Name|YOUR NAME)\]/g, signatureName);
  normalized = normalized.replace(/(?<!\w)Your Name(?!\w)/g, signatureName);
  normalized = normalized.replace(/\[(?:Company Name|COMPANY NAME)\]/g, signatureName);
  normalized = normalized.replace(/(?<!\w)Company Name(?!\w)/g, signatureName);
  return normalized;
}

export function normalizeTierValue(...values: unknown[]): string {
  for (const value of values) {
    if (value === 'A' || value === 'B' || value === 'C') return String(value);
  }
  return 'B';
}

function getCompanyProfileContext(): Record<string, unknown> {
  const row =
    getDb()
      .select()
      .from(schema.companyProfile)
      .orderBy(asc(schema.companyProfile.createdAt))
      .get() ?? null;
  if (!row) {
    return {
      company_name: '我司',
      signature_name: '我司',
      core_products: [],
      differentiators: [],
      company_intro: null,
      tech_advantages: [],
      scenarios: [],
      target_industries: [],
      target_regions: [],
      buyer_personas: [],
      pain_points: [],
      buying_triggers: [],
    };
  }
  return {
    company_name: row.companyName || '我司',
    signature_name: buildCompanySignatureName(row.companyName || '我司'),
    core_products: parseJson(row.coreProducts, []),
    differentiators: parseJson(row.differentiators, []),
    company_intro: row.companyIntro,
    tech_advantages: parseJson(row.techAdvantages, []),
    scenarios: parseJson(row.scenarios, []),
    target_industries: parseJson(row.targetIndustries, []),
    target_regions: parseJson(row.targetRegions, []),
    buyer_personas: parseJson(row.buyerPersonas, []),
    pain_points: parseJson(row.painPoints, []),
    buying_triggers: parseJson(row.buyingTriggers, []),
  };
}

function loadActiveEvidenceContext(limit = 12): EvidenceItem[] {
  const rows = getDb()
    .select()
    .from(schema.evidence)
    .where(eq(schema.evidence.status, 'active'))
    .orderBy(desc(schema.evidence.updatedAt))
    .limit(limit)
    .all();
  return rows.map((row) => ({
    id: row.id,
    label: row.id,
    title: row.title || '',
    content: row.content || '',
    type: row.type || '',
    tags: parseJson(row.tags, []),
  }));
}

function truncateText(value: unknown, limit = 500): string {
  const textValue = String(value || '').trim();
  if (textValue.length <= limit) return textValue;
  return `${textValue.slice(0, limit)}...`;
}

function formatCompanyProfileForOutreachPrompt(profile: Record<string, unknown>): string {
  const coreProducts = Array.isArray(profile.core_products) ? profile.core_products : [];
  const techAdvantages = Array.isArray(profile.tech_advantages) ? profile.tech_advantages : [];
  const differentiators = Array.isArray(profile.differentiators) ? profile.differentiators : [];
  const buyerPersonas = Array.isArray(profile.buyer_personas) ? profile.buyer_personas : [];
  const painPoints = Array.isArray(profile.pain_points) ? profile.pain_points : [];

  return (
    '=== 我方客户画像 ===\n' +
    `公司名称：${profile.company_name || '我司'}\n` +
    `公司简介：${profile.company_intro || '暂无'}\n\n` +
    '核心产品：\n' +
    coreProducts
      .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
      .filter((item) => item.name)
      .map((item) => `- ${item.name}：${item.description || ''}`)
      .join('\n') +
    '\n\n技术优势：\n' +
    techAdvantages
      .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
      .filter((item) => item.title)
      .map((item) => `- ${item.title}：${item.description || ''}`)
      .join('\n') +
    '\n\n差异化优势：\n' +
    differentiators
      .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
      .filter((item) => item.point)
      .map((item) => `- ${item.point}：${item.description || ''}`)
      .join('\n') +
    '\n\n买家角色：\n' +
    buyerPersonas
      .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
      .filter((item) => item.role)
      .map(
        (item) =>
          `- ${item.role}（${item.title || ''}）：关注 ${Array.isArray(item.concerns) ? item.concerns.join(', ') : ''}`,
      )
      .join('\n') +
    '\n\n客户痛点：\n' +
    painPoints
      .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
      .filter((item) => item.pain)
      .map((item) => `- ${item.pain} -> ${item.howWeHelp || ''}`)
      .join('\n')
  ).trim();
}

function formatEvidenceForOutreachPrompt(evidences: EvidenceItem[]): string {
  if (!evidences.length) {
    return '=== 可引用证据 ===\n暂无可用证据，请勿编造 evidenceIds。';
  }
  const lines = evidences.map(
    (item) =>
      `[${item.id}] ${item.title}（类型：${item.type}）\n内容：${truncateText(item.content)}`,
  );
  return '=== 可引用证据 ===\n' + lines.join('\n---\n');
}

function stringList(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : [];
}

function normalizeOutreachPackOutput(
  value: unknown,
  fallbackTier: string | null | undefined,
  signatureName: string | null | undefined,
): Record<string, unknown> {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const pack =
    source.outreachPack && typeof source.outreachPack === 'object' && !Array.isArray(source.outreachPack)
      ? (source.outreachPack as Record<string, unknown>)
      : source;
  const resolvedSignatureName =
    signatureName ||
    buildCompanySignatureName(source.companyName || source.company_name || '我司');

  return {
    outreachPack: {
      forPersona: String(pack.forPersona || source.forPersona || '目标决策者'),
      forTier: normalizeTierValue(pack.forTier, source.forTier, fallbackTier),
      openings: (Array.isArray(pack.openings) ? pack.openings : [])
        .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
        .filter((item) => String(item.text || '').trim())
        .map((item) => ({
          text: String(item.text || '').trim(),
          evidenceIds: stringList(item.evidenceIds),
        })),
      emails: (Array.isArray(pack.emails) ? pack.emails : [])
        .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
        .filter(
          (item) =>
            String(item.subject || '').trim() && String(item.body || '').trim(),
        )
        .map((item) => ({
          subject: String(item.subject || '').trim(),
          body: replaceSignaturePlaceholder(String(item.body || '').trim(), resolvedSignatureName),
          evidenceIds: stringList(item.evidenceIds),
        })),
      whatsapps: (Array.isArray(pack.whatsapps) ? pack.whatsapps : [])
        .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
        .filter((item) => String(item.text || '').trim())
        .map((item) => ({
          text: String(item.text || '').trim(),
          evidenceIds: stringList(item.evidenceIds),
        })),
      playbook: (Array.isArray(pack.playbook) ? pack.playbook : [])
        .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
        .filter(
          (item) =>
            String(item.replyType || '').trim() &&
            String(item.goal || '').trim() &&
            String(item.responseTemplate || '').trim(),
        )
        .map((item) => ({
          replyType: String(item.replyType || '').trim(),
          goal: String(item.goal || '').trim(),
          responseTemplate: String(item.responseTemplate || '').trim(),
          nextStepTasks: stringList(item.nextStepTasks),
          evidenceIds: stringList(item.evidenceIds),
        })),
      evidenceMap: (Array.isArray(pack.evidenceMap) ? pack.evidenceMap : [])
        .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
        .filter(
          (item) =>
            String(item.label || '').trim() &&
            String(item.evidenceId || '').trim() &&
            String(item.why || '').trim(),
        )
        .map((item) => ({
          label: String(item.label || '').trim(),
          evidenceId: String(item.evidenceId || '').trim(),
          why: String(item.why || '').trim(),
        })),
      warnings: stringList(pack.warnings),
    },
  };
}

function resolveOutreachPackEvidenceIds(
  normalized: Record<string, unknown>,
  evidences: EvidenceItem[],
): Record<string, unknown> {
  const pack =
    normalized.outreachPack && typeof normalized.outreachPack === 'object'
      ? (normalized.outreachPack as Record<string, unknown>)
      : null;
  if (!pack) return normalized;

  const evidenceById = new Map(evidences.map((item) => [item.id, item]));

  const filterRealIds = (rawIds: unknown): string[] => {
    if (!Array.isArray(rawIds)) return [];
    const resolved: string[] = [];
    for (const rawId of rawIds) {
      const evidenceId = String(rawId || '').trim();
      if (evidenceId && evidenceById.has(evidenceId)) resolved.push(evidenceId);
    }
    return resolved;
  };

  for (const field of ['openings', 'emails', 'whatsapps', 'playbook'] as const) {
    const items = pack[field];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        (item as Record<string, unknown>).evidenceIds = filterRealIds(
          (item as Record<string, unknown>).evidenceIds,
        );
      }
    }
  }

  const rawMap = pack.evidenceMap;
  if (Array.isArray(rawMap)) {
    const resolvedMap: Array<Record<string, string>> = [];
    for (const item of rawMap) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const realId = String(row.evidenceId || '').trim();
      const source = evidenceById.get(realId);
      const title = String(source?.title || '').trim();
      const why = String(row.why || '').trim();
      if (realId && title && why) {
        resolvedMap.push({ label: title, evidenceId: realId, why });
      }
    }
    pack.evidenceMap = resolvedMap;
  }

  return normalized;
}

function extractLinkedInDraftsMap(content: unknown): Record<string, Record<string, unknown>> {
  if (!content || typeof content !== 'object' || Array.isArray(content)) return {};
  const rawMap = (content as Record<string, unknown>).linkedInDrafts;
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const normalized: Record<string, Record<string, unknown>> = {};
  for (const [key, draft] of Object.entries(rawMap as Record<string, unknown>)) {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) continue;
    const message = String((draft as Record<string, unknown>).message || '').trim();
    if (!message) continue;
    const row = draft as Record<string, unknown>;
    normalized[key] = {
      message,
      candidateId: row.candidateId || null,
      prospectCompanyId: row.prospectCompanyId || null,
      linkedInUrl: String(row.linkedInUrl || ''),
      toName: String(row.toName || '').trim(),
    };
  }
  return normalized;
}

function extractEmailDraftsMap(content: unknown): Record<string, Record<string, unknown>> {
  if (!content || typeof content !== 'object' || Array.isArray(content)) return {};
  const rawMap = (content as Record<string, unknown>).emailDrafts;
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const normalized: Record<string, Record<string, unknown>> = {};
  for (const [key, draft] of Object.entries(rawMap as Record<string, unknown>)) {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) continue;
    const row = draft as Record<string, unknown>;
    const subject = String(row.subject || '').trim();
    const body = String(row.body || '').trim();
    if (!subject || !body) continue;
    normalized[key] = {
      subject,
      body,
      toEmail: String(row.toEmail || '').trim(),
      toName: String(row.toName || '').trim(),
      candidateId: row.candidateId || null,
      prospectCompanyId: row.prospectCompanyId || null,
    };
  }
  return normalized;
}

function extractWhatsAppDraftsMap(content: unknown): Record<string, Record<string, unknown>> {
  if (!content || typeof content !== 'object' || Array.isArray(content)) return {};
  const rawMap = (content as Record<string, unknown>).whatsappDrafts;
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const normalized: Record<string, Record<string, unknown>> = {};
  for (const [key, draft] of Object.entries(rawMap as Record<string, unknown>)) {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) continue;
    const message = String((draft as Record<string, unknown>).message || '').trim();
    if (!message) continue;
    const row = draft as Record<string, unknown>;
    normalized[key] = {
      message,
      candidateId: row.candidateId || null,
      prospectCompanyId: row.prospectCompanyId || null,
      phone: String(row.phone || ''),
      toName: String(row.toName || '').trim(),
    };
  }
  return normalized;
}

export async function executeOutreachPackRun(opts: {
  companyId: string;
  taskId: string;
  requestId?: string;
  userId?: string;
}): Promise<Record<string, unknown>> {
  const companyId = opts.companyId;
  const taskId = opts.taskId;
  const requestId = opts.requestId || taskId;
  const userId = opts.userId || resolveOwnerUserId() || 'system';

  try {
    const company = repo.getProspectCompanyRow(companyId);
    if (!company) throw new Error('Company not found');

    const contacts = repo.listProspectContacts(companyId);
    const contactStatus = readJobState(companyId, 'contactSearch');
    evaluateContactPrerequisite(company, contacts, contactStatus);

    const profile = getCompanyProfileContext();
    const evidences = loadActiveEvidenceContext();
    const prompt =
      formatCompanyProfileForOutreachPrompt(profile) +
      '\n\n' +
      formatEvidenceForOutreachPrompt(evidences) +
      '\n\n=== 目标跟进公司 ===\n' +
      JSON.stringify(
        {
          name: company.name,
          industry: company.industry,
          country: company.country,
          description: company.description,
          tier: normalizeTierValue(company.tier),
          matchReasons: parseJson(company.matchReasons, []),
          approachAngle: company.approachAngle,
        },
        null,
        2,
      ) +
      '\n\n=== 已识别联系人 ===\n' +
      JSON.stringify(
        contacts.map((contact) => ({
          name: contact.name,
          role: contact.role,
          department: contact.department,
          seniority: contact.seniority,
          email: contact.email,
          phone: contact.phone,
          linkedInUrl: contact.linkedInUrl,
        })),
        null,
        2,
      ) +
      '\n\n=== 输出要求 ===\n' +
      JSON.stringify(
        {
          outreachPack: {
            forPersona: 'string',
            forTier: normalizeTierValue(company.tier),
            openings: [{ text: 'string', evidenceIds: ['真实 evidence id'] }],
            emails: [{ subject: 'string', body: 'string', evidenceIds: ['真实 evidence id'] }],
            playbook: [
              {
                replyType: 'interested',
                goal: 'string',
                responseTemplate: 'string',
                nextStepTasks: ['string'],
                evidenceIds: ['真实 evidence id'],
              },
            ],
            evidenceMap: [{ label: '证据标题', evidenceId: '真实 evidence id', why: 'string' }],
            warnings: ['string'],
          },
        },
        null,
        2,
      ) +
      '\n\n请严格按 schema 输出 JSON，不要输出解释，只能填写真实 evidence id，不要输出 E1/E2 这类占位编号。';

    const parsed = await chatJsonSchema<Record<string, unknown>>({
      system:
        '你是 B2B 出海获客文案与合规官。请基于我方客户画像、证据库、目标跟进公司和联系人，' +
        '输出结构化 JSON 外联方案。必须包含：开场白、邮件模板、跟进剧本、合规提醒。' +
        '核心主张优先关联证据，若没有合适证据则 evidenceIds 留空。不要输出匹配营销内容。',
      user: prompt,
      schema: OUTREACH_PACK_SCHEMA,
      temperature: 0.4,
      timeout: 180_000,
      maxTokens: 3000,
    });
    let output = normalizeOutreachPackOutput(
      parsed,
      company.tier,
      String(profile.signature_name || '我司'),
    );
    output = resolveOutreachPackEvidenceIds(output, evidences);

    const existingPack = repo.getOutreachPack(companyId);
    const existingContent = existingPack ? parseJson(existingPack.content, {}) : null;
    const emailDrafts = extractEmailDraftsMap(existingContent);
    if (Object.keys(emailDrafts).length) output = { ...output, emailDrafts };
    const linkedInDrafts = extractLinkedInDraftsMap(existingContent);
    if (Object.keys(linkedInDrafts).length) output = { ...output, linkedInDrafts };
    const whatsappDrafts = extractWhatsAppDraftsMap(existingContent);
    if (Object.keys(whatsappDrafts).length) output = { ...output, whatsappDrafts };

    const pack = repo.upsertOutreachPack(companyId, userId, output, {
      generatedBy: 'ai',
      model: readLlmEnv().model,
      evidenceIds: evidences.map((item) => item.id).filter(Boolean),
    });

    const status = completeJobState(companyId, 'outreachPack', {
      packId: pack.id,
      updatedAt: pack.updatedAt,
    });
    logger.log(
      `outreach pack generated: company_id=${companyId} request_id=${requestId} task_id=${taskId}`,
    );
    return { ok: true, pack, status };
  } catch (exc) {
    const message = exc instanceof Error ? exc.message : String(exc);
    const errorCode =
      exc instanceof OutreachBusinessError ? exc.code : 'OUTREACH_PACK_GENERATION_FAILED';
    completeJobState(companyId, 'outreachPack', { error: message, errorCode });
    if (exc instanceof OutreachBusinessError) {
      logger.warn(`outreach pack blocked: company_id=${companyId} code=${exc.code}`);
    } else {
      logger.error(
        `outreach pack generation failed: company_id=${companyId} request_id=${requestId} task_id=${taskId}`,
        exc instanceof Error ? exc.stack : String(exc),
      );
    }
    throw exc;
  }
}
