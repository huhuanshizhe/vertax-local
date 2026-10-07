import { describe, expect, it } from 'vitest';
import { computeCampaignStatus } from '../src/social/campaign-status.js';

describe('computeCampaignStatus', () => {
  it('draft when missing start or end', () => {
    expect(computeCampaignStatus(null, null)).toBe('draft');
    expect(computeCampaignStatus('2026-10-10T00:00:00+08:00', null)).toBe('draft');
    expect(computeCampaignStatus(null, '2026-10-10T00:00:00+08:00')).toBe('draft');
  });

  it('pending / upcoming / active / ended by Shanghai calendar days', () => {
    const start = '2026-10-10T00:00:00+08:00';
    const end = '2026-10-20T00:00:00+08:00';

    // more than 2 days before start
    expect(computeCampaignStatus(start, end, new Date('2026-10-07T12:00:00+08:00'))).toBe('pending');
    // within 2 days before start (Oct 8, Oct 9)
    expect(computeCampaignStatus(start, end, new Date('2026-10-08T00:00:00+08:00'))).toBe('upcoming');
    expect(computeCampaignStatus(start, end, new Date('2026-10-09T23:00:00+08:00'))).toBe('upcoming');
    // on start / mid / end day
    expect(computeCampaignStatus(start, end, new Date('2026-10-10T00:00:00+08:00'))).toBe('active');
    expect(computeCampaignStatus(start, end, new Date('2026-10-15T12:00:00+08:00'))).toBe('active');
    expect(computeCampaignStatus(start, end, new Date('2026-10-20T23:00:00+08:00'))).toBe('active');
    // after end
    expect(computeCampaignStatus(start, end, new Date('2026-10-21T00:00:00+08:00'))).toBe('ended');
  });
});
