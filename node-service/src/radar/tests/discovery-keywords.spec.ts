import { describe, expect, it } from 'vitest';
import {
  selectKeywordsForRun,
  sampleDiscoveryCountries,
  composeLocalSearchQuery,
  generateDiscoveryKeywords,
} from '../discovery-keywords.js';
import { hasLlmKey } from '../../common/testing/index.js';

const runLive = hasLlmKey();

describe('discovery-keywords 纯函数', () => {
  it('selectKeywordsForRun：空池返回 []；非空按限选取且同 seed 稳定', () => {
    expect(selectKeywordsForRun([], 'seed', 3)).toEqual([]);
    const pool = ['alpha', 'beta', 'gamma', 'delta'];
    const a = selectKeywordsForRun(pool, 's1', 2);
    const b = selectKeywordsForRun(pool, 's1', 2);
    expect(a).toEqual(b);
    expect(a.length).toBe(2);
    expect(new Set([...a, ...b]).size).toBeGreaterThan(0);
  });

  it('sampleDiscoveryCountries：count<=0 返回 []；无 regions 回退 US；数量达标', () => {
    expect(sampleDiscoveryCountries({}, 'seed', 0)).toEqual([]);
    const one = sampleDiscoveryCountries({}, 'seed', 1);
    expect(one).toEqual(['US']);
    const three = sampleDiscoveryCountries({ targetRegions: ['southeast_asia'] }, 'seed', 3);
    expect(three.length).toBe(3);
  });

  it('composeLocalSearchQuery：拼接关键词、国家名与中国排除后缀', () => {
    const q = composeLocalSearchQuery('robot arm', 'DE');
    expect(q).toContain('robot arm');
    expect(q).toContain('Germany');
    expect(q).toContain('-China');
  });
});

describe('generateDiscoveryKeywords LLM 真跑（守门：无 key 跳过）', () => {
  it.skipIf(!runLive)('返回关键词池与 meta，失败亦有回退非空', async () => {    const [keywords, meta] = await generateDiscoveryKeywords(
      {
        coreProducts: [{ name: 'industrial robot arm' }],
        targetIndustries: [{ name: 'automotive manufacturing' }],
        companyIntro: '面向汽车厂的工业机器人供应商。',
      },
      'test-seed-001',
    );
    expect(Array.isArray(keywords)).toBe(true);
    expect(keywords.length).toBeGreaterThan(0);
    expect(meta).toBeDefined();
    expect(meta.source === 'llm' || meta.source === 'fallback').toBe(true);
  }, 120_000);
});
