import { describe, expect, it } from 'vitest';
import { chatJsonSchema } from '../src/agent/llm.js';
import { hasLlmApiKey, loadRepoEnvLocal } from './helpers/temp-db.js';

/** Model known to support DashScope json_schema structured output. */
const JSON_SCHEMA_MODEL = 'qwen3.8-flash';

function skipIfNoKey(): boolean {
  loadRepoEnvLocal();
  if (hasLlmApiKey()) return false;
  console.warn('[skip] chatJsonSchema: no OPENAI_API_KEY / LLM_API_KEY');
  return true;
}

describe('chatJsonSchema (real LLM / json_schema)', () => {
  it('extracts a flat object (name + age)', async () => {
    if (skipIfNoKey()) return;

    const result = await chatJsonSchema<{ name: string; age: number }>({
      model: JSON_SCHEMA_MODEL,
      system: '从用户文本提取姓名与年龄，严格按 schema 输出 JSON。',
      user: '大家好，我叫张三，今年 28 岁，住在上海。',
      schema: {
        name: 'user_info',
        strict: true,
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'age'],
          properties: {
            name: { type: 'string' },
            age: { type: 'integer' },
          },
        },
      },
      timeout: 90_000,
    });

    expect(typeof result.name).toBe('string');
    expect(result.name.length).toBeGreaterThan(0);
    expect(Number.isInteger(result.age)).toBe(true);
    expect(result.age).toBeGreaterThanOrEqual(20);
    expect(result.age).toBeLessThanOrEqual(40);
    expect(Object.keys(result).sort()).toEqual(['age', 'name']);
  }, 120_000);

  it('extracts nested object with string array', async () => {
    if (skipIfNoKey()) return;

    const result = await chatJsonSchema<{
      company: string;
      contacts: Array<{ role: string; email: string }>;
      tags: string[];
    }>({
      model: JSON_SCHEMA_MODEL,
      system: '从文本提取公司、联系人与标签，严格按 schema 输出 JSON。',
      user:
        'Acme Robotics 的采购经理 Li Wei 邮箱是 li.wei@acme-robotics.example，另有销售 Alice（alice@acme-robotics.example）。标签：B2B、automation。',
      schema: {
        name: 'company_contacts',
        strict: true,
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['company', 'contacts', 'tags'],
          properties: {
            company: { type: 'string' },
            contacts: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['role', 'email'],
                properties: {
                  role: { type: 'string' },
                  email: { type: 'string' },
                },
              },
            },
            tags: {
              type: 'array',
              items: { type: 'string' },
            },
          },
        },
      },
      timeout: 90_000,
    });

    expect(result.company.toLowerCase()).toContain('acme');
    expect(Array.isArray(result.contacts)).toBe(true);
    expect(result.contacts.length).toBeGreaterThanOrEqual(1);
    for (const c of result.contacts) {
      expect(typeof c.role).toBe('string');
      expect(typeof c.email).toBe('string');
      expect(c.email).toContain('@');
    }
    expect(Array.isArray(result.tags)).toBe(true);
    expect(result.tags.length).toBeGreaterThanOrEqual(1);
  }, 120_000);

  it('respects enum field (tier A|B|C)', async () => {
    if (skipIfNoKey()) return;

    const result = await chatJsonSchema<{
      name: string;
      tier: 'A' | 'B' | 'C';
      reason: string;
    }>({
      model: JSON_SCHEMA_MODEL,
      system:
        '评估线索优先级：A=高优，B=潜力，C=一般。只输出 schema 规定字段。',
      user: '目标客户是大型汽车 Tier1 供应商，官网明确写在找自动化焊接机器人供应商，预算充足。',
      schema: {
        name: 'lead_tier',
        strict: true,
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'tier', 'reason'],
          properties: {
            name: { type: 'string' },
            tier: { type: 'string', enum: ['A', 'B', 'C'] },
            reason: { type: 'string' },
          },
        },
      },
      timeout: 90_000,
    });

    expect(typeof result.name).toBe('string');
    expect(['A', 'B', 'C']).toContain(result.tier);
    expect(typeof result.reason).toBe('string');
    expect(result.reason.length).toBeGreaterThan(0);
  }, 120_000);

  it('wraps list results under an object root (candidates array)', async () => {
    if (skipIfNoKey()) return;

    const result = await chatJsonSchema<{
      candidates: Array<{
        name: string;
        website: string;
        tier: 'A' | 'B' | 'C';
      }>;
    }>({
      model: JSON_SCHEMA_MODEL,
      system:
        '从搜索摘要提取可能客户公司列表，输出 { candidates: [...] }，不要输出其它字段。',
      user: JSON.stringify([
        {
          title: 'Nordic Weld AB — industrial welding robots',
          url: 'https://nordic-weld.example',
          snippet: 'Swedish factory buying welding automation.',
        },
        {
          title: 'Job board: welding engineer roles',
          url: 'https://jobs.example/welding',
          snippet: 'Recruitment listing, not a buyer.',
        },
      ]),
      schema: {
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
                required: ['name', 'website', 'tier'],
                properties: {
                  name: { type: 'string' },
                  website: { type: 'string' },
                  tier: { type: 'string', enum: ['A', 'B', 'C'] },
                },
              },
            },
          },
        },
      },
      timeout: 90_000,
    });

    expect(Array.isArray(result.candidates)).toBe(true);
    expect(result.candidates.length).toBeGreaterThanOrEqual(1);
    const names = result.candidates.map((c) => c.name.toLowerCase()).join(' ');
    expect(names).toMatch(/nordic|weld/);
    for (const c of result.candidates) {
      expect(typeof c.name).toBe('string');
      expect(typeof c.website).toBe('string');
      expect(['A', 'B', 'C']).toContain(c.tier);
    }
  }, 120_000);
});
