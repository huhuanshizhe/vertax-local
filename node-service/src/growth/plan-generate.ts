/**
 * 内容规划同步生成（对齐 Python growth/service.py generate_plan_from_*）。
 * 请求内调 LLM，无队列。规划层产出简体中文；正文成稿（内容库）再出英文。
 */
import { eq } from 'drizzle-orm';
import { chatJsonSchema, readLlmEnv, type JsonSchemaSpec } from '../agent/llm.js';
import { parseJson } from '../common/json.js';
import { getDb, schema } from '../db/index.js';
import {
  bindTopicClusterBuyerRoles,
  findPersonaByRef,
  listBuyerPersonas,
  personaCanonicalRole,
  personaDisplayTitle,
} from './buyer-personas.js';
import { findContentMapItem } from './topic-cluster.js';

const PLAN_JSON_SCHEMA: JsonSchemaSpec = {
  name: 'content_plan',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['title', 'targetKeywords', 'intent', 'cta', 'notes'],
    properties: {
      title: { type: 'string' },
      targetKeywords: { type: 'array', items: { type: 'string' } },
      intent: {
        type: 'string',
        enum: ['informational', 'commercial', 'transactional', 'navigational'],
      },
      cta: { type: 'string' },
      notes: { type: 'string' },
    },
  },
};

const TEMP_KEYWORDS_SCHEMA: JsonSchemaSpec = {
  name: 'temp_plan_keywords',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['keywords'],
    properties: {
      keywords: {
        type: 'array',
        items: { type: 'string' },
      },
    },
  },
};

/** 临时词 LLM 失败时的本地兜底（仅简体中文）。 */
const FALLBACK_TEMP_KEYWORDS = [
  '预算拆解',
  '隐性成本',
  '评分表',
  '决策清单',
  '实施路径',
  '里程碑',
  '合规避坑',
  '替代方案',
  '外包边界',
  '投资回报',
  '回本周期',
  '试点落地',
  '验收标准',
  '团队能力',
  '采购节奏',
  '选型对比',
  '培训成本',
  '运维负担',
  '临床场景',
  '落地节奏',
];

const BRIEF_FROM_PERSONA_PROMPT = `基于下列买家画像，生成 1 条可执行的出海 B2B 内容规划（规划层，简体中文）。

画像角色：{persona_name}
职务：{persona_title}
关注点：{concerns}

本次随机切入词：{spice_word}
（来自内部临时关键词池的随机抽取，用完即丢；与画像相关，请自然融入 title / keywords / notes）

规则：
- title / targetKeywords / cta / notes 全部使用简体中文，禁止出现任何英文单词、拉丁字母、品牌英文名或类型代号（如 BuyingGuide、MOFU、ROI）
- title 不超过 40 字，围绕画像关注点，并体现「{spice_word}」
- targetKeywords 3～5 个中文关键词短语
- notes 执行备注，不超过 80 字
- intent 从 informational|commercial|transactional|navigational 中选（仅此字段可用英文枚举值）`;

const PLAN_FROM_SELECTION_PROMPT = `基于买家画像与主题集群中的内容方向，生成 1 条可执行的内容规划（规划层，简体中文）。
注意：本步只出规划字段；最终成稿英文正文会在「内容库」另一步生成。

=== 买家画像（ICP）===
角色：{persona_name}
职务：{persona_title}
关注点：{concerns}

=== 内容方向（来自主题集群）===
支柱：{pillar}
方向标题：{direction_title}
简要目标：{brief_goal}
漏斗阶段：{funnel}
搜索意图（优先沿用）：{direction_intent}
内容类型：{content_type}
优先问题：{target_question}

=== 随机切入词 ===
{spice_word}
说明：该词来自内部临时关键词池的随机抽取（用完即丢），与上述画像+内容方向相关；请自然写进 title，并可体现在 keywords / notes 中。

规则：
1. title / targetKeywords / cta / notes 必须全部简体中文；禁止出现任何英文单词、拉丁字母、品牌英文名或类型代号
2. title：不超过 40 字，覆盖内容方向要点，并体现「{spice_word}」；不要只是把方向标题换几个字
3. intent：优先与方向搜索意图一致；若为空，则 认知阶段→informational，考虑阶段→commercial，决策阶段→transactional（intent 字段本身可用英文枚举）
4. targetKeywords：3～5 个中文关键词，紧扣本方向与切入词
5. notes：中文执行备注，不超过 80 字，只写本篇写法要点
6. cta：中文行动号召，不超过 20 字`;

export type GeneratedPlanFields = {
  title: string;
  target_keywords: string[];
  intent: string;
  cta: string | null;
  notes: string | null;
  target_persona_ref: string;
  evidence_ids: string[];
  source_topic_item_id: string | null;
  status: string;
};

function mapIntent(intent: string, fallback = 'informational'): string {
  const normalized = (intent || '').toLowerCase();
  if (normalized.includes('commercial') || normalized.includes('商业')) return 'commercial';
  if (normalized.includes('transactional') || normalized.includes('交易')) return 'transactional';
  if (normalized.includes('navigational') || normalized.includes('导航')) return 'navigational';
  if (normalized.includes('informational') || normalized.includes('信息')) return 'informational';
  return fallback;
}

function intentFromFunnel(funnel: string): string | null {
  const f = String(funnel || '')
    .trim()
    .toUpperCase();
  if (f === 'TOFU') return 'informational';
  if (f === 'MOFU') return 'commercial';
  if (f === 'BOFU') return 'transactional';
  return null;
}

function resolvePlanIntent(directionIntent: unknown, funnel: unknown, llmIntent: unknown): string {
  const fromDirection = mapIntent(String(directionIntent || ''), '');
  if (fromDirection && String(directionIntent || '').trim()) return fromDirection;
  const fromFunnel = intentFromFunnel(String(funnel || ''));
  if (fromFunnel) return fromFunnel;
  return mapIntent(String(llmIntent || 'informational'));
}

function concernsText(persona: Record<string, unknown>): string {
  const concerns = persona.concerns;
  if (Array.isArray(concerns)) {
    return concerns.map((c) => String(c)).filter(Boolean).join('、') || '暂无';
  }
  return concerns != null ? String(concerns) : '暂无';
}

function loadCompanyProfile() {
  const profile = getDb()
    .select()
    .from(schema.companyProfile)
    .where(eq(schema.companyProfile.profileKey, 'default'))
    .get();
  if (!profile) throw new Error('请先完善企业档案');
  return profile;
}

function loadTopicContent(personas: ReturnType<typeof listBuyerPersonas>): Record<string, unknown> {
  const row = getDb().select().from(schema.growthTopicClusters).limit(1).get();
  const raw = row ? parseJson<Record<string, unknown>>(row.content, {}) : {};
  return bindTopicClusterBuyerRoles(raw, personas);
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((k) => String(k).trim()).filter(Boolean);
}

function shortenNotes(raw: string, maxChars = 80): string {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

function hasLatinLetters(text: string): boolean {
  return /[A-Za-z]/.test(text);
}

/** 规划展示字段去英文：去掉拉丁字母片段，清理多余分隔符。 */
function stripLatinForPlanText(raw: string): string {
  let text = String(raw || '');
  text = text.replace(/[A-Za-z][A-Za-z0-9+._-]*/g, '');
  text = text.replace(/[·•|/\\]+/g, '·');
  text = text.replace(/\s{2,}/g, ' ');
  text = text.replace(/([：:]){2,}/g, '：');
  text = text.replace(/^[·\s：:，,]+|[·\s：:，,]+$/g, '');
  return text.trim();
}

const FUNNEL_ZH: Record<string, string> = {
  TOFU: '认知阶段',
  MOFU: '考虑阶段',
  BOFU: '决策阶段',
};

const CONTENT_TYPE_ZH: Record<string, string> = {
  BuyingGuide: '采购指南',
  Whitepaper: '白皮书',
  FAQ: '常见问答',
  Comparison: '对比评测',
  CaseStudy: '案例研究',
  TechnicalDoc: '技术文档',
};

function funnelLabelZh(funnel: unknown): string {
  const key = String(funnel || '').trim();
  return FUNNEL_ZH[key.toUpperCase()] || (hasLatinLetters(key) ? '未标注阶段' : key || '未标注阶段');
}

function contentTypeLabelZh(type: unknown): string {
  const key = String(type || '').trim();
  return CONTENT_TYPE_ZH[key] || (hasLatinLetters(key) ? '内容稿件' : key || '内容稿件');
}

function intentLabelZh(intent: unknown): string {
  const mapped = mapIntent(String(intent || ''), '');
  if (mapped === 'commercial') return '商业调研';
  if (mapped === 'transactional') return '交易决策';
  if (mapped === 'navigational') return '导航查找';
  if (mapped === 'informational') return '信息了解';
  const raw = String(intent || '').trim();
  return hasLatinLetters(raw) ? '信息了解' : raw || '信息了解';
}

function normalizePhrase(text: string): string {
  return text.replace(/[\s：:·\-—_，,。.!！？?（）()【】\[\]/\\]/g, '').toLowerCase();
}

function charBigrams(text: string): Set<string> {
  const s = normalizePhrase(text);
  const out = new Set<string>();
  for (let i = 0; i < s.length - 1; i += 1) out.add(s.slice(i, i + 2));
  return out;
}

function bigramJaccard(a: string, b: string): number {
  const A = charBigrams(a);
  const B = charBigrams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter += 1;
  return inter / (A.size + B.size - inter);
}

function phrasesTooSimilar(a: string, b: string): boolean {
  const na = normalizePhrase(a);
  const nb = normalizePhrase(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.includes(nb) || nb.includes(na)) return true;
  let shared = 0;
  const len = Math.min(na.length, nb.length);
  while (shared < len && na[shared] === nb[shared]) shared += 1;
  if (shared >= 4) return true;
  return bigramJaccard(na, nb) >= 0.45;
}

function pickRandomItem<T>(items: T[]): T | undefined {
  if (!items.length) return undefined;
  return items[Math.floor(Math.random() * items.length)];
}

function dedupeDistinctKeywords(candidates: string[], limit = 10): string[] {
  const picked: string[] = [];
  for (const raw of candidates) {
    const kw = stripLatinForPlanText(String(raw || '')).slice(0, 16);
    if (kw.length < 2) continue;
    if (picked.some((p) => phrasesTooSimilar(p, kw))) continue;
    picked.push(kw);
    if (picked.length >= limit) break;
  }
  return picked;
}

/**
 * 内部临时关键词：与画像（及可选内容方向）相关，彼此语义拉开；
 * 只用于本次随机抽取一个喂给规划 LLM，不落库。
 */
async function generateTempKeywords(context: {
  personaName: string;
  personaTitle: string;
  concerns: string;
  directionTitle?: string;
  briefGoal?: string;
  targetQuestion?: string;
  pillar?: string;
  funnelZh?: string;
  contentTypeZh?: string;
}): Promise<string[]> {
  const directionBlock = context.directionTitle
    ? `内容方向标题：${context.directionTitle}
简要目标：${context.briefGoal || '暂无'}
优先问题：${context.targetQuestion || '暂无'}
支柱：${context.pillar || '未分类'}
漏斗阶段：${context.funnelZh || '未标注'}
内容类型：${context.contentTypeZh || '内容稿件'}`
    : '（未选择具体内容方向，仅围绕买家画像发散）';

  const user = `请基于下列前提，生成恰好 10 个简体中文临时关键词（短语，每个 2～12 字）。

买家角色：${context.personaName}
职务：${context.personaTitle}
关注点：${context.concerns}

${directionBlock}

硬性要求：
1. 10 个词彼此意思必须明显不同，也不能是近义词 / 同义改写
2. 每个词都必须与上述买家画像${context.directionTitle ? '和内容方向' : ''}相关，禁止无关泛词
3. 不要复述方向标题整句；不要英文或拉丁字母
4. 只输出 schema 中的 keywords 数组，不要解释`;

  try {
    const parsed = await chatJsonSchema<{ keywords?: unknown }>({
      system:
        '你是 B2B 内容策略助手。只输出 10 个彼此语义拉开、且紧扣给定画像与内容方向的简体中文临时关键词；禁止英文。',
      user,
      schema: TEMP_KEYWORDS_SCHEMA,
      temperature: 0.95,
      timeout: 90_000,
      maxTokens: 512,
    });
    const cleaned = dedupeDistinctKeywords(asStringList(parsed.keywords), 10);
    if (cleaned.length >= 6) return cleaned.slice(0, 10);
  } catch {
    // fall through to local pool
  }

  // 本地兜底：打乱后取 10 个互不近似的词
  const shuffled = [...FALLBACK_TEMP_KEYWORDS].sort(() => Math.random() - 0.5);
  return dedupeDistinctKeywords(shuffled, 10);
}

async function pickTempSpiceWord(context: Parameters<typeof generateTempKeywords>[0]): Promise<string> {
  const batch = await generateTempKeywords(context);
  return pickRandomItem(batch) || pickRandomItem(FALLBACK_TEMP_KEYWORDS) || '落地要点';
}

async function callPlanLlm(userPrompt: string): Promise<Record<string, unknown>> {
  readLlmEnv();
  return chatJsonSchema<Record<string, unknown>>({
    system:
      '你是出海 B2B 内容策略顾问。只输出符合 schema 的字段；规划层的 title/targetKeywords/cta/notes 必须纯简体中文，禁止任何拉丁字母或英文词；请把随机切入词自然融入标题与关键词，避免只复述内容方向原文。',
    user: userPrompt,
    schema: PLAN_JSON_SCHEMA,
    temperature: 0.85,
    timeout: 180_000,
    maxTokens: 1024,
  });
}

function finalizePlanTextFields(parsed: Record<string, unknown>, fallbackTitle: string): {
  title: string;
  target_keywords: string[];
  cta: string | null;
  notes: string | null;
} {
  const title =
    stripLatinForPlanText(String(parsed.title || '')).slice(0, 40) ||
    stripLatinForPlanText(fallbackTitle).slice(0, 40) ||
    '内容规划';
  const keywords = asStringList(parsed.targetKeywords)
    .map((k) => stripLatinForPlanText(k))
    .filter(Boolean)
    .slice(0, 5);
  const ctaRaw = parsed.cta != null ? stripLatinForPlanText(String(parsed.cta)).slice(0, 30) : '';
  const notes = shortenNotes(stripLatinForPlanText(String(parsed.notes || '')));
  return {
    title,
    target_keywords: keywords,
    cta: ctaRaw || null,
    notes: notes || null,
  };
}

export async function generatePlanFromSelection(input: {
  persona_ref: string;
  topic_item_id: string;
}): Promise<GeneratedPlanFields> {
  const personaRef = String(input.persona_ref || '').trim();
  const topicItemId = String(input.topic_item_id || '').trim();
  if (!personaRef) throw new Error('persona_ref is required');
  if (!topicItemId) throw new Error('topic_item_id is required');

  readLlmEnv();

  const profile = loadCompanyProfile();
  const personas = listBuyerPersonas(parseJson(profile.buyerPersonas, []));
  const persona = findPersonaByRef(personas, personaRef);
  const personaRole = personaCanonicalRole(persona) || personaRef;
  const personaTitle = personaDisplayTitle(persona);
  const concerns = concernsText(persona);

  const topicContent = loadTopicContent(personas);
  const direction = findContentMapItem(topicContent, topicItemId);
  if (!direction) throw new Error('content direction not found in topic cluster');

  const directionRole = String(direction.targetRole || '').trim();
  if (directionRole !== personaRole) {
    throw new Error('content direction does not match selected buyer persona');
  }

  const spiceWord = await pickTempSpiceWord({
    personaName: personaRole,
    personaTitle,
    concerns,
    directionTitle: String(direction.title || ''),
    briefGoal: String(direction.briefGoal || ''),
    targetQuestion: String(direction.targetQuestion || ''),
    pillar: String(direction.pillar || ''),
    funnelZh: funnelLabelZh(direction.funnel),
    contentTypeZh: contentTypeLabelZh(direction.type),
  });

  const prompt = PLAN_FROM_SELECTION_PROMPT.replace('{persona_name}', personaRole)
    .replace('{persona_title}', personaTitle)
    .replace('{concerns}', concerns)
    .replace('{pillar}', String(direction.pillar || '未分类'))
    .replace('{direction_title}', String(direction.title || ''))
    .replace('{brief_goal}', String(direction.briefGoal || ''))
    .replace('{funnel}', funnelLabelZh(direction.funnel))
    .replace('{direction_intent}', intentLabelZh(direction.intent))
    .replace('{content_type}', contentTypeLabelZh(direction.type))
    .replace('{target_question}', String(direction.targetQuestion || '暂无'))
    .replaceAll('{spice_word}', spiceWord);

  const parsed = await callPlanLlm(prompt);
  const fields = finalizePlanTextFields(
    parsed,
    `${stripLatinForPlanText(String(direction.title || '内容规划')).slice(0, 16)}：${spiceWord}`,
  );

  return {
    ...fields,
    intent: resolvePlanIntent(direction.intent, direction.funnel, parsed.intent),
    target_persona_ref: personaRole,
    evidence_ids: asStringList(direction.mustUseEvidenceIds),
    source_topic_item_id: topicItemId,
    status: 'in_progress',
  };
}

export async function generatePlanFromPersona(personaRefRaw: string): Promise<GeneratedPlanFields> {
  const personaRef = String(personaRefRaw || '').trim();
  if (!personaRef) throw new Error('persona_ref is required');

  readLlmEnv();

  const profile = loadCompanyProfile();
  const personas = listBuyerPersonas(parseJson(profile.buyerPersonas, []));
  const persona = findPersonaByRef(personas, personaRef);
  const personaRole = personaCanonicalRole(persona) || personaRef;
  const personaTitle = personaDisplayTitle(persona);
  const concerns = concernsText(persona);

  const spiceWord = await pickTempSpiceWord({
    personaName: personaRole,
    personaTitle,
    concerns,
  });

  const prompt = BRIEF_FROM_PERSONA_PROMPT.replace('{persona_name}', personaRole)
    .replace('{persona_title}', personaTitle)
    .replace('{concerns}', concerns)
    .replaceAll('{spice_word}', spiceWord);

  const parsed = await callPlanLlm(prompt);
  const fields = finalizePlanTextFields(
    parsed,
    `${stripLatinForPlanText(personaTitle || personaRole)}：${spiceWord}`,
  );

  return {
    ...fields,
    intent: mapIntent(String(parsed.intent || 'informational')),
    target_persona_ref: personaRole,
    evidence_ids: [],
    source_topic_item_id: null,
    status: 'draft',
  };
}
