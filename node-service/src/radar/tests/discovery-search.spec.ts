import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  runDiscoverySearches,
  searchExa,
  searchTavily,
} from '../discovery-search.js';

const hasExaKey = Boolean(process.env.EXA_API_KEY);
const hasTavilyKey = Boolean(process.env.TAVILY_API_KEY);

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
  vi.stubGlobal(
    'fetch',
    async (url: string, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      return handler(String(url), init);
    },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.EXA_API_KEY;
  delete process.env.TAVILY_API_KEY;
});

describe('searchExa / searchTavily 无 key 返回空（不发请求）', () => {
  it('未配置 EXA_API_KEY 时返回 []', async () => {
    delete process.env.EXA_API_KEY;
    const spy = vi.fn();
    stubFetch(spy);
    expect(await searchExa('robot welding arm')).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('未配置 TAVILY_API_KEY 时返回 []', async () => {
    delete process.env.TAVILY_API_KEY;
    const spy = vi.fn();
    stubFetch(spy);
    expect(await searchTavily('robot welding arm')).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('searchExa / searchTavily mock 契约（断言请求与映射）', () => {
  it('searchExa：POST api.exa.ai/search，带 x-api-key，映射 title/url/text→snippet', async () => {
    process.env.EXA_API_KEY = 'test-exa-key';
    stubFetch((url, init) => {
      expect(url).toBe('https://api.exa.ai/search');
      expect(init.method).toBe('POST');
      expect((init.headers as Record<string, string>)['x-api-key']).toBe('test-exa-key');
      const body = JSON.parse(String(init.body));
      expect(body.query).toBe('welding cell');
      expect(body.numResults).toBe(6);
      return jsonResponse(200, {
        results: [
          { title: 'WeldTech', url: 'https://weldtech.example', text: 'six-axis welding cells' },
          { url: 'https://no-title.example', text: 'no title row' },
        ],
      });
    });
    const out = await searchExa('welding cell');
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ source: 'exa', title: 'WeldTech', url: 'https://weldtech.example', snippet: 'six-axis welding cells' });
    expect(out[1]!.title).toBeUndefined();
  });

  it('searchTavily：POST api.tavily.com/search，Bearer 鉴权，映射 content→snippet', async () => {
    process.env.TAVILY_API_KEY = 'test-tavily-key';
    stubFetch((url, init) => {
      expect(url).toBe('https://api.tavily.com/search');
      expect(init.method).toBe('POST');
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-tavily-key');
      const body = JSON.parse(String(init.body));
      expect(body.max_results).toBe(8);
      return jsonResponse(200, {
        results: [{ title: 'AutoFab', url: 'https://autofab.example', content: 'stamping supplier' }],
      });
    });
    const out = await searchTavily('stamping supplier');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ source: 'tavily', snippet: 'stamping supplier' });
  });

  it('searchExa 遇 HTTP 402 配额错误软跳过返回 []，不抛出', async () => {
    process.env.EXA_API_KEY = 'test-exa-key';
    stubFetch(() => jsonResponse(402, { error: 'insufficient credits' }));
    expect(await searchExa('welding cell')).toEqual([]);
  });

  it('searchExa 遇非配额 5xx 硬错误向外抛', async () => {
    process.env.EXA_API_KEY = 'test-exa-key';
    stubFetch(() => jsonResponse(500, { error: 'boom' }));
    await expect(searchExa('welding cell')).rejects.toThrow('HTTP 500');
  });
});

describe('runDiscoverySearches 编排（mock 双源）', () => {
  it('聚合 exa+tavily 结果、按标题|url 去重、统计 sourceCounts', async () => {
    process.env.EXA_API_KEY = 'test-exa';
    process.env.TAVILY_API_KEY = 'test-tavily';
    stubFetch((url) => {
      if (url.includes('exa.ai')) {
        return jsonResponse(200, {
          results: [
            { title: 'WeldTech', url: 'https://weldtech.example', text: 'cell' },
            { title: 'WeldTech', url: 'https://weldtech.example', text: 'dup row' },
          ],
        });
      }
      return jsonResponse(200, {
        results: [{ title: 'AutoFab', url: 'https://autofab.example', content: 'stamp' }],
      });
    });
    const [items, stats] = await runDiscoverySearches({
      keywords: ['welding cell'],
      countries: ['DE'],
      keywordMeta: { keywordPool: ['welding cell'] },
      startedAt: performance.now(),
    });
    // exa 返回 2 条（含重复行），末层按标题|url 去重为 1；sourceCounts 按原始返回累加
    expect(items).toHaveLength(2);
    expect(stats.sourceCounts).toMatchObject({ exa: 2, tavily: 1 });
    expect(stats.fetchedResults).toBe(2);
    expect(stats.selectedCountries).toEqual(['DE']);
  });
});

describe('searchExa / searchTavily 真跑（守门：无 key 跳过）', () => {
  it.skipIf(!hasExaKey)('Exa 真跑返回结果数组（可空）', async () => {
    const out = await searchExa('industrial robotic welding cell supplier Germany');
    expect(Array.isArray(out)).toBe(true);
  }, 30_000);

  it.skipIf(!hasTavilyKey)('Tavily 真跑返回结果数组（可空）', async () => {
    const out = await searchTavily('industrial robotic welding cell supplier Germany');
    expect(Array.isArray(out)).toBe(true);
  }, 30_000);
});
