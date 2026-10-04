import { Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../db/index.js';
import { parseJson } from '../common/json.js';
import { getOrCreateSettings } from './radar.repository.js';
import type { DiscoveryProfile } from './discovery-keywords.js';
import type { DiscoveryProgressCallback } from './discovery-search.js';

const logger = new Logger('RadarDiscoveryOnline');

export const ONLINE_MAX_PAIRS = 2;
export const ONLINE_CONCURRENCY = 2;
export const ONLINE_REQUEST_TIMEOUT_MS = 180_000;

export function isLeadgenServiceApiConfigured(): boolean {
  return Boolean((process.env.LEADGEN_SERVICE_API_URL || '').trim());
}

function leadgenApiUrl(): string {
  return (process.env.LEADGEN_SERVICE_API_URL || '').trim();
}

function leadgenApiKey(): string {
  return (process.env.LEADGEN_SERVICE_API_KEY || '').trim();
}

type DiscoveryRunRow = typeof schema.pyRadarDiscoveryRuns.$inferSelect;

export function buildClientContext(run: DiscoveryRunRow): Record<string, unknown> {
  const db = getDb();
  const login = db.select().from(schema.clientLoginUser).where(eq(schema.clientLoginUser.id, 1)).get();
  const licenseRow = db.select().from(schema.clientLicense).where(eq(schema.clientLicense.id, 1)).get();
  const radarSettings = getOrCreateSettings(run.profileKey || 'default');

  const context: Record<string, unknown> = {
    clientApp: 'vertax-local',
    authenticated: Boolean(login),
    discoveryRunId: run.id,
    triggerSource: run.triggerSource || 'scheduler',
    monthlyLeadsRemaining: radarSettings.monthlyLeadsRemaining ?? -1,
  };
  const clientVersion = (
    process.env.VERTAX_APP_VERSION ||
    process.env.npm_package_version ||
    ''
  ).trim();
  if (clientVersion) context.clientVersion = clientVersion;

  if (login) {
    context.userId = login.userId;
    context.userName = login.name || '';
    context.userEmail = login.email || '';
    context.userPhone = login.phone || '';
    context.userCompany = login.company || '';
  } else {
    context.userId = '';
    context.userName = '';
    context.userEmail = '';
    context.userPhone = '';
    context.userCompany = '';
  }

  if (licenseRow && String(licenseRow.status || '') === 'active') {
    context.licenseCustomerName = licenseRow.customerName || '';
    const code = String(licenseRow.code || '').trim();
    context.licenseCode = code;
    context.licenseCodePrefix = code.slice(0, 8);
    context.licenseExpiresAt = licenseRow.expiresAt || '';
  } else {
    context.licenseCustomerName = '';
    context.licenseCode = '';
    context.licenseCodePrefix = '';
    context.licenseExpiresAt = '';
  }
  return context;
}

function candidateDedupeKey(candidate: Record<string, unknown>): string {
  const website = String(candidate.website || '')
    .trim()
    .toLowerCase();
  const name = String(candidate.displayName || candidate.name || '')
    .trim()
    .toLowerCase();
  if (website) return `web:${website}`;
  return `name:${name}`;
}

async function publicScan(opts: {
  apiUrl: string;
  apiKey: string;
  keyword: string;
  country: string;
  clientContext: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (opts.apiKey) {
    headers.Authorization = `Bearer ${opts.apiKey}`;
    headers['X-Api-Key'] = opts.apiKey;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ONLINE_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(opts.apiUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        keyword: opts.keyword,
        country: opts.country,
        clientContext: opts.clientContext,
      }),
      signal: controller.signal,
    });
    let payload: unknown;
    try {
      payload = await response.json();
    } catch (exc) {
      throw new Error(`online scan invalid JSON (HTTP ${response.status}): ${String(exc)}`);
    }
    if (response.status >= 400) {
      const error =
        payload && typeof payload === 'object' && 'error' in payload
          ? (payload as Record<string, unknown>).error
          : payload;
      throw new Error(`online scan failed HTTP ${response.status}: ${String(error)}`);
    }
    if (!payload || typeof payload !== 'object' || !(payload as Record<string, unknown>).success) {
      const error =
        payload && typeof payload === 'object' && 'error' in payload
          ? (payload as Record<string, unknown>).error
          : payload;
      throw new Error(`online scan unsuccessful: ${String(error)}`);
    }
    const data = (payload as Record<string, unknown>).data;
    if (!data || typeof data !== 'object') throw new Error('online scan missing data');
    return data as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}

export function mapOnlineCandidate(candidate: Record<string, unknown>): Record<string, unknown> | null {
  if (!candidate || typeof candidate !== 'object') return null;

  const tierRaw = String(candidate.qualificationTier || '')
    .trim()
    .toLowerCase();
  let tier: string;
  if (tierRaw === 'qualified') tier = 'A';
  else if (tierRaw === 'review') tier = 'B';
  else return null;

  const name = String(candidate.displayName || candidate.name || '').trim();
  if (!name) return null;

  const matchExplain =
    candidate.matchExplain && typeof candidate.matchExplain === 'object'
      ? (candidate.matchExplain as Record<string, unknown>)
      : {};
  let reasons = Array.isArray(matchExplain.reasons) ? matchExplain.reasons : [];
  if (!reasons.length) {
    const qual = candidate.qualificationReasons;
    reasons = Array.isArray(qual) ? qual : [];
  }
  const matchReasons = reasons.map((item) => String(item).trim()).filter(Boolean);

  const rawData =
    candidate.rawData && typeof candidate.rawData === 'object'
      ? (candidate.rawData as Record<string, unknown>)
      : {};
  const source =
    String(rawData.source || '').trim() ||
    String(matchExplain.channel || '').trim() ||
    'online';

  const website = String(candidate.website || '').trim() || null;
  const description = String(candidate.description || '').trim() || null;
  const email = String(candidate.email || '').trim() || null;

  const dataGaps: string[] = [];
  if (!email) dataGaps.push('email');
  if (!website) dataGaps.push('website');
  if (!description) dataGaps.push('description');

  const approachAngle = source ? `Via ${source}` : '';

  let confidence: number | null = null;
  const matchScore = candidate.matchScore;
  if (typeof matchScore === 'number') confidence = matchScore;

  return {
    name,
    website: website || '',
    country: String(candidate.country || '').trim(),
    city: String(candidate.city || '').trim(),
    industry: String(candidate.industry || '').trim(),
    description: description || '',
    tier,
    matchReasons,
    approachAngle,
    dataGaps,
    source,
    sourceUrl: String(candidate.sourceUrl || '').trim(),
    confidence,
    address: String(candidate.address || '').trim() || null,
    emails: email ? [email] : [],
    phones: candidate.phone ? [String(candidate.phone).trim()] : [],
    raw_online: candidate,
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;
  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const i = nextIndex++;
      results[i] = await fn(items[i]!, i);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export async function runOnlineDiscovery(opts: {
  profile: DiscoveryProfile;
  run: DiscoveryRunRow;
  keywordPool: string[];
  regions: string[];
  keywordMeta: Record<string, unknown>;
  progressCallback?: DiscoveryProgressCallback;
  startedAt?: number;
}): Promise<[Array<Record<string, unknown>>, Record<string, unknown>]> {
  if (!isLeadgenServiceApiConfigured()) {
    throw new Error('线上获客 API 未配置：请在环境变量中设置 LEADGEN_SERVICE_API_URL 与 LEADGEN_SERVICE_API_KEY');
  }

  const apiUrl = leadgenApiUrl();
  const apiKey = leadgenApiKey();
  const clientContext = buildClientContext(opts.run);

  let keywords = opts.keywordPool.map((item) => String(item).trim()).filter(Boolean);
  if (!keywords.length) throw new Error('线上获客：关键词池为空');

  keywords = keywords.slice(0, ONLINE_MAX_PAIRS);
  const regionCodes = opts.regions.map((item) => String(item).trim().toUpperCase()).filter(Boolean);
  const pairs: Array<[string, string]> = [];
  for (let index = 0; index < keywords.length; index++) {
    const keyword = keywords[index]!;
    const country =
      index < regionCodes.length ? regionCodes[index]! : regionCodes[0] || 'US';
    pairs.push([keyword, country]);
  }

  const selectedCountries = pairs.map(([, country]) => country);
  const stats: Record<string, unknown> = {
    provider: 'online',
    sourceCounts: {} as Record<string, number>,
    sourceErrors: {} as Record<string, string>,
    timings: { queries: [] as unknown[] },
    onlineCalls: [] as unknown[],
    keywordMeta: opts.keywordMeta,
    keywordPool: opts.keywordMeta.keywordPool ?? keywords,
    selectedKeywords: pairs.map(([kw]) => kw),
    selectedCountries,
    selectedCountry: selectedCountries[0] ?? null,
    selectedPairs: pairs.map(([keyword, country]) => ({ keyword, country })),
    clientContext: {
      authenticated: clientContext.authenticated,
      userId: clientContext.userId,
      discoveryRunId: clientContext.discoveryRunId,
      triggerSource: clientContext.triggerSource,
    },
  };

  opts.progressCallback?.(stats, {
    stage: 'online_scanning',
    message: `正在调用线上获客 API（${pairs.length} 组关键词×国家）`,
    totalQueries: pairs.length,
  });

  const merged: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();

  const results = await mapWithConcurrency(pairs, ONLINE_CONCURRENCY, async ([keyword, country], index) => {
    const callStarted = performance.now();
    try {
      const data = await publicScan({ apiUrl, apiKey, keyword, country, clientContext });
      const candidates = Array.isArray(data.candidates) ? data.candidates : [];
      return {
        ok: true,
        index: index + 1,
        keyword,
        country,
        runId: data.runId,
        candidates,
        totalQualified: data.totalQualified,
        totalReview: data.totalReview,
        elapsedSeconds: Math.round(((performance.now() - callStarted) / 1000) * 1000) / 1000,
      };
    } catch (exc) {
      const msg = exc instanceof Error ? exc.message : String(exc);
      logger.warn(`online public scan failed: keyword=${keyword} country=${country} error=${msg}`);
      return {
        ok: false,
        index: index + 1,
        keyword,
        country,
        error: msg,
        candidates: [] as unknown[],
        elapsedSeconds: Math.round(((performance.now() - callStarted) / 1000) * 1000) / 1000,
      };
    }
  });

  for (const result of results.sort((a, b) => Number(a.index) - Number(b.index))) {
    (stats.onlineCalls as unknown[]).push({
      keyword: result.keyword,
      country: result.country,
      ok: result.ok,
      runId: result.runId,
      candidateCount: (result.candidates as unknown[]).length,
      totalQualified: result.totalQualified,
      totalReview: result.totalReview,
      error: result.error,
      elapsedSeconds: result.elapsedSeconds,
    });
    (stats.timings as { queries: unknown[] }).queries.push({
      query: `${result.keyword} @ ${result.country}`,
      source: 'online',
      seconds: result.elapsedSeconds,
      ok: result.ok,
    });

    opts.progressCallback?.(stats, {
      stage: 'online_scanning',
      message: result.ok
        ? `线上扫描完成 ${result.keyword} / ${result.country}`
        : `线上扫描失败 ${result.keyword} / ${result.country}`,
      queryIndex: result.index,
      totalQueries: pairs.length,
      query: `${result.keyword} @ ${result.country}`,
      source: 'online',
    });

    if (!result.ok) {
      const key = `${result.keyword}@${result.country}`;
      (stats.sourceErrors as Record<string, string>)[key] = result.error || 'unknown error';
      continue;
    }

    for (const candidate of result.candidates as unknown[]) {
      if (!candidate || typeof candidate !== 'object') continue;
      const record = candidate as Record<string, unknown>;
      const dedupeKey = candidateDedupeKey(record);
      if (!dedupeKey || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const mapped = mapOnlineCandidate(record);
      if (!mapped) continue;
      const source = String(mapped.source || 'online');
      (stats.sourceCounts as Record<string, number>)[source] =
        ((stats.sourceCounts as Record<string, number>)[source] || 0) + 1;
      merged.push(mapped);
    }
  }

  if (opts.startedAt != null) {
    (stats.timings as Record<string, number>).onlineSeconds =
      Math.round(((performance.now() - opts.startedAt) / 1000) * 1000) / 1000;
  }

  const anyOk = (stats.onlineCalls as Array<{ ok?: boolean }>).some((c) => c.ok);
  if (!merged.length && Object.keys(stats.sourceErrors as object).length && !anyOk) {
    const firstError = Object.values(stats.sourceErrors as Record<string, string>)[0] || 'online discovery failed';
    throw new Error(String(firstError));
  }

  return [merged, stats];
}

/** Load profile row as DiscoveryProfile (for tests / direct DB). */
export function loadDiscoveryProfileFromDb(profileKey = 'default'): DiscoveryProfile | null {
  const row = getDb()
    .select()
    .from(schema.companyProfile)
    .where(eq(schema.companyProfile.profileKey, profileKey))
    .get();
  if (!row) return null;
  return {
    companyName: row.companyName || '',
    companyIntro: row.companyIntro || '',
    coreProducts: parseJson(row.coreProducts, []),
    techAdvantages: parseJson(row.techAdvantages, []),
    scenarios: parseJson(row.scenarios, []),
    targetIndustries: parseJson(row.targetIndustries, []),
    targetRegions: parseJson(row.targetRegions, []),
    buyerPersonas: parseJson(row.buyerPersonas, []),
    painPoints: parseJson(row.painPoints, []),
    buyingTriggers: parseJson(row.buyingTriggers, []),
  };
}
