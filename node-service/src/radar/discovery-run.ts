import { Logger } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { nowIso, parseJson } from '../common/json.js';
import { getDb, schema } from '../db/index.js';
import {
  LOCAL_QUERIES_PER_RUN,
  ONLINE_KEYWORDS_PER_RUN,
  generateDiscoveryKeywords,
  sampleDiscoveryCountries,
  selectKeywordsForRun,
  type DiscoveryProfile,
} from './discovery-keywords.js';
import { extractCandidatesWithLlm, RadarServiceError } from './discovery-extract.js';
import { runOnlineDiscovery } from './discovery-online.js';
import { runDiscoverySearches } from './discovery-search.js';
import * as repo from './radar.repository.js';

const logger = new Logger('RadarDiscoveryRun');

export const PROVIDER_ONLINE = 'online';
export const PROVIDER_LOCAL = 'local';

export function normalizeDiscoveryProvider(value: string | null | undefined): string {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  if (raw === PROVIDER_ONLINE) return PROVIDER_ONLINE;
  return PROVIDER_LOCAL;
}

function buildDiscoveryProgress(opts: {
  stage: string;
  message: string;
  startedAt: number;
  queryIndex?: number;
  totalQueries?: number;
  query?: string;
  source?: string;
}): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    stage: opts.stage,
    message: opts.message,
    elapsedSeconds: Math.round(((performance.now() - opts.startedAt) / 1000) * 1000) / 1000,
    updatedAt: nowIso(),
  };
  if (opts.queryIndex != null) payload.queryIndex = opts.queryIndex;
  if (opts.totalQueries != null) payload.totalQueries = opts.totalQueries;
  if (opts.query) payload.query = opts.query;
  if (opts.source) payload.source = opts.source;
  return payload;
}

function profileFromFields(input: {
  companyName?: string | null;
  companyIntro?: string | null;
  coreProducts?: unknown;
  techAdvantages?: unknown;
  scenarios?: unknown;
  targetIndustries?: unknown;
  targetRegions?: unknown;
  buyerPersonas?: unknown;
  painPoints?: unknown;
  buyingTriggers?: unknown;
}): DiscoveryProfile {
  return {
    companyName: input.companyName || '',
    companyIntro: input.companyIntro || '',
    coreProducts: Array.isArray(input.coreProducts) ? input.coreProducts : parseJson(String(input.coreProducts ?? '[]'), []),
    techAdvantages: Array.isArray(input.techAdvantages)
      ? input.techAdvantages
      : parseJson(String(input.techAdvantages ?? '[]'), []),
    scenarios: Array.isArray(input.scenarios) ? input.scenarios : parseJson(String(input.scenarios ?? '[]'), []),
    targetIndustries: Array.isArray(input.targetIndustries)
      ? input.targetIndustries
      : parseJson(String(input.targetIndustries ?? '[]'), []),
    targetRegions: Array.isArray(input.targetRegions)
      ? input.targetRegions
      : parseJson(String(input.targetRegions ?? '[]'), []),
    buyerPersonas: Array.isArray(input.buyerPersonas)
      ? input.buyerPersonas
      : parseJson(String(input.buyerPersonas ?? '[]'), []),
    painPoints: Array.isArray(input.painPoints) ? input.painPoints : parseJson(String(input.painPoints ?? '[]'), []),
    buyingTriggers: Array.isArray(input.buyingTriggers)
      ? input.buyingTriggers
      : parseJson(String(input.buyingTriggers ?? '[]'), []),
  };
}

function profileIsEmpty(profile: DiscoveryProfile): boolean {
  const hasName = Boolean(String(profile.companyName || '').trim());
  const hasIntro = Boolean(String(profile.companyIntro || '').trim());
  const products = profile.coreProducts;
  const hasProducts = Array.isArray(products) && products.length > 0;
  return !hasName && !hasIntro && !hasProducts;
}

export function getDiscoveryProfile(profileKey = 'default'): DiscoveryProfile | null {
  const db = getDb();
  const row = db
    .select()
    .from(schema.companyProfile)
    .where(eq(schema.companyProfile.profileKey, profileKey))
    .get();
  if (!row) return null;

  let profile = profileFromFields({
    companyName: row.companyName,
    companyIntro: row.companyIntro,
    coreProducts: row.coreProducts,
    techAdvantages: row.techAdvantages,
    scenarios: row.scenarios,
    targetIndustries: row.targetIndustries,
    targetRegions: row.targetRegions,
    buyerPersonas: row.buyerPersonas,
    painPoints: row.painPoints,
    buyingTriggers: row.buyingTriggers,
  });

  // 当前行被空 stub 冲掉时，回退最新有内容的版本（与 UI 版本列表一致）
  if (profileIsEmpty(profile)) {
    const versions = db
      .select()
      .from(schema.companyProfileVersions)
      .where(eq(schema.companyProfileVersions.profileId, row.id))
      .orderBy(desc(schema.companyProfileVersions.updatedAt))
      .all();
    for (const version of versions) {
      const content = parseJson<Record<string, unknown>>(version.content, {});
      const fromVersion = profileFromFields({
        companyName: typeof content.companyName === 'string' ? content.companyName : '',
        companyIntro: typeof content.companyIntro === 'string' ? content.companyIntro : '',
        coreProducts: content.coreProducts,
        techAdvantages: content.techAdvantages,
        scenarios: content.scenarios,
        targetIndustries: content.targetIndustries,
        targetRegions: content.targetRegions,
        buyerPersonas: content.buyerPersonas,
        painPoints: content.painPoints,
        buyingTriggers: content.buyingTriggers,
      });
      if (!profileIsEmpty(fromVersion)) {
        profile = fromVersion;
        break;
      }
    }
  }
  return profile;
}

export async function executeDiscoveryRun(opts: {
  runId: string;
  lockToken: string;
  profileKey?: string;
}): Promise<Record<string, unknown>> {
  const profileKey = opts.profileKey || 'default';
  const startedAt = performance.now();
  let currentStats: Record<string, unknown> = {};
  let run: typeof schema.pyRadarDiscoveryRuns.$inferSelect | null = null;
  let settings: typeof schema.pyRadarDiscoverySettings.$inferSelect | null = null;

  const persistProgress = (
    stats: Record<string, unknown>,
    patch: {
      stage: string;
      message: string;
      queryIndex?: number;
      totalQueries?: number;
      query?: string;
      source?: string;
    },
  ) => {
    stats.progress = buildDiscoveryProgress({ ...patch, startedAt });
    currentStats = stats;
    if (run) repo.markDiscoveryRun(run.id, { status: 'running', stats });
  };

  try {
    run = repo.getDiscoveryRun(opts.runId);
    if (!run) throw new RadarServiceError('discovery run not found');

    settings = repo.getOrCreateSettings(profileKey);
    if (settings.discoveryLockToken !== opts.lockToken) {
      throw new RadarServiceError('discovery lock lost');
    }

    const profile = getDiscoveryProfile(profileKey);
    if (!profile) throw new RadarServiceError('company profile not found');
    if (profileIsEmpty(profile)) throw new RadarServiceError('company profile is empty');

    currentStats = {
      sourceCounts: { exa: 0, tavily: 0 },
      sourceErrors: {},
      timings: { queries: [] },
    };
    persistProgress(currentStats, { stage: 'starting', message: '正在准备发现任务' });

    let provider = normalizeDiscoveryProvider(settings.discoveryProvider);
    const rawProvider = String(settings.discoveryProvider || '').trim().toLowerCase();
    if (provider !== rawProvider && rawProvider) {
      logger.warn(`unknown discovery_provider=${settings.discoveryProvider}, falling back to local`);
    }

    const [keywordPool, keywordMeta] = await generateDiscoveryKeywords(profile, opts.runId);

    let extractedCandidates: Array<Record<string, unknown>>;

    if (provider === PROVIDER_ONLINE) {
      const selectedKeywords = selectKeywordsForRun(
        keywordPool,
        `${opts.runId}:online`,
        ONLINE_KEYWORDS_PER_RUN,
      );
      const selectedCountries = sampleDiscoveryCountries(
        profile,
        `${opts.runId}:online:countries`,
        selectedKeywords.length,
      );
      const [onlineCandidates, searchStats] = await runOnlineDiscovery({
        profile,
        run,
        keywordPool: selectedKeywords,
        regions: selectedCountries,
        keywordMeta: {
          ...keywordMeta,
          keywordPool,
          selectedKeywords,
          selectedCountries,
        },
        progressCallback: persistProgress,
        startedAt,
      });
      currentStats = searchStats;
      extractedCandidates = onlineCandidates;
      persistProgress(
        currentStats,
        stageMessage('extracting', `线上扫描完成，准备入库（共 ${extractedCandidates.length} 家公司）`),
      );
    } else {
      const selectedKeywords = selectKeywordsForRun(
        keywordPool,
        `${opts.runId}:local`,
        LOCAL_QUERIES_PER_RUN,
      );
      const selectedCountries = sampleDiscoveryCountries(
        profile,
        `${opts.runId}:local:countries`,
        selectedKeywords.length,
      );
      const [searchResults, searchStats] = await runDiscoverySearches({
        keywords: selectedKeywords,
        countries: selectedCountries,
        keywordMeta: {
          ...keywordMeta,
          keywordPool,
          selectedKeywords,
          selectedCountries,
        },
        progressCallback: persistProgress,
        startedAt,
      });
      currentStats = { ...searchStats, provider: 'local' };
      persistProgress(
        currentStats,
        stageMessage('extracting', `搜索完成，准备提取候选公司（共 ${searchResults.length} 条结果）`),
      );

      const llmStartedAt = performance.now();
      extractedCandidates = await extractCandidatesWithLlm(profile, searchResults as Array<Record<string, unknown>>);
      const llmSeconds = Math.round(((performance.now() - llmStartedAt) / 1000) * 1000) / 1000;
      (currentStats.timings as Record<string, number>).llmSeconds = llmSeconds;
      logger.log(
        `radar discovery llm extraction finished: run_id=${opts.runId} elapsed=${llmSeconds}s candidates=${extractedCandidates.length}`,
      );
    }

    let inserted = 0;
    let duplicates = 0;
    const insertedCompanies: string[] = [];
    const duplicateCompanies: string[] = [];
    for (const payload of extractedCandidates) {
      const { candidate, created } = repo.upsertCandidateFromDiscovery(payload);
      if (created) {
        inserted += 1;
        insertedCompanies.push(candidate.companyName);
      } else {
        duplicates += 1;
        duplicateCompanies.push(candidate.companyName);
      }
    }

    const stats: Record<string, unknown> = {
      ...currentStats,
      provider,
      extractedCandidates: extractedCandidates.length,
      inserted,
      duplicates,
      insertedCompanies,
      duplicateCompanies,
    };

    const quotaResult = repo.deductMonthlyLeads(inserted, profileKey);
    if (!quotaResult.unlimited) {
      stats.quotaDeducted = quotaResult.quotaDeducted;
      stats.quotaRemainingAfter = quotaResult.quotaRemainingAfter;
    }
    (stats.timings as Record<string, number>).totalSeconds =
      Math.round(((performance.now() - startedAt) / 1000) * 1000) / 1000;
    stats.progress = buildDiscoveryProgress({
      stage: 'completed',
      message: '发现任务已完成',
      startedAt,
    });

    repo.markDiscoveryRun(run.id, { status: 'completed', stats });
    repo.releaseDiscoveryLock(settings.id, { error: null });
    logger.log(
      `radar discovery run completed: run_id=${opts.runId} total=${(stats.timings as Record<string, number>).totalSeconds}s inserted=${inserted} duplicates=${duplicates}`,
    );
    return stats;
  } catch (exc) {
    logger.error(`radar discovery run failed: run_id=${opts.runId}`, exc instanceof Error ? exc.stack : String(exc));
    const failedStats = currentStats?.sourceCounts
      ? currentStats
      : {
          sourceCounts: { exa: 0, tavily: 0 },
          sourceErrors: {},
          timings: { queries: [] },
        };
    (failedStats.timings as Record<string, number>).totalSeconds =
      Math.round(((performance.now() - startedAt) / 1000) * 1000) / 1000;
    failedStats.progress = buildDiscoveryProgress({
      stage: 'failed',
      message: `发现任务失败：${exc instanceof Error ? exc.message : String(exc)}`,
      startedAt,
    });
    if (run) {
      repo.markDiscoveryRun(run.id, {
        status: 'failed',
        error: exc instanceof Error ? exc.message : String(exc),
        stats: failedStats,
      });
    }
    if (settings) {
      repo.releaseDiscoveryLock(settings.id, {
        error: exc instanceof Error ? exc.message : String(exc),
      });
    }
    throw exc;
  }
}

function stageMessage(stage: string, message: string) {
  return { stage, message };
}
