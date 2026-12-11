import { describe, expect, it } from 'vitest';
import { parseTopicItemId, findContentMapItem, normalizeTopicClusterContent } from '../topic-cluster.js';

describe('topic-cluster', () => {
  it('parseTopicItemId 合法返回下标，非法格式抛错', () => {
    expect(parseTopicItemId('0:2')).toEqual({ clusterIndex: 0, itemIndex: 2 });
    expect(() => parseTopicItemId('0')).toThrow(/invalid topic item id/);
    expect(() => parseTopicItemId('x:y')).toThrow(/invalid topic item id/);
  });

  it('findContentMapItem 按 clusterIndex:itemIndex 定位并补全元数据', () => {
    const content = {
      topicCluster: {
        clusters: [
          {
            clusterName: '簇A',
            pillar: '支柱',
            contentMap: [{ title: '条目', mustUseEvidenceIds: ['e1', 'e2'], suggestedDistributionTargets: ['公众号'] }],
          },
        ],
      },
    };
    const item = findContentMapItem(content, '0:0');
    expect(item).not.toBeNull();
    expect(item?.title).toBe('条目');
    expect(item?.clusterIndex).toBe(0);
    expect(item?.itemIndex).toBe(0);
    expect(item?.pillar).toBe('支柱');
    expect(item?.mustUseEvidenceIds).toEqual(['e1', 'e2']);
    expect(item?.suggestedDistributionTargets).toEqual(['公众号']);
  });

  it('findContentMapItem：非法 id / 越界 / 缺结构返回 null', () => {
    expect(findContentMapItem({}, 'bad')).toBeNull();
    expect(findContentMapItem({ topicCluster: {} }, '0:0')).toBeNull();
    expect(findContentMapItem({ topicCluster: { clusters: [] } }, '5:0')).toBeNull();
  });

  it('normalizeTopicClusterContent：缺 topicCluster 抛错；正常规范化数组字段', () => {
    expect(() => normalizeTopicClusterContent({})).toThrow(/topicCluster is required/);
    const out = normalizeTopicClusterContent({
      topicCluster: {
        customerUnderstanding: ['  客户痛点 ', ''],
        clusters: [
          {
            contentMap: [
              { title: 'x', mustUseEvidenceIds: ['a', '', 'b'], suggestedDistributionTargets: [' 知乎 '] },
            ],
          },
        ],
      },
      openQuestions: ['  q1 '],
      confidence: 0.8,
      assumptions: ['设1'],
      evidenceIds: ['ev1'],
    });
    expect(out.confidence).toBe(0.8);
    const cluster = out.topicCluster.clusters[0] as Record<string, unknown>;
    const item = (cluster.contentMap as Record<string, unknown>[])[0];
    expect(item.mustUseEvidenceIds).toEqual(['a', 'b']);
    expect(item.suggestedDistributionTargets).toEqual(['知乎']);
    expect(out.openQuestions).toEqual(['q1']);
  });
});
