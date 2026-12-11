import { parseJson } from '../common/json.js';
import type { schema } from '../db/index.js';
import { readJobState } from './outreach.job-state.js';

type CompanyRow = typeof schema.prospectCompany.$inferSelect;
type ContactRow = typeof schema.prospectContact.$inferSelect;
type DossierRow = typeof schema.prospectDossiers.$inferSelect;
type PackRow = typeof schema.outreachPacks.$inferSelect;
type RecordRow = typeof schema.outreachRecords.$inferSelect;
type CandidateRow = typeof schema.pyRadarCandidates.$inferSelect;

function latestOutreachArtifact(raw: string | null | undefined) {
  const parsed = parseJson<unknown>(raw, null);
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return parsed;
  }
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (item && typeof item === 'object') return item as Record<string, unknown>;
    }
  }
  return null;
}

function deriveContactSearchStage(
  company: CompanyRow,
  contactCount: number,
  status: Record<string, unknown>,
): string {
  if (status.isRunning) return 'running';
  if (status.isQueued) return 'queued';
  if (contactCount > 0 || company.enrichmentStatus === 'completed') return 'completed';
  if (company.enrichmentStatus === 'processing') return 'running';
  return 'pending';
}

function deriveDossierStage(status: Record<string, unknown>, dossier: DossierRow | null): string {
  if (status.isRunning) return 'running';
  if (status.isQueued) return 'queued';
  if (status.error) return 'failed';
  if (dossier?.content && parseJson<Record<string, unknown>>(dossier.content, {}).summary) return 'completed';
  if (dossier) return 'completed';
  return 'pending';
}

export function serializeContact(row: ContactRow) {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    department: row.department,
    seniority: row.seniority,
    linkedInUrl: row.linkedInUrl,
    sourceCandidateId: row.sourceCandidateId,
    sourceUrl: row.sourceUrl,
    status: row.status,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

export function serializeCompany(
  company: CompanyRow,
  candidateStatus: string | null,
  contactCount: number,
  latestDossier: DossierRow | null,
) {
  const contactSearchStatus = readJobState(company.id, 'contactSearch');
  const dossierStatus = readJobState(company.id, 'dossier');
  const outreachPackStatus = readJobState(company.id, 'outreachPack');
  const latestDossierAt = latestDossier ? latestDossier.updatedAt || latestDossier.createdAt : null;
  return {
    id: company.id,
    name: company.name,
    website: company.website,
    phone: company.phone,
    email: company.email,
    address: company.address,
    country: company.country,
    city: company.city,
    industry: company.industry,
    companySize: company.companySize,
    description: company.description,
    matchReasons: parseJson(company.matchReasons, null),
    approachAngle: company.approachAngle,
    enrichmentStatus: company.enrichmentStatus,
    lastEnrichedAt: company.lastEnrichedAt,
    latestDossierAt,
    outreachArtifacts: latestOutreachArtifact(company.outreachArtifacts),
    tier: company.tier,
    tags: parseJson<string[]>(company.tags, []),
    sourceType: company.sourceType,
    sourceCandidateId: company.sourceCandidateId,
    sourceUrl: company.sourceUrl,
    status: company.status,
    assignedTo: company.assignedTo,
    lastContactedAt: company.lastContactedAt,
    nextActionDate: company.nextActionDate,
    notes: company.notes,
    createdAt: company.createdAt,
    updatedAt: company.updatedAt,
    currentCandidateStatus: candidateStatus,
    isExcludedSource: candidateStatus === 'excluded',
    contactSearchStage: deriveContactSearchStage(company, contactCount, contactSearchStatus),
    dossierStage: deriveDossierStage(dossierStatus, latestDossier),
    contactSearchStatus,
    dossierStatus,
    outreachPackStatus,
    _count: { contacts: contactCount },
  };
}

export function serializeDossier(row: DossierRow | null) {
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.companyId,
    version: row.version,
    status: row.status,
    content: parseJson(row.content, {}),
    meta: parseJson(row.meta, {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeOutreachPack(row: PackRow | null) {
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.companyId,
    status: row.status,
    content: parseJson(row.content, {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function serializeOutreachRecord(row: RecordRow, candidate: CandidateRow | null) {
  return {
    id: row.id,
    toEmail: row.toEmail,
    toName: row.toName,
    subject: row.subject,
    bodyText: row.bodyText,
    channel: row.channel,
    status: row.status,
    sentAt: row.sentAt,
    openedAt: row.openedAt,
    clickedAt: row.clickedAt,
    candidateId: row.candidateId,
    candidateName: candidate?.companyName ?? null,
    candidateCountry: candidate?.countryDisplayName ?? candidate?.country ?? null,
  };
}
