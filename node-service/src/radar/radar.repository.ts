import { desc, eq, inArray, or } from 'drizzle-orm';
import { getDb, getSqlite, schema } from '../db/index.js';
import { candidateIdLookupKeys, newId32, normalizeCandidateId } from '../common/ids.js';
import { formatAppIso, nowIso, parseAppDate, parseJson, toJson } from '../common/json.js';
import { isDiscoveryEnabled, setDiscoveryEnabled } from '../common/task-guard.js';
import {
  buildCandidateIdentity,
  getCandidateEffectiveCountryIso,
} from './candidate-identity.js';
import {
  DISCOVERY_LOCK_TTL_MINUTES,
  DISCOVERY_STATUSES,
  ENRICHMENT_LOCK_TTL_MINUTES,
  resolveCandidateTier,
  UNLIMITED_LEADS,
} from './radar.constants.js';

export { resolveCandidateTier };

type CandidateRow = typeof schema.pyRadarCandidates.$inferSelect;

function tierSql(alias = ''): string {
  const col = alias ? `${alias}.tier` : 'tier';
  return `CASE WHEN UPPER(COALESCE(${col}, '')) IN ('A','B','C') THEN UPPER(COALESCE(${col}, '')) ELSE 'C' END`;
}

export function getOrCreateSettings(profileKey = 'default') {
  const db = getDb();
  let row = db
    .select()
    .from(schema.pyRadarDiscoverySettings)
    .where(eq(schema.pyRadarDiscoverySettings.profileKey, profileKey))
    .get();
  if (row) return row;
  const now = nowIso();
  const id = newId32();
  db.insert(schema.pyRadarDiscoverySettings)
    .values({
      id,
      profileKey,
      discoveryIntervalMinutes: 30,
      enrichmentIntervalMinutes: 1,
      monthlyLeadsRemaining: UNLIMITED_LEADS,
      discoveryProvider: 'local',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  row = db
    .select()
    .from(schema.pyRadarDiscoverySettings)
    .where(eq(schema.pyRadarDiscoverySettings.profileKey, profileKey))
    .get()!;
  return row;
}

export function licenseMonthlyLimit(): number {
  const row = getDb().select().from(schema.clientLicense).where(eq(schema.clientLicense.id, 1)).get();
  if (!row) return UNLIMITED_LEADS;
  const limit = row.monthlyLeadsLimit;
  if (limit == null || limit === UNLIMITED_LEADS || limit < 1) return UNLIMITED_LEADS;
  return limit;
}

export function quotaWorkspaceFields(settings: typeof schema.pyRadarDiscoverySettings.$inferSelect) {
  const limit = licenseMonthlyLimit();
  const remaining = settings.monthlyLeadsRemaining ?? UNLIMITED_LEADS;
  const unlimited = remaining === UNLIMITED_LEADS || limit === UNLIMITED_LEADS;
  return {
    monthlyLeadsLimit: limit,
    monthlyLeadsRemaining: remaining,
    monthlyLeadsUnlimited: unlimited,
  };
}

export function quotaBlocksDiscovery(profileKey = 'default'): boolean {
  const settings = getOrCreateSettings(profileKey);
  const remaining = settings.monthlyLeadsRemaining ?? UNLIMITED_LEADS;
  if (remaining === UNLIMITED_LEADS) return false;
  return remaining <= 0;
}

function candidateFilterClauses(status?: string | null, search?: string | null, tier?: string | null) {
  const parts: string[] = [];
  const params: unknown[] = [];
  if (status) {
    parts.push('status = ?');
    params.push(status);
  }
  if (search?.trim()) {
    const needle = `%${search.trim()}%`;
    parts.push('(company_name LIKE ? OR website LIKE ? OR industry LIKE ?)');
    params.push(needle, needle, needle);
  }
  if (tier) {
    const t = tier.trim().toUpperCase();
    if (t === 'A' || t === 'B' || t === 'C') {
      parts.push(`${tierSql()} = ?`);
      params.push(t);
    }
  }
  const where = parts.length ? `WHERE ${parts.join(' AND ')}` : '';
  return { where, params };
}

export function countCandidates(filters: { status?: string; search?: string; tier?: string }) {
  const { where, params } = candidateFilterClauses(filters.status, filters.search, filters.tier);
  const row = getSqlite().prepare(`SELECT COUNT(*) AS c FROM py_radar_candidates ${where}`).get(...params) as {
    c: number;
  };
  return Number(row?.c || 0);
}

export function countCandidatesByStatus(filters: { search?: string; tier?: string } = {}) {
  const { where, params } = candidateFilterClauses(undefined, filters.search, filters.tier);
  const rows = getSqlite()
    .prepare(`SELECT status, COUNT(*) AS c FROM py_radar_candidates ${where} GROUP BY status`)
    .all(...params) as Array<{ status: string; c: number }>;
  const counts: Record<string, number> = {};
  for (const s of DISCOVERY_STATUSES) counts[s] = 0;
  for (const r of rows) counts[r.status] = Number(r.c);
  counts.total = DISCOVERY_STATUSES.reduce((sum, key) => sum + (counts[key] ?? 0), 0);
  return counts;
}

export function listCandidates(filters: {
  status?: string;
  search?: string;
  tier?: string;
  limit: number;
  offset: number;
}) {
  const { where, params } = candidateFilterClauses(filters.status, filters.search, filters.tier);
  const rows = getSqlite()
    .prepare(
      `SELECT * FROM py_radar_candidates ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, filters.limit, filters.offset) as Array<Record<string, unknown>>;
  return rows.map(mapCandidateRaw);
}

function mapCandidateRaw(raw: Record<string, unknown>): CandidateRow {
  return {
    id: String(raw.id),
    candidateHash: String(raw.candidate_hash),
    companyName: String(raw.company_name),
    companyNameZh: raw.company_name_zh as string | null,
    companyNameEn: raw.company_name_en as string | null,
    normalizedName: String(raw.normalized_name),
    nameIdentityKey: raw.name_identity_key as string | null,
    status: String(raw.status),
    importedToType: raw.imported_to_type as string | null,
    importedToId: raw.imported_to_id as string | null,
    importedAt: raw.imported_at as string | null,
    importedBy: raw.imported_by as string | null,
    reviewNote: raw.review_note as string | null,
    excludedReason: raw.excluded_reason as string | null,
    companyNameEditable: raw.company_name_editable as string | null,
    website: raw.website as string | null,
    rootDomain: raw.root_domain as string | null,
    source: raw.source as string | null,
    sourceUrl: raw.source_url as string | null,
    country: raw.country as string | null,
    countryIso: raw.country_iso as string | null,
    countryDisplayName: raw.country_display_name as string | null,
    city: raw.city as string | null,
    cityNormalized: raw.city_normalized as string | null,
    address: raw.address as string | null,
    industry: raw.industry as string | null,
    description: raw.description as string | null,
    confidence: raw.confidence as number | null,
    tier: raw.tier as string | null,
    matchReasons: String(raw.match_reasons ?? '[]'),
    dataGaps: String(raw.data_gaps ?? '[]'),
    emails: String(raw.emails ?? '[]'),
    phones: String(raw.phones ?? '[]'),
    approachAngle: raw.approach_angle as string | null,
    rawPayload: String(raw.raw_payload ?? '{}'),
    enrichmentStatus: String(raw.enrichment_status ?? 'pending'),
    enrichmentError: raw.enrichment_error as string | null,
    enrichmentLockToken: raw.enrichment_lock_token as string | null,
    enrichmentLockedAt: raw.enrichment_locked_at as string | null,
    lastEnrichedAt: raw.last_enriched_at as string | null,
    lastDiscoveredAt: raw.last_discovered_at as string | null,
    normalizedAt: raw.normalized_at as string | null,
    reviewUpdatedAt: raw.review_updated_at as string | null,
    createdAt: raw.created_at as string | null,
    updatedAt: raw.updated_at as string | null,
  };
}

export function getCandidate(candidateId: string): CandidateRow | null {
  const keys = candidateIdLookupKeys(candidateId);
  if (!keys.length) return null;
  // Prefer exact DB form: migrated PG UUIDs keep hyphens; Nest writes 32-hex.
  for (const id of keys) {
    const row = getDb().select().from(schema.pyRadarCandidates).where(eq(schema.pyRadarCandidates.id, id)).get();
    if (row) return row;
  }
  return null;
}

export function listRecentDiscoveryRuns(limit = 10) {
  return getDb()
    .select()
    .from(schema.pyRadarDiscoveryRuns)
    .orderBy(desc(schema.pyRadarDiscoveryRuns.createdAt))
    .limit(limit)
    .all();
}

export function listRecentEnrichmentRuns(limit = 20) {
  return getDb()
    .select()
    .from(schema.pyRadarEnrichmentRuns)
    .orderBy(desc(schema.pyRadarEnrichmentRuns.createdAt))
    .limit(limit)
    .all();
}

export function createDiscoveryRun(profileKey: string, triggerSource: string, querySnapshot: Record<string, unknown>) {
  const db = getDb();
  const now = nowIso();
  const id = newId32();
  db.insert(schema.pyRadarDiscoveryRuns)
    .values({
      id,
      profileKey,
      triggerSource,
      status: 'queued',
      querySnapshot: toJson(querySnapshot),
      stats: toJson({}),
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return db.select().from(schema.pyRadarDiscoveryRuns).where(eq(schema.pyRadarDiscoveryRuns.id, id)).get()!;
}

export function markDiscoveryRun(
  runId: string,
  patch: { status: string; taskId?: string; error?: string; stats?: Record<string, unknown> },
) {
  const db = getDb();
  const row = db.select().from(schema.pyRadarDiscoveryRuns).where(eq(schema.pyRadarDiscoveryRuns.id, runId)).get();
  if (!row) return null;
  const now = nowIso();
  const next = {
    status: patch.status,
    taskId: patch.taskId ?? row.taskId,
    errorMessage: patch.error ?? row.errorMessage,
    stats: patch.stats ? toJson(patch.stats) : row.stats,
    startedAt: row.startedAt ?? (patch.status === 'running' ? now : row.startedAt),
    finishedAt: ['completed', 'failed'].includes(patch.status) ? now : row.finishedAt,
    updatedAt: now,
  };
  db.update(schema.pyRadarDiscoveryRuns).set(next).where(eq(schema.pyRadarDiscoveryRuns.id, runId)).run();
  return db.select().from(schema.pyRadarDiscoveryRuns).where(eq(schema.pyRadarDiscoveryRuns.id, runId)).get()!;
}

export function acquireDiscoveryLock(settingsId: string, token: string) {
  const db = getDb();
  const now = nowIso();
  db.update(schema.pyRadarDiscoverySettings)
    .set({
      discoveryLockToken: token,
      discoveryLockedAt: now,
      lastDiscoveryRunAt: now,
      discoveryNextRunAt: null,
      updatedAt: now,
    })
    .where(eq(schema.pyRadarDiscoverySettings.id, settingsId))
    .run();
}

export function releaseDiscoveryLock(
  settingsId: string,
  opts?: { error?: string | null },
) {
  const db = getDb();
  const now = nowIso();
  const row = db
    .select()
    .from(schema.pyRadarDiscoverySettings)
    .where(eq(schema.pyRadarDiscoverySettings.id, settingsId))
    .get();
  if (!row) return;
  const interval = row.discoveryIntervalMinutes ?? 30;
  db.update(schema.pyRadarDiscoverySettings)
    .set({
      discoveryLockToken: null,
      discoveryLockedAt: null,
      lastDiscoveryFinishedAt: now,
      lastDiscoveryError: opts?.error ?? null,
      discoveryNextRunAt: isDiscoveryEnabled()
        ? computeNextDiscoveryRunAt(interval)
        : null,
      updatedAt: now,
    })
    .where(eq(schema.pyRadarDiscoverySettings.id, settingsId))
    .run();
}

export function getDiscoveryRun(runId: string) {
  return getDb()
    .select()
    .from(schema.pyRadarDiscoveryRuns)
    .where(eq(schema.pyRadarDiscoveryRuns.id, runId))
    .get() ?? null;
}

export function findExistingCandidateForDiscovery(args: {
  candidateHash: string;
  normalizedName: string;
  nameIdentityKey: string;
  companyNameZh: string | null;
  companyNameEn: string | null;
  countryIso: string | null;
  rootDomain: string | null;
}): CandidateRow | null {
  const db = getDb();
  const byHash = db
    .select()
    .from(schema.pyRadarCandidates)
    .where(eq(schema.pyRadarCandidates.candidateHash, args.candidateHash))
    .get();
  if (byHash) return byHash;

  let nameMatches = db
    .select()
    .from(schema.pyRadarCandidates)
    .where(
      or(
        eq(schema.pyRadarCandidates.nameIdentityKey, args.nameIdentityKey),
        eq(schema.pyRadarCandidates.normalizedName, args.normalizedName),
      ),
    )
    .orderBy(desc(schema.pyRadarCandidates.updatedAt), desc(schema.pyRadarCandidates.id))
    .all();

  if (!nameMatches.length && args.companyNameZh) {
    nameMatches = db
      .select()
      .from(schema.pyRadarCandidates)
      .where(eq(schema.pyRadarCandidates.companyNameZh, args.companyNameZh))
      .orderBy(desc(schema.pyRadarCandidates.updatedAt), desc(schema.pyRadarCandidates.id))
      .all();
  }
  if (!nameMatches.length && args.companyNameEn) {
    nameMatches = db
      .select()
      .from(schema.pyRadarCandidates)
      .where(eq(schema.pyRadarCandidates.companyNameEn, args.companyNameEn))
      .orderBy(desc(schema.pyRadarCandidates.updatedAt), desc(schema.pyRadarCandidates.id))
      .all();
  }

  for (const match of nameMatches) {
    const effectiveIso = getCandidateEffectiveCountryIso(match);
    if (args.companyNameZh && match.companyNameZh === args.companyNameZh && effectiveIso === args.countryIso) {
      return match;
    }
    if (args.companyNameEn && match.companyNameEn === args.companyNameEn && effectiveIso === args.countryIso) {
      return match;
    }
    if (effectiveIso === args.countryIso) return match;
    if (args.rootDomain && match.rootDomain && match.rootDomain === args.rootDomain) {
      if (args.companyNameZh && match.companyNameZh === args.companyNameZh) return match;
      if (args.companyNameEn && match.companyNameEn === args.companyNameEn) return match;
      if (
        match.nameIdentityKey === args.nameIdentityKey ||
        match.normalizedName === args.normalizedName
      ) {
        return match;
      }
    }
  }
  if (!args.countryIso && nameMatches.length) return nameMatches[0]!;
  return null;
}

export function upsertCandidateFromDiscovery(
  payload: Record<string, unknown>,
): { candidate: CandidateRow; created: boolean } {
  const companyName = String(payload.name || payload.companyName || '').trim();
  if (!companyName) throw new Error('company name is required');

  const website = String(payload.website || '').trim() || null;
  const country = String(payload.country || '').trim() || null;
  const city = String(payload.city || '').trim() || null;
  const identity = buildCandidateIdentity(companyName, website, country, city);

  let candidate = findExistingCandidateForDiscovery({
    candidateHash: identity.candidateHash,
    normalizedName: identity.normalizedName,
    nameIdentityKey: identity.nameIdentityKey,
    companyNameZh: identity.companyNameZh,
    companyNameEn: identity.companyNameEn,
    countryIso: identity.countryIso,
    rootDomain: identity.rootDomain,
  });
  const created = candidate == null;
  const now = nowIso();

  if (!candidate) {
    const id = newId32();
    getDb()
      .insert(schema.pyRadarCandidates)
      .values({
        id,
        candidateHash: identity.candidateHash,
        companyName,
        normalizedName: identity.normalizedName,
        status: 'pending_enrichment',
        enrichmentStatus: 'pending',
        matchReasons: '[]',
        dataGaps: '[]',
        emails: '[]',
        phones: '[]',
        rawPayload: '{}',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    candidate = getCandidate(id)!;
  }

  const matchReasons = Array.isArray(payload.matchReasons) ? payload.matchReasons : [];
  const dataGaps = Array.isArray(payload.dataGaps) ? payload.dataGaps : [];
  let confidence: number | null = null;
  if (typeof payload.confidence === 'number') confidence = payload.confidence;

  const patch: Partial<typeof schema.pyRadarCandidates.$inferInsert> = {
    companyName,
    companyNameZh: identity.companyNameZh,
    companyNameEn: identity.companyNameEn,
    companyNameEditable: companyName,
    normalizedName: identity.normalizedName,
    nameIdentityKey: identity.nameIdentityKey,
    candidateHash: identity.candidateHash,
    website,
    rootDomain: identity.rootDomain,
    source: String(payload.source || 'discovery'),
    sourceUrl: String(payload.sourceUrl || payload.source_url || website || '').trim() || null,
    country,
    countryIso: identity.countryIso,
    countryDisplayName: identity.countryDisplayName,
    city,
    cityNormalized: identity.cityNormalized,
    address: String(payload.address || '').trim() || null,
    industry: String(payload.industry || '').trim() || null,
    description: String(payload.description || '').trim() || null,
    confidence,
    tier: resolveCandidateTier(String(payload.tier || '')),
    matchReasons: toJson(matchReasons.map((item) => String(item))),
    dataGaps: toJson(dataGaps.map((item) => String(item))),
    approachAngle: String(payload.approachAngle || '').trim() || null,
    rawPayload: toJson(payload),
    lastDiscoveredAt: now,
    normalizedAt: now,
    updatedAt: now,
  };

  if (created) {
    patch.status = 'pending_enrichment';
    patch.enrichmentStatus = 'pending';
  } else if (candidate.status !== 'candidate' && candidate.status !== 'excluded') {
    patch.status = 'pending_enrichment';
    patch.enrichmentStatus = 'pending';
    patch.enrichmentError = null;
  }

  getDb()
    .update(schema.pyRadarCandidates)
    .set(patch)
    .where(eq(schema.pyRadarCandidates.id, candidate.id))
    .run();
  return { candidate: getCandidate(candidate.id)!, created };
}

export function deductMonthlyLeads(
  inserted: number,
  profileKey = 'default',
): {
  quotaDeducted: number;
  quotaRemainingAfter: number;
  unlimited: boolean;
  disabled: boolean;
} {
  if (inserted <= 0) {
    const settings = getOrCreateSettings(profileKey);
    const remaining = settings.monthlyLeadsRemaining ?? UNLIMITED_LEADS;
    return {
      quotaDeducted: 0,
      quotaRemainingAfter: remaining,
      unlimited: remaining === UNLIMITED_LEADS,
      disabled: false,
    };
  }

  const settings = getOrCreateSettings(profileKey);
  const remaining = settings.monthlyLeadsRemaining ?? UNLIMITED_LEADS;
  if (remaining === UNLIMITED_LEADS) {
    return {
      quotaDeducted: 0,
      quotaRemainingAfter: UNLIMITED_LEADS,
      unlimited: true,
      disabled: false,
    };
  }

  const after = remaining - inserted;
  getDb()
    .update(schema.pyRadarDiscoverySettings)
    .set({ monthlyLeadsRemaining: after, updatedAt: nowIso() })
    .where(eq(schema.pyRadarDiscoverySettings.profileKey, profileKey))
    .run();

  let disabled = false;
  if (after <= 0) {
    if (isDiscoveryEnabled()) {
      setDiscoveryEnabled(false);
      disabled = true;
    }
  }

  return {
    quotaDeducted: inserted,
    quotaRemainingAfter: after,
    unlimited: false,
    disabled,
  };
}

export function clearStaleDiscoveryLock(settings: typeof schema.pyRadarDiscoverySettings.$inferSelect) {
  if (!settings.discoveryLockedAt) return false;
  const lockedAt = Date.parse(settings.discoveryLockedAt);
  if (!Number.isFinite(lockedAt)) return false;
  if (Date.now() - lockedAt < DISCOVERY_LOCK_TTL_MINUTES * 60_000) return false;
  releaseDiscoveryLock(settings.id);
  const db = getDb();
  db.update(schema.pyRadarDiscoverySettings)
    .set({ lastDiscoveryError: '发现任务锁已过期并清除', updatedAt: nowIso() })
    .where(eq(schema.pyRadarDiscoverySettings.id, settings.id))
    .run();
  return true;
}

export function createEnrichmentRun(candidate: CandidateRow, triggerSource: string, mode: string) {
  const db = getDb();
  const now = nowIso();
  const id = newId32();
  db.insert(schema.pyRadarEnrichmentRuns)
    .values({
      id,
      candidateId: candidate.id,
      candidateCompanyName: candidate.companyName,
      candidateCompanyNameZh: candidate.companyNameZh,
      candidateCompanyNameEn: candidate.companyNameEn,
      candidateCountryIso: candidate.countryIso,
      candidateCountryDisplayName: candidate.countryDisplayName,
      candidateCityNormalized: candidate.cityNormalized,
      triggerSource,
      mode,
      status: 'queued',
      stats: toJson({}),
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return db.select().from(schema.pyRadarEnrichmentRuns).where(eq(schema.pyRadarEnrichmentRuns.id, id)).get()!;
}

export function markEnrichmentRun(
  runId: string,
  patch: { status: string; taskId?: string; error?: string; stats?: Record<string, unknown> },
) {
  const db = getDb();
  const row = db.select().from(schema.pyRadarEnrichmentRuns).where(eq(schema.pyRadarEnrichmentRuns.id, runId)).get();
  if (!row) return null;
  const now = nowIso();
  db.update(schema.pyRadarEnrichmentRuns)
    .set({
      status: patch.status,
      taskId: patch.taskId ?? row.taskId,
      errorMessage: patch.error ?? row.errorMessage,
      stats: patch.stats ? toJson(patch.stats) : row.stats,
      startedAt: row.startedAt ?? (patch.status === 'running' ? now : row.startedAt),
      finishedAt: ['completed', 'failed'].includes(patch.status) ? now : row.finishedAt,
      updatedAt: now,
    })
    .where(eq(schema.pyRadarEnrichmentRuns.id, runId))
    .run();
  return db.select().from(schema.pyRadarEnrichmentRuns).where(eq(schema.pyRadarEnrichmentRuns.id, runId)).get()!;
}

export function markCandidateEnrichmentQueued(candidateId: string) {
  const db = getDb();
  db.update(schema.pyRadarCandidates)
    .set({ enrichmentStatus: 'queued', updatedAt: nowIso() })
    .where(eq(schema.pyRadarCandidates.id, candidateId))
    .run();
}

export function tryAcquireEnrichmentLock(candidateId: string, token: string): CandidateRow | null {
  const candidate = getCandidate(candidateId);
  if (!candidate) return null;
  if (candidate.enrichmentLockToken && candidate.enrichmentLockedAt) {
    const lockedAt = Date.parse(candidate.enrichmentLockedAt);
    if (Number.isFinite(lockedAt) && Date.now() - lockedAt < ENRICHMENT_LOCK_TTL_MINUTES * 60_000) {
      return null;
    }
  }
  const now = nowIso();
  getDb()
    .update(schema.pyRadarCandidates)
    .set({
      enrichmentLockToken: token,
      enrichmentLockedAt: now,
      enrichmentStatus: 'running',
      updatedAt: now,
    })
    .where(eq(schema.pyRadarCandidates.id, candidateId))
    .run();
  return getCandidate(candidateId);
}

export function releaseEnrichmentLock(
  candidateId: string,
  patch: { error?: string; status?: string; emails?: string[]; phones?: string[] },
) {
  const now = nowIso();
  const candidate = getCandidate(candidateId);
  if (!candidate) return;
  const emails = patch.emails ?? parseJson<string[]>(candidate.emails, []);
  const phones = patch.phones ?? parseJson<string[]>(candidate.phones, []);
  const status = patch.status ?? (patch.error ? 'failed' : 'completed');
  getDb()
    .update(schema.pyRadarCandidates)
    .set({
      enrichmentLockToken: null,
      enrichmentLockedAt: null,
      enrichmentStatus: status,
      enrichmentError: patch.error ?? null,
      lastEnrichedAt: patch.error ? candidate.lastEnrichedAt : now,
      emails: toJson(emails),
      phones: toJson(phones),
      updatedAt: now,
    })
    .where(eq(schema.pyRadarCandidates.id, candidateId))
    .run();
}

export function updateCandidateReview(
  candidate: CandidateRow,
  status: string,
  note?: string | null,
  reason?: string | null,
) {
  const allowed = new Set(['candidate', 'excluded', 'pending_review', 'pending_enrichment']);
  if (!allowed.has(status)) throw new Error('无效的候选状态');
  const now = nowIso();
  getDb()
    .update(schema.pyRadarCandidates)
    .set({
      status,
      reviewNote: note ?? candidate.reviewNote,
      excludedReason: status === 'excluded' ? reason ?? null : null,
      reviewUpdatedAt: now,
      updatedAt: now,
    })
    .where(eq(schema.pyRadarCandidates.id, candidate.id))
    .run();
  return getCandidate(candidate.id)!;
}

export function updateCandidateFields(candidateId: string, payload: Record<string, unknown>) {
  const candidate = getCandidate(candidateId);
  if (!candidate) return null;
  const patch: Partial<typeof schema.pyRadarCandidates.$inferInsert> = { updatedAt: nowIso() };
  const map: Record<string, keyof typeof patch> = {
    company_name: 'companyName',
    website: 'website',
    country: 'country',
    city: 'city',
    address: 'address',
    industry: 'industry',
    description: 'description',
    approach_angle: 'approachAngle',
    review_note: 'reviewNote',
  };
  for (const [src, dest] of Object.entries(map)) {
    if (src in payload) {
      const v = String(payload[src] ?? '').trim();
      patch[dest as 'companyName'] = v || undefined;
    }
  }
  if ('tier' in payload) {
    const t = String(payload.tier || '')
      .trim()
      .toUpperCase();
    patch.tier = t === 'A' || t === 'B' || t === 'C' ? t : null;
  }
  if (Array.isArray(payload.emails)) {
    patch.emails = toJson(payload.emails.map((e) => String(e).trim()).filter(Boolean));
  }
  if (Array.isArray(payload.phones)) {
    patch.phones = toJson(payload.phones.map((e) => String(e).trim()).filter(Boolean));
  }
  getDb().update(schema.pyRadarCandidates).set(patch).where(eq(schema.pyRadarCandidates.id, candidateId)).run();
  return getCandidate(candidateId);
}

export function deleteCandidates(candidateIds: string[]) {
  const lookupKeys = [...new Set(candidateIds.flatMap(candidateIdLookupKeys))];
  if (!lookupKeys.length) {
    return { deletedCount: 0, deletedIds: [] as string[], missingIds: candidateIds };
  }
  const db = getDb();
  const rows = db
    .select({ id: schema.pyRadarCandidates.id })
    .from(schema.pyRadarCandidates)
    .where(inArray(schema.pyRadarCandidates.id, lookupKeys))
    .all();
  const deletedIds = rows.map((r) => r.id);
  if (deletedIds.length) {
    db.delete(schema.pyRadarCandidates).where(inArray(schema.pyRadarCandidates.id, deletedIds)).run();
  }
  const deletedCanon = new Set(deletedIds.map((id) => normalizeCandidateId(id) || id));
  const missingIds = candidateIds.filter((id) => {
    const canon = normalizeCandidateId(id);
    return !canon || !deletedCanon.has(canon);
  });
  return { deletedCount: deletedIds.length, deletedIds, missingIds };
}

export function patchDiscoverySettings(
  profileKey: string,
  patch: { intervalMinutes?: number; enabled?: boolean },
) {
  const settings = getOrCreateSettings(profileKey);
  const db = getDb();
  const now = nowIso();
  let interval = settings.discoveryIntervalMinutes ?? 30;
  if (patch.intervalMinutes != null) {
    const floor = 30;
    interval = Math.max(floor, Math.min(1440, Math.floor(patch.intervalMinutes)));
    db.update(schema.pyRadarDiscoverySettings)
      .set({ discoveryIntervalMinutes: interval, updatedAt: now })
      .where(eq(schema.pyRadarDiscoverySettings.id, settings.id))
      .run();
  }
  // 与 Python 一致：改间隔且已开启、未在跑时，重算下次发现时间 = 现在 + 新间隔（不会立刻到期）
  if (patch.intervalMinutes != null && isDiscoveryEnabled() && !settings.discoveryLockToken) {
    const nextRunAt = computeNextDiscoveryRunAt(interval);
    db.update(schema.pyRadarDiscoverySettings)
      .set({ discoveryNextRunAt: nextRunAt, updatedAt: now })
      .where(eq(schema.pyRadarDiscoverySettings.id, settings.id))
      .run();
  }
  return getOrCreateSettings(profileKey);
}

export function computeNextDiscoveryRunAt(
  intervalMinutes: number,
  opts?: { fromTime?: Date | string | null; extraDelayMs?: number },
): string {
  let base = Date.now();
  if (opts?.fromTime != null) {
    if (opts.fromTime instanceof Date) {
      base = Number.isFinite(opts.fromTime.getTime()) ? opts.fromTime.getTime() : Date.now();
    } else {
      base = parseAppDate(opts.fromTime)?.getTime() ?? Date.now();
    }
  }
  const extra = Math.max(0, opts?.extraDelayMs ?? 0);
  return formatAppIso(new Date(base + Math.max(1, intervalMinutes) * 60_000 + extra));
}

/** 扫描器：是否已到 discovery_next_run_at（无下次时间则不跑）。 */
export function dueForDiscovery(
  settings: typeof schema.pyRadarDiscoverySettings.$inferSelect = getOrCreateSettings(),
): boolean {
  if (!isDiscoveryEnabled()) return false;
  if (settings.discoveryLockToken && settings.discoveryLockedAt) {
    const lockedAt = Date.parse(settings.discoveryLockedAt);
    if (Number.isFinite(lockedAt) && Date.now() - lockedAt < DISCOVERY_LOCK_TTL_MINUTES * 60_000) {
      return false;
    }
  }
  if (!settings.discoveryNextRunAt) return false;
  const next = parseAppDate(settings.discoveryNextRunAt);
  if (!next) return false;
  return next.getTime() <= Date.now();
}

/**
 * 启动时重置下次发现时间（对齐 Python reset_discovery_next_run_on_startup）。
 * extraDelayMs：在间隔之外的启动锚点（默认配合 SCHEDULER_STARTUP_DELAY_MS）。
 */
export function resetDiscoveryNextRunOnStartup(opts?: {
  profileKey?: string;
  extraDelayMs?: number;
}): { reset: boolean; nextRunAt: string | null } {
  const settings = getOrCreateSettings(opts?.profileKey ?? 'default');
  if (!isDiscoveryEnabled()) return { reset: false, nextRunAt: settings.discoveryNextRunAt };
  if (settings.discoveryLockToken) return { reset: false, nextRunAt: settings.discoveryNextRunAt };

  const interval = settings.discoveryIntervalMinutes ?? 30;
  const nextRunAt = computeNextDiscoveryRunAt(interval, {
    extraDelayMs: opts?.extraDelayMs ?? 0,
  });
  getDb()
    .update(schema.pyRadarDiscoverySettings)
    .set({ discoveryNextRunAt: nextRunAt, updatedAt: nowIso() })
    .where(eq(schema.pyRadarDiscoverySettings.id, settings.id))
    .run();
  return { reset: true, nextRunAt };
}

/** 开关发现任务时同步 discovery_next_run_at（对齐 Python _sync_discovery_next_run）。 */
export function syncDiscoveryNextRunAfterFlagChange(previousEnabled: boolean, nowEnabled: boolean) {
  const settings = getOrCreateSettings();
  const db = getDb();
  if (nowEnabled) {
    if (!previousEnabled || (!settings.discoveryNextRunAt && !settings.discoveryLockToken)) {
      const nextRunAt = computeNextDiscoveryRunAt(settings.discoveryIntervalMinutes ?? 30);
      db.update(schema.pyRadarDiscoverySettings)
        .set({ discoveryNextRunAt: nextRunAt, updatedAt: nowIso() })
        .where(eq(schema.pyRadarDiscoverySettings.id, settings.id))
        .run();
    }
  } else {
    db.update(schema.pyRadarDiscoverySettings)
      .set({ discoveryNextRunAt: null, updatedAt: nowIso() })
      .where(eq(schema.pyRadarDiscoverySettings.id, settings.id))
      .run();
  }
}
