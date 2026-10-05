import { Logger } from '@nestjs/common';
import { chatJsonSchema, type JsonSchemaSpec } from '../agent/llm.js';
import { parseJson } from '../common/json.js';
import { isProviderQuotaOrBillingError, logSearchProviderFailure } from '../common/provider-errors.js';
import { buildCandidateIdentity } from '../radar/candidate-identity.js';
import type { schema } from '../db/index.js';

const logger = new Logger('CandidateIntelligence');

const OPPORTUNITY_SEARCH_TIMEOUT_MS = 45_000;
const OPPORTUNITY_EXTRACTION_TIMEOUT_MS = 120_000;
const INTELLIGENCE_EXTRACTION_TIMEOUT_MS = 180_000;

const OPPORTUNITY_ITEM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'title',
    'description',
    'deadline',
    'estimatedValue',
    'country',
    'sourceUrl',
    'source',
    'sourceScore',
  ],
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    deadline: { type: 'string' },
    estimatedValue: { type: 'string' },
    country: { type: 'string' },
    sourceUrl: { type: 'string' },
    source: { type: 'string' },
    sourceScore: { type: 'integer' },
  },
} as const;

const OPPORTUNITIES_SCHEMA: JsonSchemaSpec = {
  name: 'opportunity_extract',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['opportunities'],
    properties: {
      opportunities: { type: 'array', items: OPPORTUNITY_ITEM_SCHEMA },
    },
  },
};

const SIGNAL_DETAIL_ITEM = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'sourceUrl'],
  properties: {
    summary: { type: 'string' },
    sourceUrl: { type: 'string' },
  },
} as const;

const SIGNAL_COMPETITOR_ITEM = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'note'],
  properties: {
    name: { type: 'string' },
    note: { type: 'string' },
  },
} as const;

const FUNDING_SIGNAL_SCHEMA: JsonSchemaSpec = {
  name: 'intel_funding',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['funding'],
    properties: {
      funding: {
        type: 'object',
        additionalProperties: false,
        required: ['summary', 'details'],
        properties: {
          summary: { type: 'string' },
          details: { type: 'array', items: SIGNAL_DETAIL_ITEM },
        },
      },
    },
  },
};

const NEWS_SIGNAL_SCHEMA: JsonSchemaSpec = {
  name: 'intel_news',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['news'],
    properties: {
      news: {
        type: 'object',
        additionalProperties: false,
        required: ['summary', 'highlights'],
        properties: {
          summary: { type: 'string' },
          highlights: { type: 'array', items: SIGNAL_DETAIL_ITEM },
        },
      },
    },
  },
};

const COMPETITORS_SIGNAL_SCHEMA: JsonSchemaSpec = {
  name: 'intel_competitors',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['competitors'],
    properties: {
      competitors: {
        type: 'object',
        additionalProperties: false,
        required: ['summary', 'competitors'],
        properties: {
          summary: { type: 'string' },
          competitors: { type: 'array', items: SIGNAL_COMPETITOR_ITEM },
        },
      },
    },
  },
};

type CandidateRow = typeof schema.pyRadarCandidates.$inferSelect;

export type OpportunityItem = {
  title: string;
  description: string | null;
  deadline: string | null;
  estimatedValue: string | null;
  country: string | null;
  sourceUrl: string | null;
  source: string;
  sourceScore: number;
};

export type IntelligenceSignal = {
  summary: string;
  details?: unknown[];
  highlights?: unknown[];
  competitors?: unknown[];
  [key: string]: unknown;
};

async function requestJson(
  url: string,
  opts: {
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
    timeoutMs?: number;
  },
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? OPPORTUNITY_SEARCH_TIMEOUT_MS);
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

function compactSentence(value: string | null | undefined, maxLength = 160): string | null {
  const text = String(value || '').trim();
  if (!text) return null;
  const compact = text.replace(/\s+/g, ' ');
  if (compact.length <= maxLength) return compact;
  return `${compact.slice(0, maxLength - 1).replace(/\s+$/, '')}…`;
}

export function resolveOpportunitySearchNameForCandidate(candidate: CandidateRow): string {
  const identity = buildCandidateIdentity(
    candidate.companyName,
    candidate.website,
    candidate.country,
    candidate.city,
  );
  for (const value of [
    candidate.companyNameEn,
    identity.companyNameEn,
    candidate.companyName,
    candidate.companyNameZh,
    identity.companyNameZh,
  ]) {
    const text = String(value || '').trim();
    if (text) return text;
  }
  return String(candidate.companyName || '').trim();
}

function candidateIntelligenceProfile(candidate: CandidateRow): {
  name: string | null;
  country: string | null;
  industry: string | null;
} {
  return {
    name: candidate.companyName,
    country: candidate.countryDisplayName || candidate.country,
    industry: candidate.industry,
  };
}

function buildCompanyNameOnlyQueries(searchName: string): Record<string, string> {
  const cleanName = String(searchName || '').trim();
  const quotedName = cleanName.replace(/"/g, '');
  return {
    TED: cleanName,
    Exa: `"${quotedName}" tender procurement bid RFP`,
    Tavily: `"${quotedName}" tender procurement bid RFP`,
  };
}

function mapTedResultsToOpportunities(items: Array<Record<string, unknown>>): OpportunityItem[] {
  const opportunities: OpportunityItem[] = [];
  for (const item of items) {
    const title = String(item.title || '').trim();
    if (!title) continue;
    opportunities.push({
      title,
      description: compactSentence(item.description as string | null | undefined, 320),
      deadline: null,
      estimatedValue: null,
      country: null,
      sourceUrl: String(item.sourceUrl || '').trim() || null,
      source: 'TED',
      sourceScore: 45,
    });
  }
  return opportunities;
}

async function searchTedOpportunitiesByCompanyName(companyName: string): Promise<Array<Record<string, unknown>>> {
  if (!companyName) return [];
  const esql = `FT ~ "${companyName}"`;
  const payload = await requestJson('https://api.ted.europa.eu/v3/notices/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { query: esql, fields: ['ND', 'TI', 'AA'], limit: 10, page: 1 },
    timeoutMs: OPPORTUNITY_SEARCH_TIMEOUT_MS,
  });
  const notices = payload.notices;
  if (!Array.isArray(notices)) return [];
  const items: Array<Record<string, unknown>> = [];
  for (const notice of notices) {
    if (!notice || typeof notice !== 'object') continue;
    const row = notice as Record<string, unknown>;
    const noticeId = String(row.ND || '').trim();
    const titleValue = row.TI;
    let title = '';
    if (titleValue && typeof titleValue === 'object' && !Array.isArray(titleValue)) {
      const titleObj = titleValue as Record<string, unknown>;
      title = String(titleObj.eng || titleObj.deu || Object.values(titleObj)[0] || '').trim();
    } else {
      title = String(titleValue || '').trim();
    }
    items.push({
      title: title || 'EU Tender',
      sourceUrl: noticeId ? `https://ted.europa.eu/en/notice/${noticeId}/view` : null,
      source: 'TED',
      description: null,
    });
  }
  return items;
}

async function searchExaOpportunities(query: string): Promise<Array<Record<string, unknown>>> {
  const apiKey = (process.env.EXA_API_KEY || '').trim();
  if (!apiKey) return [];
  const payload = await requestJson('https://api.exa.ai/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
    body: {
      query,
      numResults: 10,
      type: 'neural',
      useAutoprompt: true,
      contents: { text: { maxCharacters: 500 } },
    },
    timeoutMs: OPPORTUNITY_SEARCH_TIMEOUT_MS,
  });
  const results = payload.results;
  if (!Array.isArray(results)) return [];
  return results
    .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
    .map((item) => ({
      title: item.title,
      sourceUrl: item.url,
      description: item.text,
      source: 'Exa',
    }));
}

async function searchTavilyResults(
  query: string,
  timeoutMs = OPPORTUNITY_SEARCH_TIMEOUT_MS,
): Promise<Array<Record<string, unknown>>> {
  const apiKey = (process.env.TAVILY_API_KEY || '').trim();
  if (!apiKey) return [];
  try {
    const payload = await requestJson('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: { query, max_results: 10, search_depth: 'advanced' },
      timeoutMs,
    });
    const results = payload.results;
    if (!Array.isArray(results)) return [];
    return results
      .filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
      .map((item) => ({
        title: item.title,
        sourceUrl: item.url,
        description: item.content,
        source: 'Tavily',
      }));
  } catch (exc) {
    if (isProviderQuotaOrBillingError(exc)) {
      logSearchProviderFailure(logger, 'opportunity tavily search', exc);
      return [];
    }
    throw exc;
  }
}

async function extractOpportunitiesWithLlm(
  results: Array<Record<string, unknown>>,
  query: string,
): Promise<OpportunityItem[]> {
  if (!results.length) return [];
  const snippets = results.slice(0, 15).map((item, index) => ({
    index: index + 1,
    title: item.title,
    sourceUrl: item.sourceUrl,
    description: compactSentence(item.description as string | null | undefined, 240),
    source: item.source,
  }));

  const parsed = await chatJsonSchema<{ opportunities: Array<Record<string, unknown>> }>({
    system:
      '你是 B2B 商机分析师。请从检索结果中提取与目标公司可能相关的采购/招标/项目机会。' +
      '只输出符合 schema 的 JSON 对象。若没有可靠商机，返回 opportunities 空数组。',
    user: JSON.stringify({ query, results: snippets }),
    schema: OPPORTUNITIES_SCHEMA,
    temperature: 0.1,
    timeout: OPPORTUNITY_EXTRACTION_TIMEOUT_MS,
    maxTokens: 3000,
  });
  const items = (parsed.opportunities || []).filter(
    (item): item is Record<string, unknown> => item != null && typeof item === 'object',
  );
  const opportunities: OpportunityItem[] = [];
  for (const item of items) {
    const title = String(item.title || '').trim();
    if (!title) continue;
    const sourceScore = item.sourceScore;
    opportunities.push({
      title,
      description: compactSentence(String(item.description || '').trim() || null, 320),
      deadline: String(item.deadline || '').trim() || null,
      estimatedValue: String(item.estimatedValue || '').trim() || null,
      country: String(item.country || '').trim() || null,
      sourceUrl: String(item.sourceUrl || '').trim() || null,
      source: String(item.source || 'multi').trim() || 'multi',
      sourceScore: typeof sourceScore === 'number' ? Math.trunc(sourceScore) : 70,
    });
  }
  return opportunities;
}

function dedupeOpportunities(items: OpportunityItem[]): OpportunityItem[] {
  const keyed = new Map<string, OpportunityItem>();
  for (const item of items) {
    const title = String(item.title || '')
      .trim()
      .toLowerCase();
    const sourceUrl = String(item.sourceUrl || '')
      .trim()
      .toLowerCase();
    if (!title) continue;
    const dedupeKey = `${title}|${sourceUrl}`;
    const existing = keyed.get(dedupeKey);
    if (!existing || Number(item.sourceScore || 0) > Number(existing.sourceScore || 0)) {
      keyed.set(dedupeKey, item);
    }
  }
  return [...keyed.values()];
}

async function searchOpportunitiesByName(
  searchName: string,
  logSubject: string,
): Promise<{
  opportunities: OpportunityItem[];
  sourceErrors: Record<string, string>;
  queries: string[];
}> {
  const sourceErrors: Record<string, string> = {};
  const opportunitiesCollected: OpportunityItem[] = [];
  const queries = buildCompanyNameOnlyQueries(searchName);

  try {
    const tedResults = await searchTedOpportunitiesByCompanyName(queries.TED!);
    opportunitiesCollected.push(...mapTedResultsToOpportunities(tedResults));
  } catch (exc) {
    logger.warn(`opportunity TED search failed for ${logSubject}: ${exc instanceof Error ? exc.message : String(exc)}`);
    sourceErrors[`TED:${queries.TED}`] = exc instanceof Error ? exc.message : String(exc);
  }

  try {
    const exaResults = await searchExaOpportunities(queries.Exa!);
    opportunitiesCollected.push(...(await extractOpportunitiesWithLlm(exaResults, queries.Exa!)));
  } catch (exc) {
    logger.warn(`opportunity Exa search failed for ${logSubject}: ${exc instanceof Error ? exc.message : String(exc)}`);
    sourceErrors[`Exa:${queries.Exa}`] = exc instanceof Error ? exc.message : String(exc);
  }

  try {
    const tavilyResults = await searchTavilyResults(queries.Tavily!, OPPORTUNITY_SEARCH_TIMEOUT_MS);
    opportunitiesCollected.push(...(await extractOpportunitiesWithLlm(tavilyResults, queries.Tavily!)));
  } catch (exc) {
    logSearchProviderFailure(logger, `opportunity Tavily search failed for ${logSubject}`, exc);
    if (!isProviderQuotaOrBillingError(exc)) {
      sourceErrors[`Tavily:${queries.Tavily}`] = exc instanceof Error ? exc.message : String(exc);
    }
  }

  return {
    opportunities: dedupeOpportunities(opportunitiesCollected),
    sourceErrors,
    queries: Object.values(queries),
  };
}

export async function findCandidateOpportunities(candidate: CandidateRow): Promise<{
  opportunities: OpportunityItem[];
  sourceErrors: Record<string, string>;
  queries: string[];
}> {
  const searchName = resolveOpportunitySearchNameForCandidate(candidate);
  try {
    return await searchOpportunitiesByName(searchName, `candidate:${candidate.id}`);
  } catch (exc) {
    logger.error(
      `candidate opportunity search failed: candidate_id=${candidate.id} ${exc instanceof Error ? exc.message : String(exc)}`,
    );
    return {
      opportunities: [],
      sourceErrors: { search: exc instanceof Error ? exc.message : String(exc) },
      queries: [],
    };
  }
}

async function searchCompanyIntelligenceSignal(opts: {
  companyName: string;
  country: string | null;
  industry: string | null;
  label: string;
  queryTerms: string;
  schema: JsonSchemaSpec;
  resultKey: string;
  fallbackValue: IntelligenceSignal;
  systemPrompt: string;
}): Promise<[IntelligenceSignal, Record<string, string>]> {
  const query = [`"${opts.companyName}"`, opts.country, opts.industry, opts.queryTerms]
    .filter(Boolean)
    .join(' ');

  const sourceErrors: Record<string, string> = {};
  const results: Array<Record<string, unknown>> = [];

  try {
    results.push(...(await searchExaOpportunities(query)));
  } catch (exc) {
    sourceErrors[`${opts.label}:exa`] = exc instanceof Error ? exc.message : String(exc);
  }

  try {
    results.push(...(await searchTavilyResults(query, OPPORTUNITY_SEARCH_TIMEOUT_MS)));
  } catch (exc) {
    logSearchProviderFailure(logger, `${opts.label}:tavily`, exc);
    if (!isProviderQuotaOrBillingError(exc)) {
      sourceErrors[`${opts.label}:tavily`] = exc instanceof Error ? exc.message : String(exc);
    }
  }

  if (!results.length) {
    return [opts.fallbackValue, sourceErrors];
  }

  const snippets = results.slice(0, 10).map((item) => ({
    title: item.title,
    url: item.sourceUrl || item.url,
    content: compactSentence(
      (item.description as string | null | undefined) || (item.content as string | null | undefined),
      260,
    ),
  }));

  try {
    const parsed = await chatJsonSchema<Record<string, unknown>>({
      system: opts.systemPrompt,
      user: JSON.stringify({
        company: { name: opts.companyName, industry: opts.industry, country: opts.country },
        results: snippets,
      }),
      schema: opts.schema,
      temperature: 0.1,
      timeout: INTELLIGENCE_EXTRACTION_TIMEOUT_MS,
      maxTokens: 2500,
    });
    const value = parsed[opts.resultKey];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return [value as IntelligenceSignal, sourceErrors];
    }
    return [opts.fallbackValue, sourceErrors];
  } catch (exc) {
    sourceErrors[`${opts.label}:llm_extract`] = exc instanceof Error ? exc.message : String(exc);
    return [opts.fallbackValue, sourceErrors];
  }
}

async function runIntelligenceSignalSearches(opts: {
  companyName: string;
  country: string | null;
  industry: string | null;
}): Promise<Record<string, unknown>> {
  const sourceErrors: Record<string, string> = {};
  const signalSpecs: Record<
    string,
    {
      queryTerms: string;
      schema: JsonSchemaSpec;
      resultKey: string;
      fallbackValue: IntelligenceSignal;
      systemPrompt: string;
    }
  > = {
    funding: {
      queryTerms: 'funding investment raised merger acquisition earnings dividend revenue financial results 2024 2025',
      schema: FUNDING_SIGNAL_SCHEMA,
      resultKey: 'funding',
      fallbackValue: { summary: '数据待补充', details: [] },
      systemPrompt:
        '你是 B2B 情报分析师。请从搜索结果中提取融资/财务动态信息。严格按 schema 输出 JSON，不要编造缺失信息。',
    },
    news: {
      queryTerms: 'latest news updates announcements partnership expansion 2024 2025',
      schema: NEWS_SIGNAL_SCHEMA,
      resultKey: 'news',
      fallbackValue: { summary: '数据待补充', highlights: [] },
      systemPrompt:
        '你是 B2B 情报分析师。请从搜索结果中提取最新新闻动态。严格按 schema 输出 JSON，不要编造缺失信息。',
    },
    competitors: {
      queryTerms: 'competitors market share comparison rivals industry landscape 2024 2025',
      schema: COMPETITORS_SIGNAL_SCHEMA,
      resultKey: 'competitors',
      fallbackValue: { summary: '数据待补充', competitors: [] },
      systemPrompt:
        '你是 B2B 情报分析师。请从搜索结果中提取竞品/市场竞争态势信息。严格按 schema 输出 JSON，不要编造缺失信息。',
    },
  };

  const results: Record<string, IntelligenceSignal> = {
    funding: { summary: '数据待补充', details: [] },
    news: { summary: '数据待补充', highlights: [] },
    competitors: { summary: '数据待补充', competitors: [] },
  };

  const labels = Object.keys(signalSpecs);
  await Promise.all(
    labels.map(async (label) => {
      const spec = signalSpecs[label]!;
      try {
        const [value, errors] = await searchCompanyIntelligenceSignal({
          companyName: opts.companyName,
          country: opts.country,
          industry: opts.industry,
          label,
          queryTerms: spec.queryTerms,
          schema: spec.schema,
          resultKey: spec.resultKey,
          fallbackValue: spec.fallbackValue,
          systemPrompt: spec.systemPrompt,
        });
        results[label] = value;
        Object.assign(sourceErrors, errors);
      } catch (exc) {
        logger.warn(`company intelligence signal failed for ${label}: ${exc instanceof Error ? exc.message : String(exc)}`);
        results[label] = spec.fallbackValue;
        sourceErrors[`${label}:worker`] = exc instanceof Error ? exc.message : String(exc);
      }
    }),
  );

  return {
    funding: results.funding,
    news: results.news,
    competitors: results.competitors,
    sourceErrors,
  };
}

export async function searchCandidateIntelligence(candidate: CandidateRow): Promise<Record<string, unknown>> {
  const profile = candidateIntelligenceProfile(candidate);
  return runIntelligenceSignalSearches({
    companyName: String(profile.name || ''),
    country: profile.country,
    industry: profile.industry,
  });
}

/** Helpers retained for dossier prerequisites / future company-level reuse. */
export function readCandidateIntelligencePayload(candidate: CandidateRow): {
  intelligence: Record<string, unknown>;
  opportunities: unknown[];
  activityScore: Record<string, unknown>;
  sourceErrors: Record<string, unknown>;
} {
  const payload = parseJson<Record<string, unknown>>(candidate.rawPayload, {});
  const intelligence =
    payload.intelligence && typeof payload.intelligence === 'object' && !Array.isArray(payload.intelligence)
      ? (payload.intelligence as Record<string, unknown>)
      : {};
  const opportunities = Array.isArray(payload.opportunities) ? payload.opportunities : [];
  const activityScore =
    payload.activityScore && typeof payload.activityScore === 'object' && !Array.isArray(payload.activityScore)
      ? (payload.activityScore as Record<string, unknown>)
      : {};
  const intelligenceMeta =
    payload.intelligenceMeta &&
    typeof payload.intelligenceMeta === 'object' &&
    !Array.isArray(payload.intelligenceMeta)
      ? (payload.intelligenceMeta as Record<string, unknown>)
      : {};
  const sourceErrors =
    intelligenceMeta.sourceErrors &&
    typeof intelligenceMeta.sourceErrors === 'object' &&
    !Array.isArray(intelligenceMeta.sourceErrors)
      ? (intelligenceMeta.sourceErrors as Record<string, unknown>)
      : {};
  return { intelligence, opportunities, activityScore, sourceErrors };
}
