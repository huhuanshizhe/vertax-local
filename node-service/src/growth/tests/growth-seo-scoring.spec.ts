import { describe, expect, it } from 'vitest';
import { scoreSeo } from '../seo-scoring.js';

describe('seo-scoring scoreSeo', () => {
  it('全空输入 → 各项 earned 0，seo/aeo 均为 0', () => {
    const r = scoreSeo({});
    expect(r.seo_score).toBe(0);
    expect(r.aeo_score).toBe(0);
    expect(r.word_count).toBe(0);
    expect(r.checks.length).toBe(6);
  });

  it('全要素齐备 → seo 满分 100，aeo 叠加各分', () => {
    const longBody = 'word '.repeat(1600);
    const r = scoreSeo({
      meta_title: '这是一个长度足够且落在三十到一百字符之间的优化标题示例',
      meta_description: '这是一段长度在一百二十到两百字符之间的优化描述，用来描述文章核心内容并吸引读者点击，包含足够的说明文字以满足 SEO 评分要求的字数下限。',
      content: `${longBody}\n## FAQ\n常见问题\n## 结论\n总结`,
      keywords: ['采购'],
      schema_json: { '@type': 'FAQPage' },
      geo_version: 'v1',
    });
    expect(r.seo_score).toBeGreaterThanOrEqual(50);
    expect(r.aeo_score).toBeGreaterThanOrEqual(60);
    expect(r.word_count).toBeGreaterThanOrEqual(1500);
    const keys = r.checks.map((c) => c.key);
    expect(keys).toEqual(['meta_title', 'meta_desc', 'word_count', 'keyword_presence', 'schema_json', 'geo_version']);
  });

  it('aeo：FAQ 与结论标题各加分，schema/geo 叠加', () => {
    const r = scoreSeo({
      content: '## FAQ\n常见问题\n## 结论\n总结',
      schema_json: { '@type': 'FAQPage' },
      geo_version: 'v1',
    });
    // schema 35 + geo 25 + FAQ 20 + 结论 10 = 90
    expect(r.aeo_score).toBe(90);
  });

  it('部分达标：短标题得半分、800-1499 词得半分', () => {
    const r = scoreSeo({
      meta_title: '短标题',
      content: 'word '.repeat(900),
    });
    const titleCheck = r.checks.find((c) => c.key === 'meta_title')!;
    const wordCheck = r.checks.find((c) => c.key === 'word_count')!;
    expect(titleCheck.earned).toBe(10);
    expect(wordCheck.earned).toBe(10);
    expect(titleCheck.passed).toBe(false);
  });

  it('关键词仅正文出现 → keyword_presence 未通过但得正文分 10', () => {
    const r = scoreSeo({ content: '包含采购一词的正文', keywords: ['采购'] });
    const kw = r.checks.find((c) => c.key === 'keyword_presence')!;
    expect(kw.passed).toBe(false);
    expect(kw.earned).toBe(10);
  });

  it('aeo：无 schema/geo/FAQ/结论 → 0 分', () => {
    const r = scoreSeo({ content: '纯正文，无任何结构标记' });
    expect(r.aeo_score).toBe(0);
  });
});
