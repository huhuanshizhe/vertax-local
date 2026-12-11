import { afterEach, beforeEach, describe, expect, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentController } from '../agent.controller.js';
import { AgentService } from '../agent.service.js';
import {
  buildAgentTools,
  downloadToTemp,
  getDatetimeTool,
  resolveInputFile,
} from '../tools.js';

/**
 * agent 模块纯逻辑补测：
 * - controller.models() OpenAI 兼容 models 列表
 * - AgentService.normalizeMessages / deltaFromStreamItem 纯解析
 * - tools：buildAgentTools 清单、getDatetimeTool、resolveInputFile 本地分支、downloadToTemp 错误分支
 * deepagents 编排（streamChat/chat/createAgent）与 LLM 主流程豁免。
 */
describe('AgentController.models()', () => {
  it('返回 OpenAI 兼容 models 列表，默认 model id', () => {
    const saved = process.env.OPENAI_MODEL;
    delete process.env.OPENAI_MODEL;
    const ctrl = new AgentController({} as never);
    const res = ctrl.models();
    expect(res.object).toBe('list');
    expect(res.data).toHaveLength(1);
    expect(res.data[0].id).toBe('vertax-agent');
    expect(res.data[0].capabilities).toEqual({ vision: true, reasoning: true, tools: true });
    if (saved === undefined) delete process.env.OPENAI_MODEL;
    else process.env.OPENAI_MODEL = saved;
  });

  it('OPENAI_MODEL 存在时作为 model id', () => {
    process.env.OPENAI_MODEL = 'qwen-test-model';
    const ctrl = new AgentController({} as never);
    expect(ctrl.models().data[0].id).toBe('qwen-test-model');
    delete process.env.OPENAI_MODEL;
  });
});

describe('AgentService.normalizeMessages（private 纯解析）', () => {
  const svc = new AgentService({} as never);

  it('空消息数组 → 抛「消息为空」', () => {
    expect(() => (svc as any).normalizeMessages([])).toThrow('消息为空');
  });

  it('trim、过滤空 content、role 转字符串', () => {
    const out = (svc as any).normalizeMessages([
      { role: undefined, content: '  hello  ' },
      { role: 'bot', content: '   ' },
      { role: 123, content: 'keep' },
    ]);
    expect(out).toEqual([
      { role: 'user', content: 'hello' },
      { role: '123', content: 'keep' },
    ]);
  });
});

describe('AgentService.deltaFromStreamItem（private 纯解析）', () => {
  const svc = new AgentService({} as never);
  const parse = (item: unknown) => (svc as any).deltaFromStreamItem(item);

  it('model_request 文本 block → content', () => {
    const d = parse([
      { content_blocks: [{ type: 'text', text: '你好世界' }] },
      { langgraph_node: 'model_request' },
    ]);
    expect(d.content).toBe('你好世界');
  });

  it('tool_use block → tool_calls 含 name 与 arguments', () => {
    const d = parse([
      { content_blocks: [{ type: 'tool_use', name: 'search', input: { q: 'x' }, id: 'call_1' }] },
      { langgraph_node: 'other' },
    ]);
    expect(d.tool_calls).toHaveLength(1);
    expect(d.tool_calls[0].function.name).toBe('search');
    expect(d.tool_calls[0].function.arguments).toBe(JSON.stringify({ q: 'x' }));
  });

  it('thinking block（model_request）→ reasoning', () => {
    const d = parse([
      { content_blocks: [{ type: 'thinking', thinking: '推理过程' }] },
      { langgraph_node: 'model_request' },
    ]);
    expect(d.reasoning).toBe('推理过程');
  });

  it('无任何内容 → null', () => {
    expect(parse([{ content_blocks: [] }, { langgraph_node: 'model_request' }])).toBeNull();
    expect(parse(null)).toBeNull();
  });

  it('content 为文本数组时拼接', () => {
    const d = parse([
      { content: [{ text: 'a' }, { text: 'b' }] },
      { langgraph_node: 'model_request' },
    ]);
    expect(d.content).toBe('ab');
  });
});

describe('tools：buildAgentTools / getDatetimeTool', () => {
  it('buildAgentTools 返回 5 个工具且名称齐全', () => {
    const tools = buildAgentTools();
    expect(tools).toHaveLength(5);
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining(['get_datetime', 'download_tool', 'get_geo', 'read_image', 'read_video']),
    );
  });

  it('getDatetimeTool.invoke 返回可解析的时间串', async () => {
    const out = await getDatetimeTool.invoke({});
    expect(typeof out).toBe('string');
    expect(Number.isFinite(Date.parse(out as string))).toBe(true);
  });
});

describe('tools.resolveInputFile 本地分支', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vertax-agent-resolve-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('空路径 → 抛「path 不能为空」', async () => {
    await expect(resolveInputFile('   ')).rejects.toThrow('path 不能为空');
  });

  it('存在的本地文件 → 返回 [absPath, false]', async () => {
    const file = join(dir, 'note.txt');
    writeFileSync(file, 'hello');
    const [p, isTemp] = await resolveInputFile(file);
    expect(isTemp).toBe(false);
    expect(existsSync(p)).toBe(true);
  });

  it('不存在的路径 → 抛「文件不存在」且含已试路径', async () => {
    const missing = join(dir, 'nope.txt');
    await expect(resolveInputFile(missing)).rejects.toThrow(/文件不存在/);
    await expect(resolveInputFile(missing)).rejects.toThrow(/nope\.txt/);
  });
});

describe('tools.downloadToTemp 错误分支（mock fetch）', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });
  afterEach(() => fetchSpy.mockRestore());

  it('HTTP 非 ok → 抛「下载失败 HTTP <status>」', async () => {
    fetchSpy.mockResolvedValue({ ok: false, status: 404, body: null } as unknown as Response);
    await expect(downloadToTemp('https://example.com/a.png')).rejects.toThrow('下载失败 HTTP 404');
  });

  it('无 body → 抛下载失败', async () => {
    fetchSpy.mockResolvedValue({ ok: true, status: 200, body: null } as unknown as Response);
    await expect(downloadToTemp('https://example.com/a.png')).rejects.toThrow(/下载失败/);
  });
});
