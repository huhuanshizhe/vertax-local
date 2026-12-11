import { describe, expect, it } from 'vitest';
import { chatText, embedTexts } from '../llm.js';

/**
 * 最小 LLM 真跑冒烟（用户已授权花少量 token）。
 * env 由 vitest 全局 setupFiles（src/common/testing/setup-env.ts）加载，
 * 无 OPENAI_API_KEY / LLM_API_KEY 时自动 skip，不发请求、不阻塞本地测试。
 * 外网 API（Exa/Tavily/parser/社媒发布）不在此测。
 */
const hasKey = Boolean(process.env.OPENAI_API_KEY || process.env.LLM_API_KEY);

describe('LLM live 冒烟（守门：无 key 自动跳过）', () => {
  it.skipIf(!hasKey)('chatText 可返回非空文本', async () => {
    const out = await chatText({
      system: '你是一个极简计算器，只输出阿拉伯数字。',
      user: '1+1 等于几？只回答数字。',
      maxTokens: 16,
      temperature: 0,
    });
    expect(typeof out).toBe('string');
    expect(out.length).toBeGreaterThan(0);
    expect(out).toContain('2');
  });

  it.skipIf(!hasKey)('embedTexts 返回等长非零向量', async () => {
    const vecs = await embedTexts(['工业焊接机器人选型']);
    expect(vecs.length).toBe(1);
    expect(vecs[0]!.length).toBeGreaterThan(0);
    const norm = Math.sqrt(vecs[0]!.reduce((sum, v) => sum + v * v, 0));
    expect(norm).toBeGreaterThan(0);
  });
});
