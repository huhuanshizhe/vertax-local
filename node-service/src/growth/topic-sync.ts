/**
 * Topic cluster sync from knowledge（对齐 Python growth/topic_sync.py）。
 */
import { desc, eq } from 'drizzle-orm';
import { chatJsonSchema, readLlmEnv, type JsonSchemaSpec } from '../agent/llm.js';
import { nowIso, parseJson } from '../common/json.js';
import { getDb, schema } from '../db/index.js';
import {
  bindTopicClusterBuyerRoles,
  ensureIcpContentCoverage,
  formatBuyerPersonasForPrompt,
  listBuyerPersonas,
} from './buyer-personas.js';
import { normalizeTopicClusterContent } from './topic-cluster.js';

export const TOPIC_CLUSTER_SYSTEM_PROMPT = `你是B2B出海 SEO/AEO/GEO 内容策略专家。基于企业认知与证据，生成可执行的 Topic Cluster JSON。

严格按 schema 输出 JSON 对象，结构包含 topicCluster / openQuestions / confidence。

规则：
- 至少 2 个 cluster；每个 cluster 至少 3 个 contentMap
- 证据 ID 必须来自输入
- contentMap[].targetRole 必须是用户提示中列出的 ICP role 原文，不得自造英文职位名
- 每个 ICP role 在全部 contentMap 中至少出现 1 次；优先让每个角色都拥有 TOFU/MOFU/BOFU 不同阶段的内容方向
- 面向用户的文案字段必须使用简体中文：topicCluster.name、customerUnderstanding、buyerUnderstanding、questionDirections、publishingDirections、clusters[].pillar/clusterName、contentMap[].title/briefGoal/targetQuestion、openQuestions 等；枚举字段（TOFU/MOFU/BOFU、intent、type）保持英文枚举值
- 内容方向标题要彼此差异化，避免多条共用同一英文前缀模板
- 只输出 JSON。`;

const STRING_ARRAY = { type: 'array', items: { type: 'string' } } as const;
const FUNNEL_ENUM = { type: 'string', enum: ['TOFU', 'MOFU', 'BOFU'] } as const;
const INTENT_ENUM = {
  type: 'string',
  enum: ['informational', 'commercial', 'transactional', 'navigational'],
} as const;
const CONTENT_INTENT_ENUM = {
  type: 'string',
  enum: ['informational', 'commercial', 'transactional'],
} as const;

const TOPIC_CLUSTER_SCHEMA: JsonSchemaSpec = {
  name: 'topic_cluster',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['topicCluster', 'openQuestions', 'confidence'],
    properties: {
      topicCluster: {
        type: 'object',
        additionalProperties: false,
        required: [
          'name',
          'customerUnderstanding',
          'buyerUnderstanding',
          'questionDirections',
          'publishingDirections',
          'clusters',
        ],
        properties: {
          name: { type: 'string' },
          customerUnderstanding: STRING_ARRAY,
          buyerUnderstanding: STRING_ARRAY,
          questionDirections: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['persona', 'role', 'question', 'stage', 'intent'],
              properties: {
                persona: { type: 'string' },
                role: { type: 'string' },
                question: { type: 'string' },
                stage: FUNNEL_ENUM,
                intent: INTENT_ENUM,
              },
            },
          },
          publishingDirections: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['mode', 'canAutoPublish', 'channel', 'purpose', 'contentTypes'],
              properties: {
                mode: { type: 'string', enum: ['integrated', 'suggested'] },
                canAutoPublish: { type: 'boolean' },
                channel: { type: 'string' },
                purpose: { type: 'string' },
                contentTypes: STRING_ARRAY,
              },
            },
          },
          clusters: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: [
                'pillar',
                'intent',
                'coreKeywords',
                'longTailKeywords',
                'aeoQuestions',
                'commercialKeywords',
                'negatives',
                'requiredEvidenceIds',
                'contentMap',
              ],
              properties: {
                pillar: { type: 'string' },
                intent: INTENT_ENUM,
                coreKeywords: STRING_ARRAY,
                longTailKeywords: STRING_ARRAY,
                aeoQuestions: STRING_ARRAY,
                commercialKeywords: STRING_ARRAY,
                negatives: STRING_ARRAY,
                requiredEvidenceIds: STRING_ARRAY,
                contentMap: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: [
                      'type',
                      'title',
                      'briefGoal',
                      'funnel',
                      'intent',
                      'mustUseEvidenceIds',
                      'targetQuestion',
                      'targetRole',
                    ],
                    properties: {
                      type: {
                        type: 'string',
                        enum: [
                          'BuyingGuide',
                          'FAQ',
                          'Whitepaper',
                          'Comparison',
                          'CaseStudy',
                          'TechnicalDoc',
                        ],
                      },
                      title: { type: 'string' },
                      briefGoal: { type: 'string' },
                      funnel: FUNNEL_ENUM,
                      intent: CONTENT_INTENT_ENUM,
                      mustUseEvidenceIds: STRING_ARRAY,
                      targetQuestion: { type: 'string' },
                      targetRole: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      openQuestions: STRING_ARRAY,
      confidence: { type: 'number' },
    },
  },
};

function loadCompanyProfile() {
  const profile = getDb()
    .select()
    .from(schema.companyProfile)
    .where(eq(schema.companyProfile.profileKey, 'default'))
    .get();
  if (!profile || !profile.companyName) {
    throw new Error('请先完善企业档案（企业名称与核心信息）');
  }
  return profile;
}

function loadEvidences(evidenceIds?: string[], limit = 20): Array<{
  id: string;
  title: string;
  content: string;
  type: string;
}> {
  const db = getDb();
  if (evidenceIds?.length) {
    const rows = db.select().from(schema.evidence).where(eq(schema.evidence.status, 'active')).all();
    const idSet = new Set(evidenceIds);
    return rows
      .filter((r) => idSet.has(r.id))
      .map((r) => ({ id: r.id, title: r.title, content: r.content, type: r.type }));
  }
  return db
    .select()
    .from(schema.evidence)
    .where(eq(schema.evidence.status, 'active'))
    .orderBy(desc(schema.evidence.createdAt))
    .limit(limit)
    .all()
    .map((r) => ({ id: r.id, title: r.title, content: r.content, type: r.type }));
}

function profilePayload(profile: typeof schema.companyProfile.$inferSelect) {
  return {
    companyName: profile.companyName || '',
    companyIntro: profile.companyIntro || '',
    coreProducts: parseJson(profile.coreProducts, []),
    techAdvantages: parseJson(profile.techAdvantages, []),
    scenarios: parseJson(profile.scenarios, []),
    differentiators: parseJson(profile.differentiators, []),
    targetIndustries: parseJson(profile.targetIndustries, []),
    targetRegions: parseJson(profile.targetRegions, []),
    buyerPersonas: parseJson(profile.buyerPersonas, []),
    painPoints: parseJson(profile.painPoints, []),
    buyingTriggers: parseJson(profile.buyingTriggers, []),
  };
}

function formatEvidencesForPrompt(
  evidences: Array<{ id: string; title: string; content: string }>,
): string {
  if (!evidences.length) return '';
  const lines = ['=== 可用证据 ==='];
  for (const item of evidences) {
    lines.push(`- ID: ${item.id}`);
    lines.push(`  标题: ${item.title}`);
    lines.push(`  摘要: ${String(item.content || '').slice(0, 500)}`);
  }
  return `${lines.join('\n')}\n\n`;
}

export async function syncTopicClusterFromKnowledge(opts?: {
  focusSegment?: string | null;
  evidenceIds?: string[];
}): Promise<{ content: Record<string, unknown>; source_meta: Record<string, unknown> }> {
  readLlmEnv(); // throws if missing key

  const profile = loadCompanyProfile();
  const evidences = loadEvidences(opts?.evidenceIds);
  const company = profilePayload(profile);
  const buyerPersonas = listBuyerPersonas(company.buyerPersonas);
  if (!buyerPersonas.length) {
    throw new Error('请先在企业档案中配置目标客户画像（ICP）');
  }

  const userPrompt =
    `=== 企业认知 ===\n${JSON.stringify(company, null, 2)}\n\n` +
    formatBuyerPersonasForPrompt(buyerPersonas) +
    formatEvidencesForPrompt(evidences) +
    (opts?.focusSegment ? `=== 聚焦细分市场 ===\n${opts.focusSegment}\n` : '') +
    '\n请生成完整 Topic Cluster JSON（用户可见文案一律简体中文）。';

  const env = readLlmEnv();
  const parsed = await chatJsonSchema<Record<string, unknown>>({
    system: TOPIC_CLUSTER_SYSTEM_PROMPT,
    user: userPrompt,
    schema: TOPIC_CLUSTER_SCHEMA,
    temperature: 0.4,
    timeout: 300_000,
    maxTokens: 8192,
  });
  let normalized = normalizeTopicClusterContent(parsed);
  normalized = bindTopicClusterBuyerRoles(normalized, buyerPersonas);
  const evidenceIdList = evidences.map((e) => e.id).filter(Boolean);
  const covered = ensureIcpContentCoverage(normalized, buyerPersonas, evidenceIdList);
  normalized = covered.content;
  const syncedAt = nowIso();
  normalized.lastSyncedAt = syncedAt;
  normalized.evidenceIds = evidenceIdList;

  const sourceMeta = {
    syncedAt,
    evidenceCount: evidences.length,
    focusSegment: opts?.focusSegment ?? null,
    model: env.model,
    icpCoverageWarnings: covered.warnings,
    icpAutoFilledRoles:
      ((normalized.icpCoverageMeta as Record<string, unknown> | undefined)?.autoFilledRoles as
        | string[]
        | undefined) || [],
  };
  return { content: normalized, source_meta: sourceMeta };
}
