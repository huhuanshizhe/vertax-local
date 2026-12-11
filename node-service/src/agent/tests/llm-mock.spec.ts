import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  chatJsonSchema,
  chatText,
  chatWithVision,
  embedQuery,
  embedTexts,
  isLlmMockMode,
  setLlmMockMode,
  type JsonSchemaSpec,
} from '../llm.js';

/**
 * LLM 末端请求全局真跑/mock 开关单元测试。
 * mock 模式不发 HTTP、不读 key，无 key 环境也能跑通；
 * 关闭（默认）时走真路，无 key 会在 readLlmEnv 处抛错。
 */
const savedKey = process.env.OPENAI_API_KEY;
const savedLlmKey = process.env.LLM_API_KEY;
const savedMock = process.env.LLM_MOCK;

beforeEach(() => {
  setLlmMockMode(false);
  delete process.env.LLM_MOCK;
});

afterEach(() => {
  setLlmMockMode(false);
  if (savedKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = savedKey;
  if (savedLlmKey === undefined) delete process.env.LLM_API_KEY;
  else process.env.LLM_API_KEY = savedLlmKey;
  if (savedMock === undefined) delete process.env.LLM_MOCK;
  else process.env.LLM_MOCK = savedMock;
});

describe('LLM mock 开关状态', () => {
  it('默认关闭，isLlmMockMode 为 false', () => {
    expect(isLlmMockMode()).toBe(false);
  });

  it('setLlmMockMode(true) 开启，setLlmMockMode(false) 关闭', () => {
    setLlmMockMode(true);
    expect(isLlmMockMode()).toBe(true);
    setLlmMockMode(false);
    expect(isLlmMockMode()).toBe(false);
  });

  it('env LLM_MOCK=1 也判定为 mock', () => {
    process.env.LLM_MOCK = '1';
    expect(isLlmMockMode()).toBe(true);
  });
});

describe('mock 模式短路末端请求（无 key 也可跑）', () => {
  beforeEach(() => {
    delete process.env.OPENAI_API_KEY;
    delete process.env.LLM_API_KEY;
    setLlmMockMode(true);
  });

  it('chatText 返回占位文本，不读 key、不抛错', async () => {
    const out = await chatText({ system: 's', user: 'hello world' });
    expect(out).toContain('[MOCK_LLM]');
    expect(out).toContain('hello world');
  });

  it('chatJsonSchema 按 schema 生成最小合法对象', async () => {
    const schema: JsonSchemaSpec = {
      name: 'demo',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          score: { type: 'number' },
          count: { type: 'integer' },
          ok: { type: 'boolean' },
          tags: { type: 'array' },
          nested: { type: 'object', properties: { a: { type: 'string' } } },
        },
      },
    };
    const out = await chatJsonSchema<{
      title: string;
      score: number;
      count: number;
      ok: boolean;
      tags: unknown[];
      nested: { a: string };
    }>({ user: 'u', schema });
    expect(out.title).toBe('');
    expect(out.score).toBe(0);
    expect(out.count).toBe(0);
    expect(out.ok).toBe(false);
    expect(out.tags).toEqual([]);
    expect(out.nested).toEqual({ a: '' });
  });

  it('chatWithVision 返回占位文本', async () => {
    const out = await chatWithVision({ question: 'describe', imagePaths: [] });
    expect(out).toBe('[MOCK_VISION]');
  });

  it('embedTexts 返回与输入等长的零向量，embedQuery 为零向量', async () => {
    const rows = await embedTexts(['a', 'b', 'c']);
    expect(rows).toHaveLength(3);
    for (const v of rows) expect(v.every((n) => n === 0)).toBe(true);

    const q = await embedQuery('hello');
    expect(q.length).toBeGreaterThan(0);
    expect(q.every((n) => n === 0)).toBe(true);
  });

  it('embedTexts 空数组在 mock 下返回 []', async () => {
    expect(await embedTexts([])).toEqual([]);
  });
});

describe('关闭 mock（真跑路）无 key 时在 readLlmEnv 抛错', () => {
  it('chatText 无 key 抛未配置错误，证明走真路而非 mock', async () => {
    delete process.env.OPENAI_API_KEY;
    delete process.env.LLM_API_KEY;
    setLlmMockMode(false);
    await expect(chatText({ user: 'x' })).rejects.toThrow(/未配置 OPENAI_API_KEY/);
  });
});
