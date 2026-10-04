import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { Logger } from '@nestjs/common';
import { createChatModel } from '../agent/llm.js';
import type { DiscoveryProfile } from './discovery-keywords.js';

const logger = new Logger('RadarDiscoveryExtract');
export const DISCOVERY_LLM_TIMEOUT = 600_000;

export const DISCOVERY_EXTRACT_PROMPT = `你是 B2B 出海获客研究员。请基于企业档案和搜索结果，只提取真正可能成为目标客户的公司列表。

输出要求：
1. 只输出 JSON 数组，不要输出其他文字。
2. 每个对象格式：
{
  "name": "公司名",
  "website": "官网，可为空字符串",
  "country": "国家，可为空字符串",
  "city": "城市，可为空字符串",
  "industry": "行业，可为空字符串",
  "description": "一句话描述",
    "tier": "A|B|C",
  "matchReasons": ["原因1", "原因2"],
  "approachAngle": "建议切入角度",
  "dataGaps": ["待确认信息"],
        "source": "exa|tavily",
  "sourceUrl": "对应结果链接"
}
3. 只保留“企业/工厂/品牌方/潜在采购方”，不要保留新闻站、目录站、顾问公司、招聘站、结果聚合页。
4. tier 只能是 A、B、C：A 为高优先级，B 为潜力客户，C 为一般客户。
`;

export function buildProfileSummary(profile: DiscoveryProfile): string {
  const summary = {
    companyName: profile.companyName,
    companyIntro: profile.companyIntro,
    coreProducts: profile.coreProducts || [],
    targetIndustries: profile.targetIndustries || [],
    targetRegions: profile.targetRegions || [],
    buyerPersonas: profile.buyerPersonas || [],
    painPoints: profile.painPoints || [],
    buyingTriggers: profile.buyingTriggers || [],
  };
  return JSON.stringify(summary);
}

export function safeJsonArray(text: string): Array<Record<string, unknown>> {
  let raw = text.trim();
  if (raw.startsWith('```')) {
    raw = raw.replace('```json', '').replace(/```/g, '').trim();
  }
  const match = /\[[\s\S]*\]/.exec(raw);
  if (match) raw = match[0];
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) throw new Error('LLM output is not an array');
  return parsed.filter((item): item is Record<string, unknown> => item != null && typeof item === 'object');
}

export class RadarServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RadarServiceError';
  }
}

export async function extractCandidatesWithLlm(
  profile: DiscoveryProfile,
  searchResults: Array<Record<string, unknown>>,
): Promise<Array<Record<string, unknown>>> {
  if (!searchResults.length) return [];
  const userPrompt =
    '=== 企业档案 ===\n' +
    buildProfileSummary(profile) +
    '\n\n=== 搜索结果 ===\n' +
    JSON.stringify(searchResults);

  const model = createChatModel({
    thinking: false,
    temperature: 0.1,
    timeout: DISCOVERY_LLM_TIMEOUT,
    maxTokens: 4000,
  });
  const res = await model.invoke([
    new SystemMessage(DISCOVERY_EXTRACT_PROMPT),
    new HumanMessage(userPrompt),
  ]);
  const content = typeof res.content === 'string' ? res.content : String(res.content ?? '');
  try {
    return safeJsonArray(content);
  } catch (exc) {
    logger.error(`radar discovery llm parse failed: ${exc instanceof Error ? exc.message : String(exc)}`);
    throw new RadarServiceError(
      `Failed to parse discovery result: ${exc instanceof Error ? exc.message : String(exc)}`,
    );
  }
}
