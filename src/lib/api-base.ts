/**
 * Nest API base URL.
 * - Dev: NEXT_PUBLIC_BACKEND_URL（默认 http://127.0.0.1:18900）
 * - Prod (same-origin Nest SPA): empty string → relative `/api/...`
 */
export function getApiBaseUrl(): string {
  const configured = import.meta.env.NEXT_PUBLIC_BACKEND_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');

  // Production build served by Nest on :3375 — same origin
  if (import.meta.env.PROD) return '';

  return 'http://127.0.0.1:18900';
}

export function apiUrl(path: string): string {
  const base = getApiBaseUrl();
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${base}${p}`;
}

/** @deprecated use getApiBaseUrl */
export function getPythonServiceBaseUrl(): string {
  return getApiBaseUrl() || 'http://127.0.0.1:18900';
}

/** @deprecated use getApiBaseUrl */
export function getNodeServiceBaseUrl(): string {
  return getApiBaseUrl() || 'http://127.0.0.1:18900';
}
