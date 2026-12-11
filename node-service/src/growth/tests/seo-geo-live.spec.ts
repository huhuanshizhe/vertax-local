import { describe, expect, it } from 'vitest';
import { runSeoGeoPipeline } from '../seo-geo-pipeline.js';
import { hasLlmKey } from '../../common/testing/index.js';

const runLive = hasLlmKey();

/**
 * runSeoGeoPipeline 五段主流程真跑（用户已授权少量 token）。
 * ctx 纯输入，step2 SERP 走 Exa（无 key 软降为空，不阻塞）。
 * 无 OPENAI/LLM key 时自动 skip。
 */
describe('growth runSeoGeoPipeline 五段主流程真跑（守门：无 key 跳过）', () => {
  it.skipIf(!runLive)(
    'keyword→SERP→文章→最终输出→GEO 摘要，返回完整 PipelinePackage',
    async () => {
      const pkg = await runSeoGeoPipeline({
        keyword: 'six-axis industrial welding robot arm for automotive manufacturing',
        company_context: { name: 'Vertax Robotics', market: 'European auto parts buyers' },
      });

      expect(typeof pkg.primary_keyword).toBe('string');
      expect(pkg.primary_keyword.trim().length).toBeGreaterThan(0);

      expect(pkg.meta_title.trim().length).toBeGreaterThan(0);
      expect(pkg.meta_title.length).toBeLessThanOrEqual(100);

      expect(pkg.meta_description.trim().length).toBeGreaterThan(0);
      expect(pkg.meta_description.length).toBeLessThanOrEqual(200);

      expect(pkg.article.trim().length).toBeGreaterThan(200);
      expect(pkg.geo_version.trim().length).toBeGreaterThan(0);

      expect(['A', 'B', 'C', 'D']).toContain(pkg.framework);
      expect(typeof pkg.keyword_matrix).toBe('object');
      expect(typeof pkg.serp_analysis).toBe('object');
      expect(pkg.word_count).toBeGreaterThan(0);
    },
    300_000,
  );
});
