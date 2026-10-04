/** Topic cluster normalize helpers（对齐 Python growth/topic_cluster.py）。 */

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function normalizeTopicClusterContent(raw: Record<string, unknown>): Record<string, unknown> {
  const topicCluster = raw.topicCluster;
  if (!topicCluster || typeof topicCluster !== 'object' || Array.isArray(topicCluster)) {
    throw new Error('topicCluster is required');
  }
  const tc = topicCluster as Record<string, unknown>;
  const clusters: Record<string, unknown>[] = [];
  for (const cluster of asList(tc.clusters)) {
    if (!cluster || typeof cluster !== 'object' || Array.isArray(cluster)) continue;
    const c = cluster as Record<string, unknown>;
    const contentMap: Record<string, unknown>[] = [];
    for (const item of asList(c.contentMap)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const it = item as Record<string, unknown>;
      contentMap.push({
        ...it,
        mustUseEvidenceIds: asStrings(it.mustUseEvidenceIds),
        suggestedDistributionTargets: asStrings(it.suggestedDistributionTargets),
      });
    }
    clusters.push({ ...c, contentMap });
  }

  return {
    topicCluster: {
      ...tc,
      customerUnderstanding: asStrings(tc.customerUnderstanding),
      buyerUnderstanding: asStrings(tc.buyerUnderstanding),
      questionDirections: asList(tc.questionDirections),
      publishingDirections: asList(tc.publishingDirections),
      clusters,
    },
    openQuestions: asStrings(raw.openQuestions),
    confidence: raw.confidence ?? null,
    assumptions: asStrings(raw.assumptions),
    evidenceIds: asStrings(raw.evidenceIds),
    lastSyncedAt: raw.lastSyncedAt ?? null,
  };
}
