import { parseJson } from '../common/json.js';
import type { schema } from '../db/index.js';
import { resolveCandidateTier } from './radar.constants.js';

type CandidateRow = typeof schema.pyRadarCandidates.$inferSelect;
type DiscoveryRunRow = typeof schema.pyRadarDiscoveryRuns.$inferSelect;
type EnrichmentRunRow = typeof schema.pyRadarEnrichmentRuns.$inferSelect;

export function serializeCandidate(row: CandidateRow) {
  const matchReasons = parseJson<string[]>(row.matchReasons, []);
  const dataGaps = parseJson<string[]>(row.dataGaps, []);
  const emails = parseJson<string[]>(row.emails, []);
  const phones = parseJson<string[]>(row.phones, []);
  const effectiveTier = resolveCandidateTier(row.tier);
  return {
    id: String(row.id),
    companyName: row.companyName,
    companyNameZh: row.companyNameZh ?? row.companyName,
    companyNameEn: row.companyNameEn ?? row.companyName,
    status: row.status,
    website: row.website,
    country: row.country,
    countryIso: row.countryIso,
    countryDisplayName: row.countryDisplayName ?? row.country,
    city: row.city,
    cityNormalized: row.cityNormalized ?? row.city,
    address: row.address,
    industry: row.industry,
    description: row.description,
    confidence: row.confidence,
    tier: effectiveTier,
    source: row.source,
    sourceUrl: row.sourceUrl,
    matchReasons,
    approachAngle: row.approachAngle,
    dataGaps,
    emails,
    phones,
    reviewNote: row.reviewNote,
    excludedReason: row.excludedReason,
    importedToType: row.importedToType,
    importedToId: row.importedToId,
    importedAt: row.importedAt,
    importedBy: row.importedBy,
    enrichmentStatus: row.enrichmentStatus,
    enrichmentError: row.enrichmentError,
    lastEnrichedAt: row.lastEnrichedAt,
    lastDiscoveredAt: row.lastDiscoveredAt,
    updatedAt: row.updatedAt,
    createdAt: row.createdAt,
  };
}

export function serializeCandidateDetail(row: CandidateRow) {
  const payload = serializeCandidate(row);
  const rawPayload = parseJson<Record<string, unknown>>(row.rawPayload, {});
  const intelligence =
    rawPayload.intelligence && typeof rawPayload.intelligence === 'object'
      ? (rawPayload.intelligence as Record<string, unknown>)
      : {};
  const funding =
    intelligence.funding && typeof intelligence.funding === 'object'
      ? (intelligence.funding as Record<string, unknown>)
      : {};
  const news =
    intelligence.news && typeof intelligence.news === 'object'
      ? (intelligence.news as Record<string, unknown>)
      : {};
  const competitors =
    intelligence.competitors && typeof intelligence.competitors === 'object'
      ? (intelligence.competitors as Record<string, unknown>)
      : {};
  const opportunities = Array.isArray(rawPayload.opportunities) ? rawPayload.opportunities : [];
  return {
    ...payload,
    opportunities,
    intelligence: {
      fundingSummary: funding.summary ?? null,
      newsSummary: news.summary ?? null,
      competitorsSummary: competitors.summary ?? null,
    },
  };
}

export function serializeDiscoveryRun(row: DiscoveryRunRow) {
  return {
    id: String(row.id),
    profileKey: row.profileKey,
    triggerSource: row.triggerSource,
    status: row.status,
    taskId: row.taskId,
    querySnapshot: parseJson(row.querySnapshot, {}),
    stats: parseJson(row.stats, {}),
    errorMessage: row.errorMessage,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    createdAt: row.createdAt,
  };
}

export function serializeEnrichmentRun(row: EnrichmentRunRow) {
  return {
    id: String(row.id),
    candidateId: String(row.candidateId),
    candidateName: row.candidateCompanyName,
    candidateNameZh: row.candidateCompanyNameZh,
    candidateNameEn: row.candidateCompanyNameEn,
    candidateCountryIso: row.candidateCountryIso,
    candidateCountryDisplayName: row.candidateCountryDisplayName,
    candidateCityNormalized: row.candidateCityNormalized,
    triggerSource: row.triggerSource,
    mode: row.mode,
    status: row.status,
    taskId: row.taskId,
    stats: parseJson(row.stats, {}),
    errorMessage: row.errorMessage,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    createdAt: row.createdAt,
  };
}
