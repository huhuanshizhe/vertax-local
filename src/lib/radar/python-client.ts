export interface RadarWorkspaceCounts {
  pending_review: number;
  pending_enrichment: number;
  candidate: number;
  excluded: number;
  total: number;
}

export interface RadarDiscoveryWorkspaceState {
  enabled: boolean;
  intervalMinutes: number;
  isRunning: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastFinishedAt: string | null;
  lastError: string | null;
  monthlyLeadsLimit?: number;
  monthlyLeadsRemaining?: number;
  monthlyLeadsUnlimited?: boolean;
}

export interface RadarEnrichmentWorkspaceState {
  intervalMinutes: number;
  lastScanAt: string | null;
}

export interface RadarWorkspaceJobsState {
  contactSearchIntervalMinutes: number;
  dossierIntervalMinutes: number;
}

export interface RadarDiscoveryRun {
  id: string;
  profileKey: string;
  triggerSource: string;
  status: string;
  taskId: string | null;
  querySnapshot: Record<string, unknown>;
  stats: Record<string, unknown>;
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface RadarEnrichmentRun {
  id: string;
  candidateId: string;
  candidateName: string | null;
  candidateNameZh: string | null;
  candidateNameEn: string | null;
  candidateCountryIso: string | null;
  candidateCountryDisplayName: string | null;
  candidateCityNormalized: string | null;
  triggerSource: string;
  mode: "merge" | "overwrite";
  status: string;
  taskId: string | null;
  stats: Record<string, unknown>;
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface RadarWorkspaceRecentTask {
  id: string;
  companyId: string;
  companyName: string;
  taskLabel: "寻找联系人" | "生成背调简报";
  status: string;
  createdAt: string | null;
  finishedAt: string | null;
  errorMessage: string | null;
  summary: string;
  stats: Record<string, unknown>;
}

export interface RadarCandidateIntelligenceStatus {
  candidateId: string | null;
  isRunning: boolean;
  startedAt: string | null;
  expiresAt: string | null;
  finishedAt: string | null;
  error: string | null;
  errorCode: string | null;
  requestId: string | null;
  taskId: string | null;
  completedAt: string | null;
}

export interface RadarCandidateIntelligenceResponse {
  ok: boolean;
  accepted: boolean;
  alreadyRunning: boolean;
  status: RadarCandidateIntelligenceStatus;
  candidate: RadarCandidate;
}

export interface RadarWorkspacePayload {
  profileKey: string;
  discovery: RadarDiscoveryWorkspaceState;
  enrichment: RadarEnrichmentWorkspaceState;
  jobs: RadarWorkspaceJobsState;
  counts: RadarWorkspaceCounts;
  recentDiscoveryRuns: RadarDiscoveryRun[];
  recentEnrichmentRuns: RadarEnrichmentRun[];
  recentContactSearchTasks: RadarWorkspaceRecentTask[];
  recentDossierTasks: RadarWorkspaceRecentTask[];
}

export interface RadarCandidate {
  id: string;
  companyName: string;
  companyNameZh: string | null;
  companyNameEn: string | null;
  status: "pending_enrichment" | "pending_review" | "candidate" | "excluded";
  website: string | null;
  country: string | null;
  countryIso: string | null;
  countryDisplayName: string | null;
  city: string | null;
  cityNormalized: string | null;
  address: string | null;
  industry: string | null;
  description: string | null;
  confidence: number | null;
  tier: string | null;
  source: string | null;
  sourceUrl: string | null;
  matchReasons: string[];
  approachAngle: string | null;
  dataGaps: string[];
  emails: string[];
  phones: string[];
  reviewNote: string | null;
  excludedReason: string | null;
  importedToType: string | null;
  importedToId: string | null;
  importedAt: string | null;
  importedBy: string | null;
  enrichmentStatus: string | null;
  enrichmentError: string | null;
  lastEnrichedAt: string | null;
  lastDiscoveredAt: string | null;
  opportunities?: Array<{
    title?: string | null;
    stage?: string | null;
    value?: string | null;
    deadline?: string | null;
    relevance?: string | null;
    sourceUrl?: string | null;
  }>;
  intelligence?: {
    fundingSummary?: string | null;
    newsSummary?: string | null;
    competitorsSummary?: string | null;
  };
  updatedAt: string;
  createdAt: string;
}

export interface RadarCandidateListPayload {
  total: number;
  counts: RadarWorkspaceCounts;
  candidates: RadarCandidate[];
}

export class RadarApiError extends Error {
  status: number;
  code: string | null;
  detail: unknown;

  constructor(message: string, options: { status: number; code?: string | null; detail?: unknown }) {
    super(message);
    this.name = 'RadarApiError';
    this.status = options.status;
    this.code = options.code ?? null;
    this.detail = options.detail;
  }
}

import { getApiBaseUrl } from '@/lib/api-base';

const RADAR_API_TIMEOUT_MS = 15000;

function getPythonServiceBaseUrl(): string {
  return getApiBaseUrl() || 'http://127.0.0.1:18900';
}

function getRadarApiUrl(path: string): string {
  return `${getPythonServiceBaseUrl()}/api/radar/${path}`;
}

async function readRadarApiError(response: Response): Promise<{ message: string; code: string | null; detail: unknown }> {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const payload = await response.json().catch(() => null) as { detail?: string | { code?: string; message?: string }; error?: string; message?: string } | null;
    const detail = payload?.detail;
    if (detail && typeof detail === 'object') {
      const message = typeof detail.message === 'string' ? detail.message : `Radar API error: ${response.status}`;
      const code = typeof detail.code === 'string' ? detail.code : null;
      return { message, code, detail };
    }
    const message = (typeof detail === 'string' ? detail : null) || payload?.error || payload?.message;
    if (message) {
      return { message, code: null, detail: payload };
    }
  }

  const text = await response.text().catch(() => '');
  return { message: text || `Radar API error: ${response.status}`, code: null, detail: text };
}

async function requestRadar<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), RADAR_API_TIMEOUT_MS);

  let response: Response;

  try {
    response = await fetch(getRadarApiUrl(path), {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
      cache: init?.cache ?? 'no-store',
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new RadarApiError('Radar 服务响应超时，请稍后重试', {
        status: 408,
        code: 'RADAR_API_TIMEOUT',
        detail: { path, timeoutMs: RADAR_API_TIMEOUT_MS },
      });
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const error = await readRadarApiError(response);
    throw new RadarApiError(error.message, { status: response.status, code: error.code, detail: error.detail });
  }

  return response.json() as Promise<T>;
}

export function getRadarWorkspace(): Promise<RadarWorkspacePayload> {
  return requestRadar<RadarWorkspacePayload>("workspace");
}

export function updateRadarDiscoverySettings(input: {
  enabled?: boolean;
  intervalMinutes?: number;
}): Promise<RadarWorkspacePayload> {
  return requestRadar<RadarWorkspacePayload>("workspace/discovery-settings", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function runRadarDiscovery(): Promise<{ queued: boolean; taskId: string | null; run: RadarDiscoveryRun | null }> {
  return requestRadar<{ queued: boolean; taskId: string | null; run: RadarDiscoveryRun | null }>("workspace/discovery/run", {
    method: "POST",
  });
}

export function listRadarCandidates(input?: { status?: string; search?: string; tier?: "A" | "B" | "C"; limit?: number; offset?: number }) {
  const query = new URLSearchParams();
  if (input?.status) query.set("status", input.status);
  if (input?.search) query.set("search", input.search);
  if (input?.tier) query.set("tier", input.tier);
  if (input?.limit) query.set("limit", String(input.limit));
  if (typeof input?.offset === "number") query.set("offset", String(input.offset));
  const suffix = query.toString();
  return requestRadar<RadarCandidateListPayload>(`candidates${suffix ? `?${suffix}` : ""}`);
}

export function getRadarCandidate(candidateId: string) {
  return requestRadar<RadarCandidate>(`candidates/${candidateId}`);
}

export function updateRadarCandidate(
  candidateId: string,
  input: {
    company_name?: string;
    website?: string;
    country?: string;
    city?: string;
    address?: string;
    industry?: string;
    description?: string;
    approach_angle?: string;
    review_note?: string;
    tier?: "A" | "B" | "C" | null;
    emails?: string[];
    phones?: string[];
  }
) {
  return requestRadar<RadarCandidate>(`candidates/${candidateId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function reviewRadarCandidate(
  candidateId: string,
  input: { status: RadarCandidate["status"]; note?: string; reason?: string }
) {
  return requestRadar<RadarCandidate>(`candidates/${candidateId}/review`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function enrichRadarCandidate(candidateId: string) {
  return requestRadar<RadarCandidateIntelligenceResponse>(`candidates/${candidateId}/enrich`, {
    method: "POST",
  });
}

export function getRadarCandidateIntelligenceStatus(candidateId: string) {
  return requestRadar<RadarCandidateIntelligenceStatus>(`candidates/${candidateId}/enrich-status`);
}

export function deleteRadarCandidates(candidateIds: string[]) {
  return requestRadar<{ deletedCount: number; deletedIds: string[]; missingIds: string[] }>("candidates/batch-delete", {
    method: "POST",
    body: JSON.stringify({ ids: candidateIds }),
  });
}