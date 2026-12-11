import { afterEach, beforeEach, describe, expect, vi } from 'vitest';
import {
  EXA_SEARCH_URL,
  exaSearchRaw,
  getExaApiKey,
} from '../exa-client.js';

/**
 * 公共 Exa client 单元测试：鉴权、请求构造、超时错误、无 key 行为。
 * 全部 mock global fetch，不发真实请求。
 */
describe('exaSearchRaw 公共 client', () => {
  const savedKey = process.env.EXA_API_KEY;
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });
  afterEach(() => {
    fetchSpy.mockRestore();
    if (savedKey === undefined) delete process.env.EXA_API_KEY;
    else process.env.EXA_API_KEY = savedKey;
  });

  function mockResponse(over: { ok: boolean; status: number; body?: unknown; text?: string }) {
    fetchSpy.mockResolvedValue({
      ok: over.ok,
      status: over.status,
      json: async () => over.body,
      text: async () => over.text ?? '',
    } as unknown as Response);
  }

  it('无 key（默认 empty）→ 返回 []，不发请求', async () => {
    delete process.env.EXA_API_KEY;
    const out = await exaSearchRaw({ query: 'x' });
    expect(out).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('无 key onMissingKey=throw → 硬抛 EXA_API_KEY is not configured', async () => {
    delete process.env.EXA_API_KEY;
    await expect(exaSearchRaw({ query: 'x', onMissingKey: 'throw' })).rejects.toThrow(
      'EXA_API_KEY is not configured',
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('getExaApiKey 读取并 trim EXA_API_KEY', () => {
    process.env.EXA_API_KEY = '  abc  ';
    expect(getExaApiKey()).toBe('abc');
  });

  it('成功：POST 到 EXA_SEARCH_URL，带 x-api-key，body 含 query/numResults/type/useAutoprompt/maxCharacters', async () => {
    process.env.EXA_API_KEY = 'exa-key';
    mockResponse({
      ok: true,
      status: 200,
      body: {
        results: [
          { title: 'A', url: 'https://a.com', text: 'snippet-a' },
          { title: 'B', url: 'https://b.com', text: 'snippet-b' },
        ],
      },
    });
    const out = await exaSearchRaw({
      query: 'welding arm',
      numResults: 10,
      type: 'neural',
      useAutoprompt: true,
      maxCharacters: 500,
      timeoutMs: 45_000,
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, options] = fetchSpy.mock.calls[0]!;
    expect(url).toBe(EXA_SEARCH_URL);
    expect(EXA_SEARCH_URL).toBe('https://api.exa.ai/search');
    expect(options.method).toBe('POST');
    expect(options.headers).toMatchObject({
      'Content-Type': 'application/json',
      'x-api-key': 'exa-key',
    });
    const body = JSON.parse(String(options.body));
    expect(body.query).toBe('welding arm');
    expect(body.numResults).toBe(10);
    expect(body.type).toBe('neural');
    expect(body.useAutoprompt).toBe(true);
    expect(body.contents.text.maxCharacters).toBe(500);

    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ title: 'A', url: 'https://a.com' });
  });

  it('不传 type/useAutoprompt 时 body 不带这两个字段', async () => {
    process.env.EXA_API_KEY = 'exa-key';
    mockResponse({ ok: true, status: 200, body: { results: [] } });
    await exaSearchRaw({ query: 'x', numResults: 8 });
    const body = JSON.parse(String(fetchSpy.mock.calls[0]![1].body));
    expect(body).not.toHaveProperty('type');
    expect(body).not.toHaveProperty('useAutoprompt');
    expect(body.numResults).toBe(8);
    expect(body.contents.text.maxCharacters).toBe(1200);
  });

  it('HTTP 非 2xx → 抛 Exa HTTP <status>', async () => {
    process.env.EXA_API_KEY = 'exa-key';
    mockResponse({ ok: false, status: 402, text: 'insufficient credits' });
    await expect(exaSearchRaw({ query: 'x' })).rejects.toThrow(/Exa HTTP 402/);
  });

  it('results 非数组 → 返回 []', async () => {
    process.env.EXA_API_KEY = 'exa-key';
    mockResponse({ ok: true, status: 200, body: { results: 'nope' } });
    expect(await exaSearchRaw({ query: 'x' })).toEqual([]);
  });

  it('过滤掉 results 中的非对象项', async () => {
    process.env.EXA_API_KEY = 'exa-key';
    mockResponse({
      ok: true,
      status: 200,
      body: { results: [{ title: 'ok' }, null, 'str', 42, { title: 'ok2' }] },
    });
    const out = await exaSearchRaw({ query: 'x' });
    expect(out).toHaveLength(2);
  });
});
