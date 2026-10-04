import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { createChatModel, readLlmEnv } from '../agent/llm.js';
import { formatTargetRegionPromptList, normalizeTargetRegions } from './target-regions.js';

export const MAX_DOC_PER_GROUP = 10;
export const MAX_DOC_TEXT_CHARS = 15_000;

const ANALYZE_SYSTEM_PROMPT_TEMPLATE = `你是一个专业的B2B企业分析师，擅长从企业资料中提炼企业能力画像。

你的任务是分析用户提供的企业资料（可能包括公司介绍、产品资料、技术文档等），提炼出结构化的企业能力画像。

请严格按照以下 JSON 格式输出，不要添加任何额外文字：

{
  "companyName": "企业名称",
  "companyIntro": "一段话概括企业定位和核心业务（100-200字）",
  "coreProducts": [
    { "name": "产品/服务名称", "description": "简要描述", "highlights": ["亮点1", "亮点2"] }
  ],
  "techAdvantages": [
    { "title": "技术优势标题", "description": "具体说明" }
  ],
  "scenarios": [
    { "industry": "适用行业", "scenario": "具体应用场景", "value": "为客户带来的价值" }
  ],
  "differentiators": [
    { "point": "差异化要点", "description": "相比竞品的优势说明" }
  ],
  "targetIndustries": ["目标行业1", "目标行业2"],
  "targetRegions": ["US", "southeast_asia"],
  "buyerPersonas": [
    { "role": "决策者角色", "title": "典型职位", "concerns": ["关注点1", "关注点2"] }
  ],
  "painPoints": [
    { "pain": "客户痛点", "howWeHelp": "我们如何解决" }
  ],
  "buyingTriggers": ["购买触发因素1", "购买触发因素2"]
}

注意：
- 如果某个字段从资料中确实无法推断，使用空数组 []；但 \`targetRegions\` 应尽量给出合理推断
- 每个类别尽量提炼 3-5 条核心要点
- 所有内容使用中文（\`targetRegions\` 取值除外，必须用下方英文 code/key）
- \`targetRegions\` 必须从下列取值中选取（可多个）：国家用 ISO 二字码（如 "US"、"TH"），大区用英文 key（如 "southeast_asia"）；只填这些字符串，不要填中文名：
{target_region_options}
- \`targetRegions\` 表示**获客/销售的海外目标市场**，不是公司总部或办学所在地；禁止填中国相关区域（不要用 CN/"中国"/"上海" 等）
- 推断规则（有依据即可填，勿因总部在中国就留空）：
  - 国际学校、外籍/侨民客群、多语种招生、国际课程（IB 等）→ 可填 \`global\`，并据客群补充具体国家/大区（如日籍家庭 → \`JP\` 或 \`east_asia\`）
  - 官网域名、品牌语言、明确写到的生源国/出口国/客户所在国 → 映射到对应 ISO 或大区 key
  - **仅**完全无海外客群/出海/国际受众信号时，才允许 \`targetRegions\` 为 []
- 只输出 JSON，不要有任何其他文字`;

const GROUP_SUMMARY_SYSTEM_PROMPT = `你是企业资料预处理助手。请阅读一组企业资料并输出结构化摘要，给后续总分析使用。

要求：
- 只输出中文摘要，不要输出 JSON
- 按以下小节组织：企业定位、核心产品/服务、技术优势、典型场景、目标客户、差异化、海外客群/目标市场线索
- 「海外客群/目标市场线索」须写明：域名/语言暗示、外籍或国际生源、出口或客户所在国等；总部在中国不等于没有海外目标
- 控制在 1000 字以内，避免冗余
`;

export type ProfileAnalysis = {
  companyName: string | null;
  companyIntro: string | null;
  coreProducts: unknown[];
  techAdvantages: unknown[];
  scenarios: unknown[];
  differentiators: unknown[];
  targetIndustries: unknown[];
  targetRegions: string[];
  buyerPersonas: unknown[];
  painPoints: unknown[];
  buyingTriggers: unknown[];
};

function getList(data: Record<string, unknown>, key: string): unknown[] {
  const value = data[key];
  return Array.isArray(value) ? value : [];
}

export function normalizeAnalysis(data: Record<string, unknown>): ProfileAnalysis {
  let targetRegions = normalizeTargetRegions(data.targetRegions);
  if (!targetRegions.length) targetRegions = ['global'];
  return {
    companyName: typeof data.companyName === 'string' ? data.companyName : null,
    companyIntro: typeof data.companyIntro === 'string' ? data.companyIntro : null,
    coreProducts: getList(data, 'coreProducts'),
    techAdvantages: getList(data, 'techAdvantages'),
    scenarios: getList(data, 'scenarios'),
    differentiators: getList(data, 'differentiators'),
    targetIndustries: getList(data, 'targetIndustries'),
    targetRegions,
    buyerPersonas: getList(data, 'buyerPersonas'),
    painPoints: getList(data, 'painPoints'),
    buyingTriggers: getList(data, 'buyingTriggers'),
  };
}

export function parseJsonText(text: string): Record<string, unknown> {
  let raw = text.trim();
  if (raw.startsWith('```')) {
    raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('企业画像 LLM 返回非 JSON 对象');
  }
  return parsed as Record<string, unknown>;
}

async function chatText(system: string, user: string): Promise<{ content: string; model: string }> {
  const env = readLlmEnv();
  const model = createChatModel({
    thinking: false,
    temperature: 0.2,
    timeout: 180_000,
    maxTokens: 8192,
  });
  const res = await model.invoke([new SystemMessage(system), new HumanMessage(user)]);
  const content = typeof res.content === 'string' ? res.content : String(res.content ?? '');
  if (!content.trim()) throw new Error('企业画像 LLM 返回空内容');
  return { content, model: env.model };
}

export function buildAnalyzeSystemPrompt(): string {
  return ANALYZE_SYSTEM_PROMPT_TEMPLATE.replace(
    '{target_region_options}',
    formatTargetRegionPromptList(),
  );
}

export async function summarizeGroup(materials: string[]): Promise<string> {
  const user = `请先对这组企业资料做预总结，供后续总分析：\n\n${materials.join('\n\n---\n\n')}`;
  const { content } = await chatText(GROUP_SUMMARY_SYSTEM_PROMPT, user);
  return content;
}

export async function analyzeProfile(
  materials: string[],
): Promise<{ analysis: ProfileAnalysis; model: string; rawText: string }> {
  const user = `请分析以下企业资料，提炼企业能力画像：\n\n${materials.join('\n\n---\n\n')}`;
  const { content, model } = await chatText(buildAnalyzeSystemPrompt(), user);
  const parsed = parseJsonText(content);
  return { analysis: normalizeAnalysis(parsed), model, rawText: content };
}

export function batchMaterials<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function hasProfileContent(content: Record<string, unknown> | null | undefined): boolean {
  if (!content) return false;
  return Boolean(
    content.companyName ||
      content.companyIntro ||
      (Array.isArray(content.coreProducts) && content.coreProducts.length) ||
      (Array.isArray(content.techAdvantages) && content.techAdvantages.length) ||
      (Array.isArray(content.scenarios) && content.scenarios.length) ||
      (Array.isArray(content.differentiators) && content.differentiators.length),
  );
}
