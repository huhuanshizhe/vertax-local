import { describe, expect, it } from 'vitest';
import { isProviderQuotaOrBillingError } from '../provider-errors.js';

describe('isProviderQuotaOrBillingError', () => {
  it('识别 402/429 与配额账单类关键词', () => {
    expect(isProviderQuotaOrBillingError(new Error('HTTP 402 Payment Required'))).toBe(true);
    expect(isProviderQuotaOrBillingError('HTTP 429 Too Many Requests')).toBe(true);
    expect(isProviderQuotaOrBillingError('insufficient_quota')).toBe(true);
    expect(isProviderQuotaOrBillingError('rate limit exceeded')).toBe(true);
    expect(isProviderQuotaOrBillingError('quota exceeded, top up credits')).toBe(true);
    expect(isProviderQuotaOrBillingError('pay-as-you-go disabled')).toBe(true);
  });

  it('普通错误返回 false', () => {
    expect(isProviderQuotaOrBillingError(new Error('ETIMEDOUT connection timeout'))).toBe(false);
    expect(isProviderQuotaOrBillingError('internal server error')).toBe(false);
    expect(isProviderQuotaOrBillingError(null)).toBe(false);
  });
});
