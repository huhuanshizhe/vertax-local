/** SEO / AEO 评分（对齐 Python growth/seo_scoring.py）。 */

export type SeoCheck = {
  key: string;
  label: string;
  passed: boolean;
  score: number;
  earned: number;
  detail: string;
};

export type SeoScoreResult = {
  seo_score: number;
  aeo_score: number;
  checks: SeoCheck[];
  word_count: number;
};

function wordCount(text: string): number {
  return (text || '').match(/\b\w+\b/g)?.length ?? 0;
}

export function scoreSeo(input: {
  meta_title?: string | null;
  meta_description?: string | null;
  content?: string | null;
  keywords?: string[];
  schema_json?: Record<string, unknown> | null;
  geo_version?: string | null;
}): SeoScoreResult {
  const body = input.content || '';
  const words = wordCount(body);
  const hasSchema = Boolean(input.schema_json);
  const hasGeo = Boolean((input.geo_version || '').trim());
  const checks: SeoCheck[] = [];

  const titleLen = (input.meta_title || '').length;
  const titlePass = titleLen >= 30 && titleLen <= 100;
  checks.push({
    key: 'meta_title',
    label: 'Meta Title 长度 (30–100)',
    passed: titlePass,
    score: 20,
    earned: titlePass ? 20 : titleLen > 0 ? 10 : 0,
    detail: titleLen > 0 ? `${titleLen} 字符` : '未填写',
  });

  const descLen = (input.meta_description || '').length;
  const descPass = descLen >= 120 && descLen <= 200;
  checks.push({
    key: 'meta_desc',
    label: 'Meta Description 长度 (120–200)',
    passed: descPass,
    score: 20,
    earned: descPass ? 20 : descLen > 0 ? 10 : 0,
    detail: descLen > 0 ? `${descLen} 字符` : '未填写',
  });

  const wordPass = words >= 1500;
  const wordPartial = words >= 800 && words < 1500;
  checks.push({
    key: 'word_count',
    label: '字数达标 (≥1500 words)',
    passed: wordPass,
    score: 20,
    earned: wordPass ? 20 : wordPartial ? 10 : 0,
    detail: `${words.toLocaleString()} words`,
  });

  const primaryKw = input.keywords?.[0] || '';
  const kwInContent = primaryKw ? body.toLowerCase().includes(primaryKw.toLowerCase()) : false;
  const kwInTitle = primaryKw
    ? (input.meta_title || '').toLowerCase().includes(primaryKw.toLowerCase())
    : false;
  const kwScore = (kwInContent ? 10 : 0) + (kwInTitle ? 5 : 0);
  checks.push({
    key: 'keyword_presence',
    label: '主关键词出现 (内容+标题)',
    passed: kwInContent && kwInTitle,
    score: 15,
    earned: primaryKw ? kwScore : 0,
    detail: primaryKw
      ? `"${primaryKw}" ${kwInContent ? '✓正文' : '✗正文'} ${kwInTitle ? '✓标题' : '✗标题'}`
      : '无关键词',
  });

  checks.push({
    key: 'schema_json',
    label: 'FAQPage JSON-LD',
    passed: hasSchema,
    score: 15,
    earned: hasSchema ? 15 : 0,
    detail: hasSchema ? '已生成' : '未生成',
  });

  checks.push({
    key: 'geo_version',
    label: 'GEO 优化版本',
    passed: hasGeo,
    score: 10,
    earned: hasGeo ? 10 : 0,
    detail: hasGeo ? '已生成' : '未生成',
  });

  const seoScore = checks.reduce((sum, item) => sum + item.earned, 0);

  const faqInContent = /#{1,3}\s*(FAQ|常见问题|Frequently Asked)/i.test(body);
  const hasConclusion = /#{1,3}\s*(结论|总结|Conclusion|Summary)/i.test(body);
  let aeoScore = 0;
  if (hasSchema) aeoScore += 35;
  if (hasGeo) aeoScore += 25;
  if (faqInContent) aeoScore += 20;
  if (hasConclusion) aeoScore += 10;
  if (kwInContent) aeoScore += 10;

  return {
    seo_score: seoScore,
    aeo_score: aeoScore,
    checks,
    word_count: words,
  };
}
