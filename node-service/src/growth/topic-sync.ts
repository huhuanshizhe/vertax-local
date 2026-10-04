/**
 * Topic cluster sync from knowledge（对齐 Python growth/topic_sync.py）。
 */
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { desc, eq } from 'drizzle-orm';
import { createChatModel, readLlmEnv } from '../agent/llm.js';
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

输出严格 JSON，结构：
{
  "topicCluster": {
    "name": "细分市场名称",
    "customerUnderstanding": ["..."],
    "buyerUnderstanding": ["..."],
    "questionDirections": [{"persona":"", "role":"", "question":"", "stage":"TOFU|MOFU|BOFU", "intent":"informational|commercial|transactional|navigational"}],
    "publishingDirections": [{"mode":"integrated|suggested", "canAutoPublish": false, "channel":"", "purpose":"", "contentTypes":[]}],
    "clusters": [{
      "pillar": "支柱名",
      "intent": "informational|commercial|transactional|navigational",
      "coreKeywords": [],
      "longTailKeywords": [],
      "aeoQuestions": [],
      "commercialKeywords": [],
      "negatives": [],
      "requiredEvidenceIds": [],
      "contentMap": [{
        "type": "BuyingGuide|FAQ|Whitepaper|Comparison|CaseStudy|TechnicalDoc",
        "title": "",
        "briefGoal": "",
        "funnel": "TOFU|MOFU|BOFU",
        "intent": "informational|commercial|transactional",
        "mustUseEvidenceIds": [],
        "targetQuestion": "",
        "targetRole": "必须从企业档案目标客户画像的 role 字段中选取"
      }]
    }]
  },
  "openQuestions": [],
  "confidence": 0.8
}

规则：
- 至少 2 个 cluster；每个 cluster 至少 3 个 contentMap
- 证据 ID 必须来自输入
- contentMap[].targetRole 必须是用户提示中列出的 ICP role 原文，不得自造英文职位名
- 每个 ICP role 在全部 contentMap 中至少出现 1 次；优先让每个角色都拥有 TOFU/MOFU/BOFU 不同阶段的内容方向
- 只输出 JSON。`;

function parseJsonFromLlm(content: string): Record<string, unknown> {
  let raw = content.trim();
  if (raw.startsWith('```')) {
    raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('LLM output must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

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
    '\n请生成完整 Topic Cluster JSON。';

  const env = readLlmEnv();
  const model = createChatModel({
    thinking: false,
    temperature: 0.4,
    timeout: 300_000,
    maxTokens: 8192,
  });
  const res = await model.invoke([
    new SystemMessage(TOPIC_CLUSTER_SYSTEM_PROMPT),
    new HumanMessage(userPrompt),
  ]);
  const contentText = typeof res.content === 'string' ? res.content : String(res.content ?? '');
  if (!contentText.trim()) throw new Error('Topic cluster LLM 返回空内容');

  const parsed = parseJsonFromLlm(contentText);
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
