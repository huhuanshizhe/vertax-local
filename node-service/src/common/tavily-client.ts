/**
 * 公共 Tavily 搜索执行 client。
 * 收敛各模块散落的 Tavily 鉴权 / POST / 超时 / HTTP 错误处理；
 * 本层只负责把请求发出去并返回原始 results 数组，字段映射与软/硬降级由调用方决定。
 */

export const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';
export const TAVILY_DEFAULT_TIMEOUT_MS = 15_000;

export type TavilySearchDepth = 'basic' | 'advanced';

export interface TavilySearchOptions {
  query: string;
  /** 期望返回条数，默认 10 */
  maxResults?: number;
  /** 搜索深度，默认 advanced */
  searchDepth?: TavilySearchDepth;
  /** 超时毫秒，默认 TAVILY_DEFAULT_TIMEOUT_MS */
  timeoutMs?: number;
  /** 无 TAVILY_API_KEY：'empty' 软返回 []（默认）；'throw' 硬抛 TAVILY_API_KEY is not configured */
  onMissingKey?: 'empty' | 'throw';
}

export type TavilyResult = Record<string, unknown>;

export function getTavilyApiKey(): string {
  return (process.env.TAVILY_API_KEY || '').trim();
}

/**
 * POST 到 api.tavily.com/search，带 Bearer 鉴权与超时；
 * HTTP 非 2xx 抛错，无 key 按 onMissingKey 处理，返回原始 results 项。
 */
export async function tavilySearchRaw(opts: TavilySearchOptions): Promise<TavilyResult[]> {
  const apiKey = getTavilyApiKey();
  if (!apiKey) {
    if (opts.onMissingKey === 'throw') {
      throw new Error('TAVILY_API_KEY is not configured');
    }
    return [];
  }

  const timeoutMs = opts.timeoutMs ?? TAVILY_DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(TAVILY_SEARCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query: opts.query,
        max_results: opts.maxResults ?? 10,
        search_depth: opts.searchDepth ?? 'advanced',
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Tavily HTTP ${res.status}: ${text.slice(0, 200)}`);
    }

    const data = (await res.json()) as { results?: unknown[] };
    if (!Array.isArray(data.results)) return [];
    return data.results.filter(
      (item): item is TavilyResult => item != null && typeof item === 'object',
    );
  } finally {
    clearTimeout(timer);
  }
}
