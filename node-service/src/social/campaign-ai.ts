/**
 * 营销活动字段 LLM 生成（名称 / 主题 / 受众）。
 * 对齐前端 CampaignAiGenerateInput 与原 Python 行为。
 */
import { chatJsonSchema } from '../agent/llm.js';
import { getBrandProfile } from './prompt-gen.js';

export type CampaignAiStrategyInput = {
  name?: string;
  description?: string;
  contentDirection?: string;
  targetAudience?: string;
};

export type CampaignAiGenerateInput = {
  strategy?: CampaignAiStrategyInput | null;
  description?: string | null;
  platforms?: string[] | null;
};

function normalizeInput(body: Record<string, unknown>): CampaignAiGenerateInput {
  const rawStrategy = body.strategy;
  let strategy: CampaignAiStrategyInput | undefined;
  if (rawStrategy && typeof rawStrategy === 'object' && !Array.isArray(rawStrategy)) {
    const s = rawStrategy as Record<string, unknown>;
    strategy = {
      name: s.name != null ? String(s.name).trim() : undefined,
      description: s.description != null ? String(s.description).trim() : undefined,
      contentDirection: s.contentDirection != null ? String(s.contentDirection).trim() : undefined,
      targetAudience: s.targetAudience != null ? String(s.targetAudience).trim() : undefined,
    };
  }
  const platforms = Array.isArray(body.platforms)
    ? body.platforms.map((p) => String(p || '').trim()).filter(Boolean)
    : undefined;
  return {
    strategy,
    description: body.description != null ? String(body.description).trim() : undefined,
    platforms,
  };
}

function buildContextBlock(input: CampaignAiGenerateInput): string {
  const brand = getBrandProfile();
  const lines: string[] = [];
  if (brand?.companyName) lines.push(`公司名称：${brand.companyName}`);
  if (brand?.companyIntro) lines.push(`公司简介：${String(brand.companyIntro).slice(0, 400)}`);
  if (brand?.targetIndustries?.length) {
    lines.push(`目标行业：${brand.targetIndustries.slice(0, 8).join('、')}`);
  }
  if (input.strategy?.name) lines.push(`内容策略：${input.strategy.name}`);
  if (input.strategy?.description) lines.push(`策略说明：${input.strategy.description}`);
  if (input.strategy?.contentDirection) lines.push(`内容方向：${input.strategy.contentDirection}`);
  if (input.strategy?.targetAudience) lines.push(`策略受众：${input.strategy.targetAudience}`);
  if (input.description) lines.push(`活动描述：${input.description}`);
  if (input.platforms?.length) lines.push(`发布平台：${input.platforms.join('、')}`);
  return lines.length ? lines.join('\n') : '（未提供额外上下文，请按通用 B2B 品牌增长场景生成）';
}

export async function generateCampaignName(body: Record<string, unknown>): Promise<{
  name: string;
  alternatives: string[];
}> {
  const input = normalizeInput(body);
  const ctx = buildContextBlock(input);
  const result = await chatJsonSchema<{ name: string; alternatives: string[] }>({
    system:
      '你是 B2B 社媒营销文案助手。根据给定上下文生成中文营销活动名称。' +
      '名称要简短有辨识度（一般 8～20 字），避免空泛套话。只输出 JSON。',
    user:
      `${ctx}\n\n` +
      '请生成 1 个主推活动名称 name，以及 3 个备选 alternatives（不要与 name 重复）。',
    schema: {
      name: 'campaign_name',
      description: '营销活动名称与备选',
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          alternatives: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['name', 'alternatives'],
      },
    },
    temperature: 0.6,
    timeout: 60_000,
    maxTokens: 1024,
  });
  const name = String(result.name || '').trim() || '新活动';
  const alternatives = (Array.isArray(result.alternatives) ? result.alternatives : [])
    .map((a) => String(a || '').trim())
    .filter((a) => a && a !== name)
    .slice(0, 5);
  return { name, alternatives };
}

export async function generateCampaignTheme(body: Record<string, unknown>): Promise<{ theme: string }> {
  const input = normalizeInput(body);
  const ctx = buildContextBlock(input);
  const result = await chatJsonSchema<{ theme: string }>({
    system:
      '你是 B2B 社媒营销策划助手。根据上下文生成「活动主题」：' +
      '用 1～2 句中文概括本次活动要传达的核心主题与内容主线，具体可执行，避免空泛口号。只输出 JSON。',
    user: `${ctx}\n\n请生成活动主题 theme。`,
    schema: {
      name: 'campaign_theme',
      description: '营销活动主题',
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          theme: { type: 'string' },
        },
        required: ['theme'],
      },
    },
    temperature: 0.5,
    timeout: 60_000,
    maxTokens: 1024,
  });
  const theme = String(result.theme || '').trim() || '品牌增长主题';
  return { theme };
}

export async function generateCampaignAudience(body: Record<string, unknown>): Promise<{ audience: string }> {
  const input = normalizeInput(body);
  const ctx = buildContextBlock(input);
  const result = await chatJsonSchema<{ audience: string }>({
    system:
      '你是 B2B 获客画像助手。根据上下文生成「目标受众」描述：' +
      '用简洁中文说明行业/职位/公司阶段/痛点或决策角色，便于后续内容定向。只输出 JSON。',
    user: `${ctx}\n\n请生成目标受众 audience。`,
    schema: {
      name: 'campaign_audience',
      description: '营销活动目标受众',
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          audience: { type: 'string' },
        },
        required: ['audience'],
      },
    },
    temperature: 0.5,
    timeout: 60_000,
    maxTokens: 1024,
  });
  const audience = String(result.audience || '').trim() || 'B2B 决策者';
  return { audience };
}
