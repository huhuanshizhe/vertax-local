import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  searchExaOpportunities,
  searchTavilyResults,
} from '../candidate-intelligence.js';
import { searchContactsWithExa } from '../contact-search-run.js';

type FetchCall = { url: string; init: RequestInit };
const calls: FetchCall[] = [];

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function stubFetch(handler: (url: string, init: RequestInit) => unknown) {
  calls.length = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.EXA_API_KEY;
  delete process.env.TAVILY_API_KEY;
});

describe('candidate-intelligence searchExaOpportunities 契约', () => {
  it('无 key 返回 []，不发请求', async () => {
    delete process.env.EXA_API_KEY;
    const spy = vi.fn();
    stubFetch(spy);
    expect(await searchExaOpportunities('WeldTech')).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('POST api.exa.ai/search，x-api-key，numResults=10/type=neural/useAutoprompt，映射 text→description', async () => {
    process.env.EXA_API_KEY = 'exa-key';
    stubFetch((url, init) => {
      expect(url).toBe('https://api.exa.ai/search');
      expect(init.method).toBe('POST');
      expect((init.headers as Record<string, string>)['x-api-key']).toBe('exa-key');
      const body = JSON.parse(String(init.body));
      expect(body.query).toBe('WeldTech');
      expect(body.numResults).toBe(10);
      expect(body.type).toBe('neural');
      expect(body.useAutoprompt).toBe(true);
      expect(body.contents.text.maxCharacters).toBe(500);
      return jsonResponse(200, {
        results: [{ title: 'WeldTech', url: 'https://weldtech.example', text: 'welding cells' }],
      });
    });
    const out = await searchExaOpportunities('WeldTech');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      title: 'WeldTech',
      sourceUrl: 'https://weldtech.example',
      description: 'welding cells',
      source: 'Exa',
    });
  });

  it('HTTP 错误向上抛出', async () => {
    process.env.EXA_API_KEY = 'exa-key';
    stubFetch(() => jsonResponse(500, { error: 'boom' }));
    await expect(searchExaOpportunities('WeldTech')).rejects.toThrow('HTTP 500');
  });
});

describe('candidate-intelligence searchTavilyResults 契约', () => {
  it('无 key 返回 []，不发请求', async () => {
    delete process.env.TAVILY_API_KEY;
    const spy = vi.fn();
    stubFetch(spy);
    expect(await searchTavilyResults('WeldTech')).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('POST api.tavily.com/search，Bearer，max_results=10/advanced，映射 content→description', async () => {
    process.env.TAVILY_API_KEY = 'tv-key';
    stubFetch((url, init) => {
      expect(url).toBe('https://api.tavily.com/search');
      expect(init.method).toBe('POST');
      expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer tv-key');
      const body = JSON.parse(String(init.body));
      expect(body.query).toBe('WeldTech');
      expect(body.max_results).toBe(10);
      expect(body.search_depth).toBe('advanced');
      return jsonResponse(200, {
        results: [{ title: 'AutoFab', url: 'https://autofab.example', content: 'stamping' }],
      });
    });
    const out = await searchTavilyResults('WeldTech');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      title: 'AutoFab',
      sourceUrl: 'https://autofab.example',
      description: 'stamping',
      source: 'Tavily',
    });
  });

  it('402 配额软返回 []；5xx 硬抛', async () => {
    process.env.TAVILY_API_KEY = 'tv-key';
    stubFetch(() => jsonResponse(402, { error: 'insufficient credits' }));
    expect(await searchTavilyResults('WeldTech')).toEqual([]);

    stubFetch(() => jsonResponse(500, { error: 'boom' }));
    await expect(searchTavilyResults('WeldTech')).rejects.toThrow('HTTP 500');
  });
});

describe('contact-search-run searchContactsWithExa 契约', () => {
  it('无 key 硬抛 EXA_API_KEY is not configured', async () => {
    delete process.env.EXA_API_KEY;
    await expect(searchContactsWithExa('WeldTech', ['CTO'], null)).rejects.toThrow(
      'EXA_API_KEY is not configured',
    );
  });

  it('对每个 role 发 POST exa，numResults=5/type=neural，结果附 _role', async () => {
    process.env.EXA_API_KEY = 'exa-key';
    stubFetch((url, init) => {
      expect(url).toBe('https://api.exa.ai/search');
      expect((init.headers as Record<string, string>)['x-api-key']).toBe('exa-key');
      const body = JSON.parse(String(init.body));
      expect(body.numResults).toBe(5);
      expect(body.type).toBe('neural');
      expect(body.useAutoprompt).toBe(true);
      expect(body.contents.text.maxCharacters).toBe(1000);
      return jsonResponse(200, {
        results: [{ name: 'Jane Doe', profileUrl: 'https://x.example/jane' }],
      });
    });
    const out = await searchContactsWithExa('WeldTech', ['CTO'], null);
    expect(calls).toHaveLength(1);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ _role: 'CTO', name: 'Jane Doe' });
  });

  it('带 domain 时追加 official 查询；单条失败被跳过不影响其他', async () => {
    process.env.EXA_API_KEY = 'exa-key';
    let n = 0;
    stubFetch(() => {
      n += 1;
      // 第一个 role 查询失败，后续 official 查询成功
      if (n === 1) return jsonResponse(500, { error: 'boom' });
      return jsonResponse(200, {
        results: [{ name: 'John', profileUrl: 'https://x.example/john' }],
      });
    });
    const out = await searchContactsWithExa('WeldTech', ['CTO'], 'weldtech.example');
    // 1 个 profile 查询 + 3 个 official 查询 = 4 次；失败的那条不抛
    expect(calls.length).toBe(4);
    expect(out.length).toBe(3);
    expect(out.every((c) => '_role' in c)).toBe(true);
  });
});
