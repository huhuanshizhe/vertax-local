import { describe, expect, it } from 'vitest';
import {
  normalizeTargetRegions,
  expandToIsoCodes,
  isoToNameEn,
  resolveCountry,
  listTargetRegionOptions,
  formatTargetRegionPromptList,
} from '../target-regions.js';

describe('target-regions 纯函数', () => {
  it('normalizeTargetRegions：非数组→[]，保留 region key，ISO 大写化，去重，丢弃非法', () => {
    expect(normalizeTargetRegions(null)).toEqual([]);
    expect(normalizeTargetRegions(['southeast_asia', 'us', 'US', '  ', 'xx', 123])).toEqual([
      'southeast_asia',
      'US',
    ]);
  });

  it('expandToIsoCodes：region 展开为 ISO，单 ISO 保留，去重，丢弃非法', () => {
    expect(expandToIsoCodes('nope')).toEqual([]);
    const sea = expandToIsoCodes(['southeast_asia']);
    expect(sea).toContain('TH');
    expect(sea).toContain('SG');
    const single = expandToIsoCodes(['jp']);
    expect(single).toEqual(['JP']);
    // 重复 ISO 去重
    expect(expandToIsoCodes(['US', 'us'])).toEqual(['US']);
  });

  it('isoToNameEn：已知 ISO 返回英文名，未知回退原值，空回退 US', () => {
    expect(isoToNameEn('DE')).toBe('Germany');
    expect(isoToNameEn('ZZ')).toBe('ZZ');
    expect(isoToNameEn('')).toBe('United States');
  });

  it('resolveCountry：ISO 直返、别名/中英文名匹配、未知回退 [null,raw]、空→[null,null]', () => {
    expect(resolveCountry('US')).toEqual(['US', '美国']);
    expect(resolveCountry('usa')).toEqual(['US', '美国']);
    expect(resolveCountry('美国')).toEqual(['US', '美国']);
    expect(resolveCountry('uk')).toEqual(['GB', '英国']);
    expect(resolveCountry('Germany')).toEqual(['DE', '德国']);
    expect(resolveCountry('火星')).toEqual([null, '火星']);
    expect(resolveCountry('')).toEqual([null, null]);
    expect(resolveCountry(null)).toEqual([null, null]);
  });

  it('listTargetRegionOptions 同时含 region 与 country 两类；prompt 列表含两类行', () => {
    const opts = listTargetRegionOptions();
    expect(opts.some((o) => o.kind === 'region')).toBe(true);
    expect(opts.some((o) => o.kind === 'country')).toBe(true);
    const prompt = formatTargetRegionPromptList();
    expect(prompt).toContain('southeast_asia');
    expect(prompt).toContain('"US"');
  });
});
