import { afterEach, beforeEach, describe, expect, vi } from 'vitest';
import {
  TAVILY_SEARCH_URL,
  getTavilyApiKey,
  tavilySearchRaw,
} from '../tavily-client.js';

/**
 * 公共 Tavily client 单元测试：鉴权、请求构造、超时错误、无 key 行为。
 * 全部 mock global fetch，不发真实请求。
 */
describe('tavilySearchRaw 公共 client', () => {
  const savedKey = process.env.TAVILY_API_KEY;
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });
  afterEach(() => {
    fetchSpy.mockRestore();
    if (savedKey === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = savedKey;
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
    delete process.env.TAVILY_API_KEY;
    expect(await tavilySearchRaw({ query: 'x' })).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('无 key onMissingKey=throw → 硬抛 TAVILY_API_KEY is not configured', async () => {
    delete process.env.TAVILY_API_KEY;
    await expect(
      tavilySearchRaw({ query: 'x', onMissingKey: 'throw' }),
    ).rejects.toThrow('TAVILY_API_KEY is not configured');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('getTavilyApiKey 读取并 trim TAVILY_API_KEY', () => {
    process.env.TAVILY_API_KEY = '  tv-key  ';
    expect(getTavilyApiKey()).toBe('tv-key');
  });

  it('成功：POST 到 TAVILY_SEARCH_URL，Bearer 鉴权，body 含 query/max_results/search_depth', async () => {
    process.env.TAVILY_API_KEY = 'tv-key';
    mockResponse({
      ok: true,
      status: 200,
      body: {
        results: [
          { title: 'A', url: 'https://a.com', content: 'c-a' },
          { title: 'B', url: 'https://b.com', content: 'c-b' },
        ],
      },
    });
    const out = await tavilySearchRaw({ query: 'welding arm', maxResults: 8, timeoutMs: 30_000 });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, options] = fetchSpy.mock.calls[0]!;
    expect(url).toBe(TAVILY_SEARCH_URL);
    expect(TAVILY_SEARCH_URL).toBe('https://api.tavily.com/search');
    expect(options.method).toBe('POST');
    expect(options.headers).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: 'Bearer tv-key',
    });
    const body = JSON.parse(String(options.body));
    expect(body.query).toBe('welding arm');
    expect(body.max_results).toBe(8);
    expect(body.search_depth).toBe('advanced');

    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ title: 'A', url: 'https://a.com' });
  });

  it('不传 maxResults/searchDepth 时默认 10 / advanced', async () => {
    process.env.TAVILY_API_KEY = 'tv-key';
    mockResponse({ ok: true, status: 200, body: { results: [] } });
    await tavilySearchRaw({ query: 'x' });
    const body = JSON.parse(String(fetchSpy.mock.calls[0]![1].body));
    expect(body.max_results).toBe(10);
    expect(body.search_depth).toBe('advanced');
  });

  it('HTTP 非 2xx → 抛 Tavily HTTP <status>', async () => {
    process.env.TAVILY_API_KEY = 'tv-key';
    mockResponse({ ok: false, status: 402, text: 'insufficient credits' });
    await expect(tavilySearchRaw({ query: 'x' })).rejects.toThrow(/Tavily HTTP 402/);
  });

  it('results 非数组 → 返回 []', async () => {
    process.env.TAVILY_API_KEY = 'tv-key';
    mockResponse({ ok: true, status: 200, body: { results: 'nope' } });
    expect(await tavilySearchRaw({ query: 'x' })).toEqual([]);
  });

  it('过滤 results 中的非对象项', async () => {
    process.env.TAVILY_API_KEY = 'tv-key';
    mockResponse({
      ok: true,
      status: 200,
      body: { results: [{ title: 'ok' }, null, 'str', 42, { title: 'ok2' }] },
    });
    const out = await tavilySearchRaw({ query: 'x' });
    expect(out).toHaveLength(2);
  });
});
