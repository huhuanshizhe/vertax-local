import { Logger } from '@nestjs/common';
import { isProviderQuotaOrBillingError, logSearchProviderFailure } from '../common/provider-errors.js';
import { composeLocalSearchQuery } from './discovery-keywords.js';

const logger = new Logger('RadarDiscoverySearch');
const DISCOVERY_SEARCH_TIMEOUT_MS = 12_000;

export type SearchResultItem = {
  source: string;
  title?: string | null;
  url?: string | null;
  snippet?: string | null;
};

async function requestJson(
  url: string,
  opts: { method?: string; headers?: Record<string, string>; body?: unknown },
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCOVERY_SEARCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers: opts.headers,
      body: opts.body != null ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    return (await res.json()) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchExa(query: string): Promise<SearchResultItem[]> {
  const apiKey = (process.env.EXA_API_KEY || '').trim();
  if (!apiKey) return [];
  try {
    const data = await requestJson('https://api.exa.ai/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
      body: {
        query,
        numResults: 6,
        type: 'auto',
        contents: { text: { maxCharacters: 1200 } },
      },
    });
    const results = data.results;
    if (!Array.isArray(results)) return [];
    return results
      .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
      .filter((item) => item.url)
      .slice(0, 6)
      .map((item) => ({
        source: 'exa',
        title: item.title as string | undefined,
        url: item.url as string | undefined,
        snippet: (item.text as string | undefined) ?? null,
      }));
  } catch (exc) {
    if (isProviderQuotaOrBillingError(exc)) {
      logSearchProviderFailure(logger, 'radar exa search', exc);
      return [];
    }
    throw exc;
  }
}

export async function searchTavily(query: string): Promise<SearchResultItem[]> {
  const apiKey = (process.env.TAVILY_API_KEY || '').trim();
  if (!apiKey) return [];
  try {
    const data = await requestJson('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: {
        query,
        max_results: 8,
        search_depth: 'advanced',
      },
    });
    const results = data.results;
    if (!Array.isArray(results)) return [];
    return results
      .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
      .filter((item) => item.url)
      .slice(0, 8)
      .map((item) => ({
        source: 'tavily',
        title: item.title as string | undefined,
        url: item.url as string | undefined,
        snippet: (item.content as string | undefined) ?? null,
      }));
  } catch (exc) {
    if (isProviderQuotaOrBillingError(exc)) {
      logSearchProviderFailure(logger, 'radar tavily search', exc);
      return [];
    }
    throw exc;
  }
}

export type DiscoveryProgressCallback = (
  stats: Record<string, unknown>,
  patch: {
    stage: string;
    message: string;
    queryIndex?: number;
    totalQueries?: number;
    query?: string;
    source?: string;
  },
) => void;

export async function runDiscoverySearches(opts: {
  keywords: string[];
  countries: string[];
  keywordMeta: Record<string, unknown>;
  progressCallback?: DiscoveryProgressCallback;
  startedAt: number;
}): Promise<[SearchResultItem[], Record<string, unknown>]> {
  const cleanKeywords = opts.keywords.map((k) => String(k).trim()).filter(Boolean);
  const queries: Array<Record<string, unknown>> = [];
  for (let index = 0; index < cleanKeywords.length; index++) {
    const keyword = cleanKeywords[index]!;
    const countryIso =
      String(opts.countries[index] || '')
        .trim()
        .toUpperCase() || 'US';
    queries.push({
      keyword,
      region: countryIso,
      country: countryIso,
      query: composeLocalSearchQuery(keyword, countryIso),
    });
  }

  const aggregated: SearchResultItem[] = [];
  const selectedCountries = queries.map((item) => item.region);
  const stats: Record<string, unknown> = {
    provider: 'local',
    queries,
    keywordPool: opts.keywordMeta.keywordPool ?? [],
    selectedKeywords: queries.map((item) => item.keyword),
    selectedCountries,
    selectedCountry: selectedCountries[0] ?? null,
    selectedPairs: queries.map((item) => ({ keyword: item.keyword, country: item.region })),
    keywordMeta: opts.keywordMeta,
    sourceCounts: { exa: 0, tavily: 0 },
    sourceErrors: {} as Record<string, string>,
    timings: { queries: [] as unknown[] },
  };

  const searchers: Array<[string, (q: string) => Promise<SearchResultItem[]>]> = [
    ['exa', searchExa],
    ['tavily', searchTavily],
  ];

  const totalQueries = queries.length;
  for (let queryIndex = 0; queryIndex < queries.length; queryIndex++) {
    const queryMeta = queries[queryIndex]!;
    const query = String(queryMeta.query);
    const region = String(queryMeta.region);
    const queryStartedAt = performance.now();
    const queryTiming: Record<string, unknown> = { query, region, sources: {} as Record<string, unknown> };
    logger.log(`radar discovery query ${queryIndex + 1}/${totalQueries} started: ${query}`);

    for (const [sourceName, searcher] of searchers) {
      opts.progressCallback?.(stats, {
        stage: 'searching',
        message: `正在搜索第 ${queryIndex + 1}/${totalQueries} 条查询的 ${sourceName} 结果`,
        queryIndex: queryIndex + 1,
        totalQueries,
        query,
        source: sourceName,
      });

      const sourceStartedAt = performance.now();
      let sourceResults: SearchResultItem[] = [];
      let elapsedSeconds = 0;
      try {
        sourceResults = await searcher(query);
        elapsedSeconds = (performance.now() - sourceStartedAt) / 1000;
        logger.log(
          `radar discovery ${sourceName} search finished: query=${query} elapsed=${elapsedSeconds.toFixed(3)}s results=${sourceResults.length}`,
        );
      } catch (exc) {
        elapsedSeconds = (performance.now() - sourceStartedAt) / 1000;
        const msg = exc instanceof Error ? exc.message : String(exc);
        logSearchProviderFailure(
          logger,
          `radar ${sourceName} search failed for ${query} after ${elapsedSeconds.toFixed(3)}s`,
          exc,
        );
        // Quota/billing: soft-skip — do not mark query as errored.
        if (!isProviderQuotaOrBillingError(exc)) {
          (stats.sourceErrors as Record<string, string>)[`${sourceName}:${query}`] = msg;
        }
      }

      aggregated.push(...sourceResults);
      (stats.sourceCounts as Record<string, number>)[sourceName] =
        ((stats.sourceCounts as Record<string, number>)[sourceName] || 0) + sourceResults.length;
      (queryTiming.sources as Record<string, unknown>)[sourceName] = {
        count: sourceResults.length,
        elapsedSeconds: Math.round(elapsedSeconds * 1000) / 1000,
        hasError: `${sourceName}:${query}` in (stats.sourceErrors as Record<string, string>),
      };

      opts.progressCallback?.(stats, {
        stage: 'searching',
        message: `已完成第 ${queryIndex + 1}/${totalQueries} 条查询的 ${sourceName} 搜索`,
        queryIndex: queryIndex + 1,
        totalQueries,
        query,
        source: sourceName,
      });
    }

    queryTiming.elapsedSeconds = Math.round(((performance.now() - queryStartedAt) / 1000) * 1000) / 1000;
    const sources = queryTiming.sources as Record<string, { count?: number; hasError?: boolean }>;
    const resultCount = Object.values(sources).reduce((sum, s) => sum + Number(s?.count || 0), 0);
    const hasError = Object.values(sources).some((s) => s?.hasError);
    queryTiming.resultCount = resultCount;
    queryMeta.resultCount = resultCount;
    queryMeta.ok = !hasError;
    queryMeta.sourceCounts = Object.fromEntries(
      Object.entries(sources).map(([name, meta]) => [name, Number(meta?.count || 0)]),
    );
    (stats.timings as { queries: unknown[] }).queries.push(queryTiming);
    logger.log(
      `radar discovery query ${queryIndex + 1}/${totalQueries} finished: ${query} elapsed=${queryTiming.elapsedSeconds}s`,
    );
  }

  const deduped: SearchResultItem[] = [];
  const seen = new Set<string>();
  for (const item of aggregated) {
    const key = `${item.title || ''}|${item.url || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }
  stats.fetchedResults = deduped.length;
  (stats.timings as Record<string, number>).searchSeconds =
    Math.round(((performance.now() - opts.startedAt) / 1000) * 1000) / 1000;
  return [deduped.slice(0, 40), stats];
}
