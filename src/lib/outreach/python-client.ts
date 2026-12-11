import { getApiBaseUrl } from '@/lib/api-base';
export interface OutreachProspectCompanyData {
  id: string;
  name: string;
  website: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  country: string | null;
  city: string | null;
  industry: string | null;
  companySize: string | null;
  description: string | null;
  matchReasons: unknown;
  approachAngle: string | null;
  enrichmentStatus: string | null;
  lastEnrichedAt: string | null;
  latestDossierAt: string | null;
  outreachArtifacts: unknown;
  tier: string | null;
  tags: string[];
  sourceType: string | null;
  sourceCandidateId: string | null;
  sourceUrl: string | null;
  status: string;
  assignedTo: string | null;
  lastContactedAt: string | null;
  nextActionDate: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  currentCandidateStatus: string | null;
  isExcludedSource: boolean;
  contactSearchStage: 'pending' | 'queued' | 'running' | 'completed' | 'failed';
  dossierStage: 'pending' | 'queued' | 'running' | 'completed' | 'failed';
  contactSearchStatus: ProspectContactSearchStatus;
  dossierStatus: ProspectDossierStatus;
  outreachPackStatus: ProspectOutreachPackStatus;
  _count?: { contacts: number };
}

export interface ProspectContactSearchStatus {
  companyId: string | null;
  isQueued: boolean;
  isRunning: boolean;
  queuedAt: string | null;
  startedAt: string | null;
  expiresAt: string | null;
  finishedAt: string | null;
  error: string | null;
  requestId: string | null;
  taskId: string | null;
  personCount: number | null;
  createdCount: number | null;
  updatedCount: number | null;
}

export interface OutreachProspectCompanyListPayload {
  companies: OutreachProspectCompanyData[];
  total: number;
  includeExcludedImported: boolean;
}

export interface ProspectContactData {
  id: string;
  companyId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  role: string | null;
  department: string | null;
  seniority: string | null;
  linkedInUrl: string | null;
  sourceCandidateId: string | null;
  sourceUrl: string | null;
  status: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CreateProspectContactInput {
  companyId: string;
  name: string;
  email?: string;
  phone?: string;
  role?: string;
  department?: string;
  seniority?: string;
  linkedInUrl?: string;
  notes?: string;
}

export interface ProspectEnrichmentItemResult {
  companyId: string;
  companyName: string;
  success: boolean;
  personCount: number;
  createdCount?: number;
  updatedCount?: number;
  accepted?: boolean;
  alreadyRunning?: boolean;
  error?: string;
}

export interface ProspectCompanyEnrichResponse {
  success: boolean;
  accepted: boolean;
  alreadyRunning: boolean;
  personCount: number | null;
  createdCount?: number | null;
  updatedCount?: number | null;
  status: ProspectContactSearchStatus;
  company: OutreachProspectCompanyData;
}

export interface ProspectDossierData {
  id: string;
  content: Record<string, unknown>;
  createdAt: Date;
}

export interface ProspectDossierStatus {
  companyId: string | null;
  isQueued: boolean;
  isRunning: boolean;
  queuedAt: string | null;
  startedAt: string | null;
  expiresAt: string | null;
  finishedAt: string | null;
  error: string | null;
  errorCode: string | null;
  requestId: string | null;
  taskId: string | null;
  createdAt: string | null;
}

export interface ProspectDossierGenerateResponse {
  ok: boolean;
  accepted: boolean;
  alreadyRunning: boolean;
  status: ProspectDossierStatus;
  latest: {
    id: string;
    content: Record<string, unknown>;
    createdAt: string;
  } | null;
  contactContext?: {
    generatedBefore: boolean;
    contactCount: number;
    contactDataGap: boolean;
  };
}

export interface ProspectOutreachPackStatus {
  companyId: string | null;
  isRunning: boolean;
  startedAt: string | null;
  expiresAt: string | null;
  finishedAt: string | null;
  error: string | null;
  errorCode: string | null;
  requestId: string | null;
  taskId: string | null;
  packId: string | null;
  updatedAt: string | null;
}

export type ProspectDraftGenerationChannel = 'email' | 'linkedin' | 'whatsapp';

export interface ProspectDraftGenerationStatus {
  channel: ProspectDraftGenerationChannel;
  companyId: string | null;
  isRunning: boolean;
  startedAt: string | null;
  expiresAt: string | null;
  finishedAt: string | null;
  error: string | null;
  requestId: string | null;
  taskId: string | null;
}

export interface ProspectDraftGenerationStatuses {
  email: ProspectDraftGenerationStatus;
  linkedin: ProspectDraftGenerationStatus;
  whatsapp: ProspectDraftGenerationStatus;
}

export type ProspectEmailDraftStatus = ProspectDraftGenerationStatus;

export interface ProspectOutreachPackGenerateResponse {
  ok: boolean;
  accepted: boolean;
  alreadyRunning: boolean;
  status: ProspectOutreachPackStatus;
  pack: OutreachPackRecord | null;
}

export class OutreachApiError extends Error {
  status: number;
  code: string | null;
  detail: unknown;

  constructor(message: string, options: { status: number; code?: string | null; detail?: unknown }) {
    super(message);
    this.name = 'OutreachApiError';
    this.status = options.status;
    this.code = options.code ?? null;
    this.detail = options.detail;
  }
}

export interface OutreachDraft {
  subject: string;
  body: string;
  toEmail: string;
  toName: string;
  candidateId?: string;
  prospectCompanyId?: string;
}

export interface LinkedInDraft {
  message: string;
  candidateId?: string;
  prospectCompanyId?: string;
  linkedInUrl: string;
  toName: string;
}

export interface WhatsAppDraft {
  message: string;
  candidateId?: string;
  prospectCompanyId?: string;
  phone: string;
  toName: string;
}

export interface OutreachRecordItem {
  id: string;
  toEmail: string;
  toName: string | null;
  subject: string;
  status: string;
  sentAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  candidateId: string | null;
  candidateName: string | null;
  candidateCountry: string | null;
}

export interface OutreachStats {
  total: number;
  sent: number;
  opened: number;
  replied: number;
  noResponse: number;
  openRate: number;
  replyRate: number;
  avgReplyDays: number | null;
}

export interface OutreachPackRecord {
  id: string;
  companyId: string;
  status: string;
  content: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}


function normalizeBaseUrl(url: string): string {
  return url.replace(/\/$/, '');
}

function getPythonServiceBaseUrl(): string {
  return getApiBaseUrl() || 'http://127.0.0.1:18900';
}

function getOutreachApiUrl(path: string): string {
  return `${getPythonServiceBaseUrl()}/api/outreach/${path}`;
}

async function requestOutreach<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(getOutreachApiUrl(path), {
    method: init?.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    body: init?.body,
    cache: init?.cache ?? 'no-store',
  });

  if (!response.ok) {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = await response.json().catch(() => null);
      const detail = payload && typeof payload === 'object' ? (payload as { detail?: unknown }).detail : null;
      const detailRecord = detail && typeof detail === 'object' ? (detail as Record<string, unknown>) : null;
      const message = typeof detail === 'string'
        ? detail
        : typeof detailRecord?.message === 'string'
          ? detailRecord.message
          : `Outreach API error: ${response.status}`;
      const code = typeof detailRecord?.code === 'string' ? detailRecord.code : null;
      throw new OutreachApiError(message, {
        status: response.status,
        code,
        detail: detail ?? payload,
      });
    }

    const text = await response.text();
    throw new OutreachApiError(text || `Outreach API error: ${response.status}`, {
      status: response.status,
      detail: text,
    });
  }

  return response.json() as Promise<T>;
}

export function listOutreachProspectCompanies(input?: {
  status?: string;
  tier?: string;
  search?: string;
  limit?: number;
  offset?: number;
  includeExcludedImported?: boolean;
}) {
  const query = new URLSearchParams();
  if (input?.status) query.set('status', input.status);
  if (input?.tier) query.set('tier', input.tier);
  if (input?.search) query.set('search', input.search);
  if (typeof input?.limit === 'number') query.set('limit', String(input.limit));
  if (typeof input?.offset === 'number') query.set('offset', String(input.offset));
  if (input?.includeExcludedImported) query.set('includeExcludedImported', 'true');
  const suffix = query.toString();
  return requestOutreach<OutreachProspectCompanyListPayload>(`prospect-companies${suffix ? `?${suffix}` : ''}`);
}

export function getProspectContacts(companyId: string) {
  return requestOutreach<ProspectContactData[]>(`prospect-companies/${companyId}/contacts`);
}

export function getProspectContactSearchStatus(companyId: string) {
  return requestOutreach<ProspectContactSearchStatus>(`prospect-companies/${companyId}/enrich-status`);
}

export function createProspectContact(input: CreateProspectContactInput) {
  return requestOutreach<ProspectContactData>('prospect-contacts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateProspectContact(
  contactId: string,
  input: Partial<Omit<CreateProspectContactInput, 'companyId'>>
) {
  return requestOutreach<ProspectContactData>(`prospect-contacts/${contactId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteProspectContact(contactId: string) {
  return requestOutreach<{ ok: boolean }>(`prospect-contacts/${contactId}`, {
    method: 'DELETE',
  });
}

export function enrichProspectCompanyAction(companyId: string, options?: { overwriteExisting?: boolean }) {
  const query = new URLSearchParams();
  if (options?.overwriteExisting) query.set('overwriteExisting', 'true');
  const suffix = query.toString();
  return requestOutreach<ProspectCompanyEnrichResponse>(`prospect-companies/${companyId}/enrich${suffix ? `?${suffix}` : ''}`, {
    method: 'POST',
  });
}

export function enrichProspectCompaniesBatchAction(companyIds: string[]) {
  return requestOutreach<{ results: ProspectEnrichmentItemResult[] }>('prospect-companies/batch-enrich', {
    method: 'POST',
    body: JSON.stringify({ companyIds }),
  });
}

export async function getLatestProspectDossier(companyId: string): Promise<ProspectDossierData | null> {
  const result = await requestOutreach<{ id: string; content: Record<string, unknown>; createdAt: string } | null>(
    `prospect-companies/${companyId}/dossier/latest`
  );
  if (!result) return null;
  return {
    ...result,
    createdAt: new Date(result.createdAt),
  };
}

export function getProspectDossierStatus(companyId: string) {
  return requestOutreach<ProspectDossierStatus>(`prospect-companies/${companyId}/dossier/status`);
}

export async function generateProspectDossier(companyId: string): Promise<ProspectDossierGenerateResponse> {
  return requestOutreach<ProspectDossierGenerateResponse>(`prospect-companies/${companyId}/dossier/generate`, {
    method: 'POST',
  });
}

export function getOutreachRecords(input?: {
  limit?: number;
  offset?: number;
  status?: string;
  filter?: 'all' | 'noResponse' | 'replied' | 'pending';
}) {
  const query = new URLSearchParams();
  if (typeof input?.limit === 'number') query.set('limit', String(input.limit));
  if (typeof input?.offset === 'number') query.set('offset', String(input.offset));
  if (input?.status) query.set('status', input.status);
  if (input?.filter) query.set('filter', input.filter);
  const suffix = query.toString();
  return requestOutreach<{ records: OutreachRecordItem[]; stats: OutreachStats; total: number }>(`records${suffix ? `?${suffix}` : ''}`);
}

export function generateOutreachDraft(candidateId?: string, overrideEmail?: string, prospectCompanyId?: string) {
  return requestOutreach<{ success: boolean; draft?: OutreachDraft; error?: string; alreadyRunning?: boolean; status?: ProspectDraftGenerationStatus | null }>('drafts/generate-email', {
    method: 'POST',
    body: JSON.stringify({ candidateId, prospectCompanyId, overrideEmail }),
  });
}

export function getProspectEmailDraftStatus(companyId: string) {
  return requestOutreach<ProspectEmailDraftStatus>(`prospect-companies/${companyId}/email-draft/status`);
}

export function getProspectDraftGenerationStatuses(companyId: string) {
  return requestOutreach<ProspectDraftGenerationStatuses>(`prospect-companies/${companyId}/draft-generation-statuses`);
}

export function sendOutreachDraft(draft: OutreachDraft) {
  return requestOutreach<{ success: boolean; messageId?: string; error?: string }>('drafts/send-email', {
    method: 'POST',
    body: JSON.stringify(draft),
  });
}

export function generateLinkedInDraft(candidateId?: string, prospectCompanyId?: string, linkedInUrl?: string) {
  return requestOutreach<{ success: boolean; draft?: LinkedInDraft; error?: string; alreadyRunning?: boolean; status?: ProspectDraftGenerationStatus | null }>('drafts/generate-linkedin', {
    method: 'POST',
    body: JSON.stringify({ candidateId, prospectCompanyId, linkedInUrl }),
  });
}

export function generateWhatsAppDraft(candidateId?: string, prospectCompanyId?: string, phone?: string) {
  return requestOutreach<{ success: boolean; draft?: WhatsAppDraft; error?: string; alreadyRunning?: boolean; status?: ProspectDraftGenerationStatus | null }>('drafts/generate-whatsapp', {
    method: 'POST',
    body: JSON.stringify({ candidateId, prospectCompanyId, phone }),
  });
}

export function getCurrentOutreachPack(companyId: string) {
  return requestOutreach<OutreachPackRecord | null>(`prospect-companies/${companyId}/outreach-pack`);
}

export function getOutreachPackStatus(companyId: string) {
  return requestOutreach<ProspectOutreachPackStatus>(`prospect-companies/${companyId}/outreach-pack/status`);
}

export function generateOutreachPack(companyId: string) {
  return requestOutreach<ProspectOutreachPackGenerateResponse>(
    `prospect-companies/${companyId}/outreach-pack/generate`,
    { method: 'POST' }
  );
}