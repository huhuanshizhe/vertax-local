import { describe, expect, it } from 'vitest';
import { generateCampaignName, generateCampaignTheme, generateCampaignAudience } from '../campaign-ai.js';
import { hasLlmKey } from '../../common/testing/index.js';

const runLive = hasLlmKey();

/**
 * 营销活动字段 LLM 真跑（用户已授权花少量 token）；无 key 自动 skip。
 * 仅验 LLM 结构化产出可解析、非空；外网 API 不在此测。
 */
describe('campaign-ai LLM 真跑（守门：无 key 跳过）', () => {
  it.skipIf(!runLive)('generateCampaignName 返回名称与备选', async () => {
    const r = await generateCampaignName({
      strategy: { name: 'B2B 获客工具', description: '面向制造业采购的线索管理' },
      platforms: ['LinkedIn'],
    });
    expect(r.name).toBeTruthy();
    expect(Array.isArray(r.alternatives)).toBe(true);
    expect(r.alternatives.length).toBeGreaterThan(0);
  });

  it.skipIf(!runLive)('generateCampaignTheme 返回主题', async () => {
    const r = await generateCampaignTheme({ description: '推广一款 B2B 线索自动发现工具' });
    expect(r.theme).toBeTruthy();
    expect(r.theme.length).toBeGreaterThan(0);
  });

  it.skipIf(!runLive)('generateCampaignAudience 返回受众描述', async () => {
    const r = await generateCampaignAudience({ strategy: { targetAudience: '制造业采购负责人' } });
    expect(r.audience).toBeTruthy();
    expect(r.audience.length).toBeGreaterThan(0);
  });
});
