import { Logger } from '@nestjs/common';
import { chatJsonSchema, type JsonSchemaSpec } from '../agent/llm.js';
import type { DiscoveryProfile } from './discovery-keywords.js';

const logger = new Logger('RadarDiscoveryExtract');
export const DISCOVERY_LLM_TIMEOUT = 600_000;

export const DISCOVERY_EXTRACT_PROMPT = `你是 B2B 出海获客研究员。请基于企业档案和搜索结果，只提取真正可能成为目标客户的公司列表。

输出要求：
1. 只输出符合 schema 的 JSON 对象，根字段为 candidates（数组），不要输出其他文字。
2. candidates 中每个对象字段：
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
5. 若没有可靠候选，返回 { "candidates": [] }。
`;

const DISCOVERY_CANDIDATES_SCHEMA: JsonSchemaSpec = {
  name: 'discovery_candidates',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['candidates'],
    properties: {
      candidates: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'name',
            'website',
            'country',
            'city',
            'industry',
            'description',
            'tier',
            'matchReasons',
            'approachAngle',
            'dataGaps',
            'source',
            'sourceUrl',
          ],
          properties: {
            name: { type: 'string' },
            website: { type: 'string' },
            country: { type: 'string' },
            city: { type: 'string' },
            industry: { type: 'string' },
            description: { type: 'string' },
            tier: { type: 'string', enum: ['A', 'B', 'C'] },
            matchReasons: { type: 'array', items: { type: 'string' } },
            approachAngle: { type: 'string' },
            dataGaps: { type: 'array', items: { type: 'string' } },
            source: { type: 'string', enum: ['exa', 'tavily'] },
            sourceUrl: { type: 'string' },
          },
        },
      },
    },
  },
};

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

  try {
    const parsed = await chatJsonSchema<{ candidates: Array<Record<string, unknown>> }>({
      system: DISCOVERY_EXTRACT_PROMPT,
      user: userPrompt,
      schema: DISCOVERY_CANDIDATES_SCHEMA,
      temperature: 0.1,
      timeout: DISCOVERY_LLM_TIMEOUT,
      maxTokens: 4000,
    });
    return (parsed.candidates || []).filter(
      (item): item is Record<string, unknown> => item != null && typeof item === 'object',
    );
  } catch (exc) {
    logger.error(`radar discovery llm parse failed: ${exc instanceof Error ? exc.message : String(exc)}`);
    throw new RadarServiceError(
      `Failed to parse discovery result: ${exc instanceof Error ? exc.message : String(exc)}`,
    );
  }
}
