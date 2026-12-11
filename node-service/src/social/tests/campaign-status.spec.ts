import { describe, expect, it } from 'vitest';
import { computeCampaignStatus, CAMPAIGN_DATE_LOCKED_STATUSES, CAMPAIGN_REFRESH_STATUSES } from '../campaign-status.js';

const at = (ymd: string) => new Date(`${ymd}T12:00:00`);

describe('computeCampaignStatus 生命周期推导', () => {
  it('缺开始或结束日期返回 draft', () => {
    expect(computeCampaignStatus(null, '2026-12-30')).toBe('draft');
    expect(computeCampaignStatus('2026-12-20', undefined)).toBe('draft');
  });

  it('当前晚于结束日期返回 ended', () => {
    expect(computeCampaignStatus('2026-12-20', '2026-12-30', at('2026-12-31'))).toBe('ended');
  });

  it('当前落在起止区间内返回 active', () => {
    expect(computeCampaignStatus('2026-12-20', '2026-12-30', at('2026-12-25'))).toBe('active');
    expect(computeCampaignStatus('2026-12-20', '2026-12-30', at('2026-12-20'))).toBe('active');
  });

  it('开始前 2 天内返回 upcoming，更早返回 pending', () => {
    expect(computeCampaignStatus('2026-12-20', '2026-12-30', at('2026-12-19'))).toBe('upcoming');
    expect(computeCampaignStatus('2026-12-20', '2026-12-30', at('2026-12-14'))).toBe('pending');
  });

  it('常量集合与刷新状态枚举正确', () => {
    expect(CAMPAIGN_DATE_LOCKED_STATUSES).toEqual(new Set(['upcoming', 'active', 'ended']));
    expect([...CAMPAIGN_REFRESH_STATUSES]).toEqual(['pending', 'upcoming', 'active']);
  });
});
