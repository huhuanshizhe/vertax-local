import { describe, expect, it } from 'vitest';
import { optimizeGeoText, optimizeSeoMetaFields } from '../content-generate.js';
import { hasLlmKey } from '../../common/testing/index.js';

const runLive = hasLlmKey();

const SAMPLE_ARTICLE = `Robotic arms have become a standard component in modern automotive assembly lines. A typical six-axis industrial robot arm can repeat the same welding, painting, or handling task within a tolerance of 0.05 millimeters. Manufacturers deploy these arms to reduce workplace injuries, lower labor cost, and improve consistent quality. Over the past decade the average payback period for an industrial robot arm investment has fallen from seven years to under four years. The systems integrate with programmable logic controllers and computer vision to adapt to mixed-model production lines. Data on throughput, cycle time, and failure rates are logged continuously and analyzed by plant engineering teams to schedule preventive maintenance.`;

describe('content-generate LLM 真跑（守门：无 key 跳过）', () => {
  it.skipIf(!runLive)('optimizeGeoText：返回 ≥80 词的 GEO 中性摘要', async () => {
    const geo = await optimizeGeoText(SAMPLE_ARTICLE);
    expect(typeof geo).toBe('string');
    expect(geo.trim().length).toBeGreaterThan(0);
    const words = geo.match(/\b\w+\b/g)?.length ?? 0;
    expect(words).toBeGreaterThanOrEqual(80);
  }, 180_000);

  it.skipIf(!runLive)('optimizeSeoMetaFields：标题≤100、描述≤200、keywords 非空', async () => {
    const out = await optimizeSeoMetaFields({
      keyword: 'industrial robot arm',
      meta_title: 'Industrial Robot Arm for Automotive Assembly',
      meta_description: 'Six-axis robotic arms for welding and handling on car assembly lines.',
      article_excerpt: SAMPLE_ARTICLE,
      fallback_keywords: ['robot arm', 'automation'],
    });
    expect(out.meta_title.length).toBeLessThanOrEqual(100);
    expect(out.meta_description.length).toBeLessThanOrEqual(200);
    expect(out.keywords.length).toBeGreaterThan(0);
  }, 120_000);
});
