/**
 * Nest API base URL.
 * - Dev: NEXT_PUBLIC_BACKEND_URL（默认 http://127.0.0.1:18900）
 * - Prod (Nest ServeStatic 同源 :3375): 空串 → 相对 `/api/...`
 *
 * 注意：生产绝不能回退到 :18900。.env.local 里的 NEXT_PUBLIC_BACKEND_URL
 * 常为开发值，Vite 会打进产物；PROD 时忽略。
 */
export function getApiBaseUrl(): string {
  if (import.meta.env.PROD) {
    return '';
  }

  const configured = import.meta.env.NEXT_PUBLIC_BACKEND_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');

  return 'http://127.0.0.1:18900';
}

export function apiUrl(path: string): string {
  const base = getApiBaseUrl();
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${base}${p}`;
}
