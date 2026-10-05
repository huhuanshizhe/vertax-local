import type { Logger } from '@nestjs/common';

/** Provider billing / quota / rate-limit — soft-skip, do not treat as hard failures. */
export function isProviderQuotaOrBillingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (/\bHTTP\s*402\b/i.test(msg) || /\bHTTP\s*429\b/i.test(msg)) return true;
  if (
    lower.includes('pay-as-you-go') ||
    lower.includes('unpaid') ||
    lower.includes('account is currently disabled') ||
    lower.includes('payment method') ||
    lower.includes('insufficient_quota') ||
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('quota exceeded') ||
    lower.includes('credits')
  ) {
    return true;
  }
  return false;
}

export function logSearchProviderFailure(logger: Logger, label: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  if (isProviderQuotaOrBillingError(err)) {
    logger.debug(`${label} (quota/billing skipped): ${msg.slice(0, 180)}`);
    return;
  }
  logger.warn(`${label}: ${msg}`);
}
