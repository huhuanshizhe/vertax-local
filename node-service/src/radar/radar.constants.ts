export const DISCOVERY_STATUSES = ['pending_enrichment', 'pending_review', 'candidate', 'excluded'] as const;

export const DISCOVERY_LOCK_TTL_MINUTES = 120;
export const ENRICHMENT_LOCK_TTL_MINUTES = 30;

export const UNLIMITED_LEADS = -1;

export function resolveCandidateTier(tier: string | null | undefined): string {
  const normalized = String(tier || '')
    .trim()
    .toUpperCase();
  if (normalized === 'A' || normalized === 'B' || normalized === 'C') return normalized;
  return 'C';
}
