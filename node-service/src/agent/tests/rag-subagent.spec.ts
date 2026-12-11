import { describe, expect, vi } from 'vitest';
import { RagSubagentFactory } from '../rag-subagent.js';

// createSpec() 内部会调 createChatModel，无 key 环境会抛；这里只测 retrieveContext 工具逻辑，
// 把 createChatModel 替换为空对象，不发请求。
vi.mock('../llm.js', () => ({
  createChatModel: () => ({}),
}));

describe('RagSubagentFactory.retrieveContext 工具逻辑', () => {
  const makeFactory = (search: ReturnType<typeof vi.fn>) =>
    new RagSubagentFactory({ search } as never);

  it('知识库无命中 → 返回「未找到」提示', async () => {
    const search = vi.fn(async () => []);
    const spec = makeFactory(search).createSpec();
    const tool = spec.tools[0];
    const out = await tool.invoke({ query: '公司成立时间' });
    expect(search).toHaveBeenCalledWith('公司成立时间', 2);
    expect(out).toBe('知识库中未找到相关内容。');
  });

  it('有命中 → 拼接 Source(metadata) 与 Content(text)', async () => {
    const search = vi.fn(async () => [
      { metadata: { source: 'doc-a.pdf' }, text: '正文段落一' },
      { metadata: { source: 'doc-b.pdf' }, text: '正文段落二' },
    ]);
    const spec = makeFactory(search).createSpec();
    const out = await spec.tools[0].invoke({ query: 'x' });
    expect(out).toContain('Source:');
    expect(out).toContain('doc-a.pdf');
    expect(out).toContain('Content: 正文段落一');
    expect(out).toContain('正文段落二');
  });

  it('createSpec 暴露 knowledge-search 子代理名与描述', () => {
    const spec = makeFactory(vi.fn()).createSpec();
    expect(spec.name).toBe('knowledge-search');
    expect(spec.description).toContain('知识库');
    expect(Array.isArray(spec.tools)).toBe(true);
  });
});
