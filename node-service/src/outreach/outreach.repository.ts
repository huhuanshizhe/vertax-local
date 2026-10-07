import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { getDb, getSqlite, schema } from '../db/index.js';
import { candidateIdLookupKeys, newIdHex, newId32 } from '../common/ids.js';
import { nowIso, parseJson, toJson } from '../common/json.js';
import { requireOwnerUserId } from '../common/owner.js';
type CompanyRow = typeof schema.prospectCompany.$inferSelect;
type CandidateRow = typeof schema.pyRadarCandidates.$inferSelect;

export function listProspectCompaniesQuery(filters: {
  status?: string;
  tier?: string;
  search?: string;
  limit: number;
  offset: number;
  includeExcludedImported: boolean;
}) {
  const params: unknown[] = [];
  const where: string[] = ['pc."deletedAt" IS NULL'];

  if (filters.status) {
    where.push('pc.status = ?');
    params.push(filters.status);
  }
  if (filters.tier) {
    where.push('pc.tier = ?');
    params.push(filters.tier);
  }
  if (filters.search?.trim()) {
    const needle = `%${filters.search.trim()}%`;
    where.push('(pc.name LIKE ? OR pc.description LIKE ?)');
    params.push(needle, needle);
  }

  if (filters.includeExcludedImported) {
    where.push('pc."sourceCandidateId" IS NOT NULL');
  } else {
    where.push(
      '(pc."sourceCandidateId" IS NULL OR rc.status = ? OR rc.status IS NULL)',
      '(pc."sourceCandidateId" IS NULL OR rc.status IS NULL OR rc.status != ?)',
    );
    params.push('candidate', 'excluded');
  }

  const whereSql = where.join(' AND ');
  const baseFrom = `
    FROM "ProspectCompany" pc
    LEFT JOIN py_radar_candidates rc ON pc."sourceCandidateId" = rc.id
    LEFT JOIN "ProspectContact" ct ON ct."companyId" = pc.id AND ct."deletedAt" IS NULL
    WHERE ${whereSql}
    GROUP BY pc.id
  `;

  const totalRow = getSqlite()
    .prepare(`SELECT COUNT(DISTINCT pc.id) AS c FROM "ProspectCompany" pc LEFT JOIN py_radar_candidates rc ON pc."sourceCandidateId" = rc.id WHERE ${whereSql}`)
    .get(...params) as { c: number };

  const rows = getSqlite()
    .prepare(
      `SELECT pc.id AS company_id, rc.status AS candidate_status, COUNT(ct.id) AS contact_count ${baseFrom}
       ORDER BY pc."createdAt" DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, filters.limit, filters.offset) as Array<{
    company_id: string;
    candidate_status: string | null;
    contact_count: number;
  }>;

  const companies = rows.map((r) => ({
    company: getProspectCompanyRow(r.company_id)!,
    candidateStatus: r.candidate_status,
    contactCount: Number(r.contact_count || 0),
  }));

  return { companies, total: Number(totalRow?.c || 0) };
}

export function getProspectCompanyRow(companyId: string): CompanyRow | null {
  // Match Python uuid.UUID() lookup: accept dashed or 32-hex forms.
  for (const id of candidateIdLookupKeys(companyId)) {
    const row = getDb()
      .select()
      .from(schema.prospectCompany)
      .where(and(eq(schema.prospectCompany.id, id), isNull(schema.prospectCompany.deletedAt)))
      .get();
    if (row) return row;
  }
  return null;
}

export function getProspectCompanyBundle(companyId: string) {
  const row = getSqlite()
    .prepare(
      `SELECT pc.id AS company_id, rc.status AS candidate_status, COUNT(ct.id) AS contact_count
       FROM "ProspectCompany" pc
       LEFT JOIN py_radar_candidates rc ON pc."sourceCandidateId" = rc.id
       LEFT JOIN "ProspectContact" ct ON ct."companyId" = pc.id AND ct."deletedAt" IS NULL
       WHERE pc.id = ? AND pc."deletedAt" IS NULL
       GROUP BY pc.id`,
    )
    .get(companyId) as { company_id: string; candidate_status: string | null; contact_count: number } | undefined;
  if (!row) return null;
  const company = getProspectCompanyRow(row.company_id);
  if (!company) return null;
  return {
    company,
    candidateStatus: row.candidate_status,
    contactCount: Number(row.contact_count || 0),
  };
}

export function listProspectContacts(companyId: string) {
  return getDb()
    .select()
    .from(schema.prospectContact)
    .where(and(eq(schema.prospectContact.companyId, companyId), isNull(schema.prospectContact.deletedAt)))
    .orderBy(schema.prospectContact.createdAt)
    .all();
}

export function getProspectContact(contactId: string) {
  return getDb()
    .select()
    .from(schema.prospectContact)
    .where(and(eq(schema.prospectContact.id, contactId), isNull(schema.prospectContact.deletedAt)))
    .get();
}

export function createProspectContact(payload: Record<string, unknown>) {
  const now = nowIso();
  const id = newIdHex();
  getDb()
    .insert(schema.prospectContact)
    .values({
      id,
      companyId: String(payload.companyId),
      name: String(payload.name),
      email: (payload.email as string) || null,
      phone: (payload.phone as string) || null,
      role: (payload.role as string) || null,
      department: (payload.department as string) || null,
      seniority: (payload.seniority as string) || null,
      linkedInUrl: (payload.linkedInUrl as string) || null,
      sourceCandidateId: (payload.sourceCandidateId as string) || null,
      sourceUrl: (payload.sourceUrl as string) || null,
      notes: (payload.notes as string) || null,
      status: 'new',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return getProspectContact(id)!;
}

export function updateProspectContact(contactId: string, payload: Record<string, unknown>) {
  const existing = getProspectContact(contactId);
  if (!existing) return null;
  const patch: Partial<typeof schema.prospectContact.$inferInsert> = { updatedAt: nowIso() };
  const fields: Array<[string, keyof typeof patch]> = [
    ['name', 'name'],
    ['email', 'email'],
    ['phone', 'phone'],
    ['role', 'role'],
    ['department', 'department'],
    ['seniority', 'seniority'],
    ['linkedInUrl', 'linkedInUrl'],
    ['sourceCandidateId', 'sourceCandidateId'],
    ['sourceUrl', 'sourceUrl'],
    ['notes', 'notes'],
    ['companyId', 'companyId'],
  ];
  for (const [src, dest] of fields) {
    if (src in payload) {
      const v = (payload[src] as string) || undefined;
      patch[dest as 'name'] = v;
    }
  }
  getDb().update(schema.prospectContact).set(patch).where(eq(schema.prospectContact.id, contactId)).run();
  return getProspectContact(contactId);
}

export function softDeleteProspectContact(contactId: string) {
  getDb()
    .update(schema.prospectContact)
    .set({ deletedAt: nowIso(), updatedAt: nowIso() })
    .where(eq(schema.prospectContact.id, contactId))
    .run();
}

export function getLatestDossier(companyId: string) {
  return (
    getDb()
      .select()
      .from(schema.prospectDossiers)
      .where(eq(schema.prospectDossiers.companyId, companyId))
      .orderBy(desc(schema.prospectDossiers.updatedAt))
      .get() ?? null
  );
}

export function getOutreachPack(companyId: string) {
  return (
    getDb().select().from(schema.outreachPacks).where(eq(schema.outreachPacks.companyId, companyId)).get() ?? null
  );
}

export function upsertDossierPlaceholder(companyId: string, userId: string) {
  return upsertDossierContent(
    companyId,
    userId,
    { summary: '背调简报生成中…' },
    { generatedBy: 'node-service' },
  );
}

export function upsertDossierContent(
  companyId: string,
  userId: string,
  content: Record<string, unknown>,
  meta: Record<string, unknown> = {},
) {
  const existing = getLatestDossier(companyId);
  const now = nowIso();
  if (existing) {
    getDb()
      .update(schema.prospectDossiers)
      .set({
        version: 1,
        status: 'draft',
        content: toJson(content),
        meta: toJson(meta),
        createdById: userId,
        updatedAt: now,
      })
      .where(eq(schema.prospectDossiers.id, existing.id))
      .run();
    // Soft-clean older versions for the same company (Python deletes stale rows).
    const stale = getDb()
      .select()
      .from(schema.prospectDossiers)
      .where(eq(schema.prospectDossiers.companyId, companyId))
      .all()
      .filter((row) => row.id !== existing.id);
    for (const row of stale) {
      getDb().delete(schema.prospectDossiers).where(eq(schema.prospectDossiers.id, row.id)).run();
    }
    return getLatestDossier(companyId)!;
  }
  const id = newId32();
  getDb()
    .insert(schema.prospectDossiers)
    .values({
      id,
      companyId,
      version: 1,
      status: 'draft',
      content: toJson(content),
      meta: toJson(meta),
      createdById: userId,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return getLatestDossier(companyId)!;
}

export function upsertOutreachPack(
  companyId: string,
  userId: string,
  content: Record<string, unknown>,
  meta: Record<string, unknown> = {},
  status = 'draft',
) {
  const existing = getOutreachPack(companyId);
  const now = nowIso();
  if (existing) {
    getDb()
      .update(schema.outreachPacks)
      .set({
        status,
        content: toJson(content),
        meta: toJson(meta),
        createdById: userId,
        updatedAt: now,
      })
      .where(eq(schema.outreachPacks.id, existing.id))
      .run();
    return getOutreachPack(companyId)!;
  }
  const id = newId32();
  getDb()
    .insert(schema.outreachPacks)
    .values({
      id,
      companyId,
      status,
      content: toJson(content),
      meta: toJson(meta),
      createdById: userId,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return getOutreachPack(companyId)!;
}

export function listOutreachRecords(filters: {
  limit: number;
  offset: number;
  status?: string;
  filterName: string;
}) {
  const db = getDb();
  let query = db.select().from(schema.outreachRecords);
  const all = db.select().from(schema.outreachRecords).all();

  const sevenDaysAgo = Date.now() - 7 * 86400_000;
  const filtered = all.filter((record) => {
    if (filters.status && record.status !== filters.status) return false;
    const sentAt = record.sentAt ? Date.parse(record.sentAt) : NaN;
    if (filters.filterName === 'noResponse') {
      return Number.isFinite(sentAt) && sentAt < sevenDaysAgo && !record.openedAt;
    }
    if (filters.filterName === 'replied') return record.status === 'replied';
    if (filters.filterName === 'pending') {
      return Number.isFinite(sentAt) && !['replied', 'bounced'].includes(record.status);
    }
    return true;
  });

  filtered.sort((a, b) => {
    const sa = a.sentAt ? Date.parse(a.sentAt) : 0;
    const sb = b.sentAt ? Date.parse(b.sentAt) : 0;
    if (sb !== sa) return sb - sa;
    return Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '');
  });

  const slice = filtered.slice(filters.offset, filters.offset + filters.limit);
  const sentCount = all.filter((r) => r.sentAt).length;
  const openedCount = all.filter((r) => r.openedAt).length;
  const repliedCount = all.filter((r) => r.status === 'replied').length;
  const noResponseCount = all.filter((r) => {
    const sentAt = r.sentAt ? Date.parse(r.sentAt) : NaN;
    return Number.isFinite(sentAt) && !r.openedAt && sentAt < sevenDaysAgo;
  }).length;

  return {
    records: slice,
    total: filtered.length,
    stats: {
      total: all.length,
      sent: sentCount,
      opened: openedCount,
      replied: repliedCount,
      noResponse: noResponseCount,
      openRate: sentCount ? Math.round((openedCount / sentCount) * 100) : 0,
      replyRate: sentCount ? Math.round((repliedCount / sentCount) * 100) : 0,
      avgReplyDays: null as number | null,
    },
  };
}

export function insertOutreachRecord(payload: Record<string, unknown>, userId: string) {
  const now = nowIso();
  const id = newIdHex();
  getDb()
    .insert(schema.outreachRecords)
    .values({
      id,
      candidateId: (payload.candidateId as string) || null,
      profileId: userId,
      toEmail: String(payload.toEmail),
      toName: String(payload.toName || ''),
      subject: String(payload.subject),
      bodyText: String(payload.body || payload.bodyText || ''),
      channel: 'email',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return getDb().select().from(schema.outreachRecords).where(eq(schema.outreachRecords.id, id)).get()!;
}

export function ensureCandidateImportedToProspectCompany(candidate: CandidateRow): CompanyRow {
  requireOwnerUserId();
  const db = getDb();
  if (candidate.importedToType === 'ProspectCompany' && candidate.importedToId) {
    const existing = getProspectCompanyRow(candidate.importedToId);
    if (existing) return existing;
  }

  let company: CompanyRow | null = null;
  if (candidate.rootDomain) {
    company =
      db
        .select()
        .from(schema.prospectCompany)
        .where(
          and(
            isNull(schema.prospectCompany.deletedAt),
            sql`${schema.prospectCompany.website} LIKE ${'%' + candidate.rootDomain + '%'}`,
          ),
        )
        .get() ?? null;
  }
  if (!company) {
    company =
      db
        .select()
        .from(schema.prospectCompany)
        .where(and(isNull(schema.prospectCompany.deletedAt), eq(schema.prospectCompany.name, candidate.companyName)))
        .get() ?? null;
  }

  const now = nowIso();
  const emails = parseJson<string[]>(candidate.emails, []);
  const phones = parseJson<string[]>(candidate.phones, []);
  if (!company) {
    const id = newIdHex();
    db.insert(schema.prospectCompany)
      .values({
        id,
        name: candidate.companyName || '未命名公司',
        website: candidate.website,
        phone: phones[0] ?? null,
        email: emails[0] ?? null,
        address: candidate.address,
        country: candidate.countryDisplayName ?? candidate.country,
        city: candidate.cityNormalized ?? candidate.city,
        industry: candidate.industry,
        description: candidate.description,
        matchReasons: candidate.matchReasons,
        approachAngle: candidate.approachAngle,
        tier: candidate.tier,
        tags: toJson([]),
        sourceType: candidate.source,
        sourceCandidateId: candidate.id,
        sourceUrl: candidate.sourceUrl,
        status: 'new',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    company = getProspectCompanyRow(id)!;
  }

  db.update(schema.pyRadarCandidates)
    .set({
      importedToType: 'ProspectCompany',
      importedToId: company.id,
      importedAt: candidate.importedAt ?? now,
      importedBy: requireOwnerUserId(),
      updatedAt: now,
    })
    .where(eq(schema.pyRadarCandidates.id, candidate.id))
    .run();

  return company;
}

export function getSourceCandidate(company: CompanyRow): CandidateRow | null {
  if (!company.sourceCandidateId) return null;
  for (const id of candidateIdLookupKeys(company.sourceCandidateId)) {
    const row = getDb().select().from(schema.pyRadarCandidates).where(eq(schema.pyRadarCandidates.id, id)).get();
    if (row) return row;
  }
  return null;
}

export function countDedupedContacts(companyId: string): number {
  const contacts = listProspectContacts(companyId);
  const seen = new Set<string>();
  for (const c of contacts) {
    const key = `${(c.email || '').toLowerCase()}|${c.name}|${c.phone || ''}`;
    seen.add(key);
  }
  return seen.size;
}

/** 对齐 Python list_companies_pending_contact_search：无联系人且待/在找联系人。 */
export function listCompaniesPendingContactSearch(limit = 5): string[] {
  const rows = getSqlite()
    .prepare(
      `SELECT pc.id AS id
       FROM "ProspectCompany" pc
       LEFT JOIN "ProspectContact" ct
         ON ct."companyId" = pc.id AND ct."deletedAt" IS NULL
       WHERE pc."deletedAt" IS NULL
         AND (
           pc."enrichmentStatus" IS NULL
           OR pc."enrichmentStatus" = 'pending'
           OR (
             pc."enrichmentStatus" IN ('queued', 'processing')
             AND pc."lastEnrichedAt" IS NULL
           )
         )
       GROUP BY pc.id
       HAVING COUNT(ct.id) = 0
       ORDER BY pc."createdAt" ASC
       LIMIT ?`,
    )
    .all(limit) as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

/** 对齐 Python list_companies_pending_dossier：已有联系人上下文、尚无背调。 */
export function listCompaniesPendingDossier(limit = 5): string[] {
  const rows = getSqlite()
    .prepare(
      `SELECT pc.id AS id
       FROM "ProspectCompany" pc
       LEFT JOIN "ProspectContact" ct
         ON ct."companyId" = pc.id AND ct."deletedAt" IS NULL
       LEFT JOIN prospect_dossiers d ON d.company_id = pc.id
       WHERE pc."deletedAt" IS NULL
       GROUP BY pc.id
       HAVING COUNT(DISTINCT d.id) = 0
         AND (
           COUNT(DISTINCT ct.id) > 0
           OR pc."enrichmentStatus" = 'completed'
           OR pc."lastEnrichedAt" IS NOT NULL
         )
       ORDER BY pc."createdAt" ASC
       LIMIT ?`,
    )
    .all(limit) as Array<{ id: string }>;
  return rows.map((r) => r.id);
}
