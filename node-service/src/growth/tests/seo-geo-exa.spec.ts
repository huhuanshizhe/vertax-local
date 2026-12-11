import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatExaForLlm,
  mergeSerpResults,
  searchExaHits,
} from '../seo-geo-pipeline.js';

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
});

describe('searchExaHits 无 key 守门', () => {
  it('未配置 EXA_API_KEY 时返回 []，不发请求', async () => {
    delete process.env.EXA_API_KEY;
    const spy = vi.fn();
    stubFetch(spy);
    expect(await searchExaHits('welding cell')).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('searchExaHits mock 契约（断言请求与映射）', () => {
  it('POST api.exa.ai/search，带 x-api-key，body 含 query/numResults=8/type=auto，映射 text→snippet', async () => {
    process.env.EXA_API_KEY = 'test-exa-key';
    stubFetch((url, init) => {
      expect(url).toBe('https://api.exa.ai/search');
      expect(init.method).toBe('POST');
      expect((init.headers as Record<string, string>)['x-api-key']).toBe('test-exa-key');
      const body = JSON.parse(String(init.body));
      expect(body.query).toBe('welding cell');
      expect(body.numResults).toBe(8);
      expect(body.type).toBe('auto');
      expect(body.contents.text.maxCharacters).toBe(1200);
      return jsonResponse(200, {
        results: [
          { title: 'WeldTech', url: 'https://weldtech.example', text: 'six-axis welding cells' },
          { url: 'https://no-title.example', text: 'no title row' },
        ],
      });
    });
    const out = await searchExaHits('welding cell');
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ title: 'WeldTech', url: 'https://weldtech.example', snippet: 'six-axis welding cells' });
    expect(out[1]!.title).toBe('');
  });

  it('无 url 的结果行被过滤', async () => {
    process.env.EXA_API_KEY = 'test-exa-key';
    stubFetch(() =>
      jsonResponse(200, {
        results: [
          { title: 'Orphan', text: 'missing url' },
          { title: 'Real', url: 'https://real.example', text: 'ok' },
        ],
      }),
    );
    const out = await searchExaHits('welding cell');
    expect(out).toHaveLength(1);
    expect(out[0]!.url).toBe('https://real.example');
  });

  it('HTTP 错误状态软降级返回 []，不抛出', async () => {
    process.env.EXA_API_KEY = 'test-exa-key';
    stubFetch(() => jsonResponse(500, { error: 'boom' }));
    expect(await searchExaHits('welding cell')).toEqual([]);
  });

  it('fetch 抛异常软降级返回 []，不抛出', async () => {
    process.env.EXA_API_KEY = 'test-exa-key';
    stubFetch(() => {
      throw new Error('network down');
    });
    expect(await searchExaHits('welding cell')).toEqual([]);
  });
});

describe('mergeSerpResults 聚合去重', () => {
  it('主词 + 问题词分别检索，按 url 去重，只保留首条', async () => {
    process.env.EXA_API_KEY = 'test-exa-key';
    stubFetch((_url, init) => {
      const body = JSON.parse(String(init.body));
      if (body.query === 'welding cell') {
        return jsonResponse(200, {
          results: [
            { title: 'A', url: 'https://a.example', text: 'one' },
            { title: 'Dup', url: 'https://dup.example', text: 'first' },
          ],
        });
      }
      return jsonResponse(200, {
        results: [{ title: 'Dup', url: 'https://dup.example', text: 'second' }],
      });
    });
    const out = await mergeSerpResults('welding cell', ['how to choose', 'cost']);
    const urls = out.map((h) => h.url);
    expect(urls).toContain('https://a.example');
    expect(urls.filter((u) => u === 'https://dup.example')).toHaveLength(1);
    expect(out.find((h) => h.url === 'https://dup.example')!.snippet).toBe('first');
  });

  it('空问题词不产生额外查询', async () => {
    process.env.EXA_API_KEY = 'test-exa-key';
    const queries: string[] = [];
    stubFetch((_url, init) => {
      queries.push(JSON.parse(String(init.body)).query);
      return jsonResponse(200, {
        results: [{ title: 'A', url: 'https://a.example', text: 'one' }],
      });
    });
    await mergeSerpResults('welding cell', []);
    expect(queries).toEqual(['welding cell']);
  });
});

describe('formatExaForLlm', () => {
  it('空数组返回降级文案', () => {
    expect(formatExaForLlm([])).toContain('Exa unavailable or empty');
  });

  it('非空按编号列出 title/url/snippet', () => {
    const text = formatExaForLlm([
      { title: 'WeldTech', url: 'https://weldtech.example', snippet: 'cells' },
    ]);
    expect(text).toContain('WeldTech');
    expect(text).toContain('https://weldtech.example');
    expect(text).toContain('cells');
  });
});
