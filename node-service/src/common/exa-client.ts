/**
 * 公共 Exa 搜索执行 client。
 * 收敛各模块散落的 Exa 鉴权 / POST / 超时 / HTTP 错误处理；
 * 本层只负责把请求发出去并返回原始 results 数组，字段映射与软/硬降级由调用方决定。
 */

export const EXA_SEARCH_URL = 'https://api.exa.ai/search';
export const EXA_DEFAULT_TIMEOUT_MS = 15_000;

export type ExaSearchType = 'auto' | 'neural' | 'keyword' | 'fast';

export interface ExaSearchOptions {
  query: string;
  /** 期望返回条数，默认 10 */
  numResults?: number;
  /** 搜索类型，默认不传（Exa 端按 auto 处理） */
  type?: ExaSearchType;
  /** 仅 neural 下启用自动补全查询 */
  useAutoprompt?: boolean;
  /** 抽取正文最大字符数，默认 1200 */
  maxCharacters?: number;
  /** 超时毫秒，默认 EXA_DEFAULT_TIMEOUT_MS */
  timeoutMs?: number;
  /** 无 EXA_API_KEY：'empty' 软返回 []（默认）；'throw' 硬抛 EXA_API_KEY is not configured */
  onMissingKey?: 'empty' | 'throw';
}

export type ExaResult = Record<string, unknown>;

export function getExaApiKey(): string {
  return (process.env.EXA_API_KEY || '').trim();
}

/**
 * POST 到 api.exa.ai/search，带 x-api-key 鉴权与超时；
 * HTTP 非 2xx 抛错，无 key 按 onMissingKey 处理，返回原始 results 项。
 */
export async function exaSearchRaw(opts: ExaSearchOptions): Promise<ExaResult[]> {
  const apiKey = getExaApiKey();
  if (!apiKey) {
    if (opts.onMissingKey === 'throw') {
      throw new Error('EXA_API_KEY is not configured');
    }
    return [];
  }

  const timeoutMs = opts.timeoutMs ?? EXA_DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(EXA_SEARCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify({
        query: opts.query,
        numResults: opts.numResults ?? 10,
        ...(opts.type ? { type: opts.type } : {}),
        ...(opts.useAutoprompt ? { useAutoprompt: true } : {}),
        contents: { text: { maxCharacters: opts.maxCharacters ?? 1200 } },
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Exa HTTP ${res.status}: ${text.slice(0, 200)}`);
    }

    const data = (await res.json()) as { results?: unknown[] };
    if (!Array.isArray(data.results)) return [];
    return data.results.filter(
      (item): item is ExaResult => item != null && typeof item === 'object',
    );
  } finally {
    clearTimeout(timer);
  }
}
