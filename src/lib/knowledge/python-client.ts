import type { EvidenceItem, EvidenceListFilters, EvidenceListResponse, EvidenceTypeValue } from '@/types/evidence';
import type { PipelineStatus } from '@/lib/knowledge/pipeline';
import { getApiBaseUrl } from '@/lib/api-base';

export function getPythonServiceBaseUrl(): string {
  return getApiBaseUrl() || 'http://127.0.0.1:18900';
}

export function getPythonServiceUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${getPythonServiceBaseUrl()}${normalizedPath}`;
}

function buildHeaders(init?: RequestInit): Headers {
  const headers = new Headers(init?.headers);
  if (!(init?.body instanceof FormData) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return headers;
}

export async function fetchPythonApi(path: string, init?: RequestInit): Promise<Response> {
  return fetch(getPythonServiceUrl(path), {
    ...init,
    headers: buildHeaders(init),
    cache: init?.cache ?? 'no-store',
  });
}

export async function readPythonApiError(response: Response, fallbackMessage: string): Promise<string> {
  const contentType = response.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    const payload = await response.json().catch(() => null) as { detail?: string; error?: string; message?: string } | null;
    const message = payload?.detail || payload?.error || payload?.message;
    if (message) {
      return message;
    }
  }

  const text = await response.text().catch(() => '');
  return text || fallbackMessage;
}

export async function fetchPythonJson<T>(path: string, init?: RequestInit, fallbackMessage?: string): Promise<T> {
  const response = await fetchPythonApi(path, init);
  if (!response.ok) {
    throw new Error(await readPythonApiError(response, fallbackMessage || `Python API ????: ${response.status}`));
  }
  return response.json() as Promise<T>;
}

export interface PythonServiceHealth {
  status?: string;
  ok?: boolean;
  service?: string;
  port?: number;
  desktopMode?: boolean;
  sqlite?: string;
}

export async function getPythonServiceHealth(): Promise<PythonServiceHealth> {
  return fetchPythonJson<PythonServiceHealth>('/health', { method: 'GET' }, '?? Python ??????');
}

export async function getKnowledgePipelineStatus(): Promise<PipelineStatus> {
  const payload = await fetchPythonJson<Partial<PipelineStatus> & {
    counts?: PipelineStatus['counts'] & { lastUpdatedAt?: string | Date | null };
  }>('/api/kb/header-status', undefined, '??????????');

  const steps = Array.isArray(payload.steps) ? payload.steps : [];
  const counts = payload.counts ?? {
    assetsTotal: 0,
    assetsProcessing: 0,
    assetsParsed: 0,
    assetsFailed: 0,
    evidenceCount: 0,
    companyProfileExists: false,
    companyProfileHasContent: false,
    personasCount: 0,
    guidelinesCount: 0,
    lastUpdatedAt: null,
  };

  return {
    steps,
    rawCounts: payload.rawCounts,
    currentStep: typeof payload.currentStep === 'number' ? payload.currentStep : 1,
    counts: {
      ...counts,
      lastUpdatedAt: counts.lastUpdatedAt ? new Date(counts.lastUpdatedAt as string | Date) : null,
    },
  } satisfies PipelineStatus;
}

export interface ParserEngineStats {
  online: boolean;
  configured: boolean;
  service?: string | null;
  message?: string | null;
  mode?: string | null;
  hostname?: string | null;
  timestamp?: string | null;
  error?: string | null;
}

export async function getParserEngineStats(): Promise<ParserEngineStats> {
  return fetchPythonJson<ParserEngineStats>(
    '/api/kb/parser-stats',
    { method: 'GET' },
    '??????????',
  );
}

export async function listKnowledgeEvidences(
  filters: EvidenceListFilters = {},
  pagination: { page: number; pageSize: number } = { page: 1, pageSize: 20 },
): Promise<EvidenceListResponse> {
  const params = new URLSearchParams();
  params.set('page', String(pagination.page));
  params.set('page_size', String(pagination.pageSize));
  if (filters.type) params.set('type', filters.type);
  if (filters.documentId) params.set('document_id', filters.documentId);
  if (filters.search) params.set('search', filters.search);

  return fetchPythonJson<EvidenceListResponse>(
    `/api/kb/evidence/list?${params.toString()}`,
    { method: 'GET' },
    '????????',
  );
}

export async function getKnowledgeEvidence(id: string): Promise<EvidenceItem> {
  return fetchPythonJson<EvidenceItem>(
    `/api/kb/evidence/${encodeURIComponent(id)}`,
    { method: 'GET' },
    '????????',
  );
}

export async function retryKnowledgeEvidenceExtraction(documentId: string): Promise<{ queued: boolean; document_id: string; task_id?: string }> {
  return fetchPythonJson<{ queued: boolean; document_id: string; task_id?: string }>(
    '/api/kb/evidence/extract',
    {
      method: 'POST',
      body: JSON.stringify({ document_id: documentId }),
    },
    '????????',
  );
}

export async function updateKnowledgeEvidence(
  id: string,
  patch: {
    title?: string;
    content?: string;
    type?: EvidenceTypeValue;
    tags?: string[];
    status?: string;
  },
): Promise<EvidenceItem> {
  return fetchPythonJson<EvidenceItem>(
    `/api/kb/evidence/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
    '??????',
  );
}

export async function deleteKnowledgeEvidence(id: string): Promise<void> {
  const response = await fetchPythonApi(`/api/kb/evidence/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    throw new Error(await readPythonApiError(response, '??????'));
  }
}

export async function deleteKnowledgeEvidences(ids: string[]): Promise<number> {
  const response = await fetchPythonApi('/api/kb/evidence', {
    method: 'DELETE',
    body: JSON.stringify({ document_ids: ids }),
  });

  if (!response.ok) {
    throw new Error(await readPythonApiError(response, '????????'));
  }

  const payload = await response.json() as { count?: number };
  return payload.count ?? ids.length;
}
