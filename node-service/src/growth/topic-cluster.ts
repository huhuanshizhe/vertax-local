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

export function parseTopicItemId(topicItemId: string): { clusterIndex: number; itemIndex: number } {
  const parts = String(topicItemId || '').split(':');
  if (parts.length !== 2) throw new Error('invalid topic item id');
  const clusterIndex = Number(parts[0]);
  const itemIndex = Number(parts[1]);
  if (!Number.isInteger(clusterIndex) || !Number.isInteger(itemIndex)) {
    throw new Error('invalid topic item id');
  }
  return { clusterIndex, itemIndex };
}

/** 按 `clusterIndex:itemIndex` 定位 contentMap 项（对齐 Python find_content_map_item）。 */
export function findContentMapItem(
  content: Record<string, unknown>,
  topicItemId: string,
): Record<string, unknown> | null {
  let clusterIndex: number;
  let itemIndex: number;
  try {
    ({ clusterIndex, itemIndex } = parseTopicItemId(topicItemId));
  } catch {
    return null;
  }

  const topicCluster = content.topicCluster;
  if (!topicCluster || typeof topicCluster !== 'object' || Array.isArray(topicCluster)) return null;
  const clusters = asList((topicCluster as Record<string, unknown>).clusters);
  const cluster = clusters[clusterIndex];
  if (!cluster || typeof cluster !== 'object' || Array.isArray(cluster)) return null;
  const c = cluster as Record<string, unknown>;
  const contentMap = asList(c.contentMap);
  const item = contentMap[itemIndex];
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;

  return {
    ...(item as Record<string, unknown>),
    pillar: (item as Record<string, unknown>).pillar ?? c.pillar ?? c.clusterName ?? '',
    clusterIndex,
    itemIndex,
    mustUseEvidenceIds: asStrings((item as Record<string, unknown>).mustUseEvidenceIds),
    suggestedDistributionTargets: asStrings(
      (item as Record<string, unknown>).suggestedDistributionTargets,
    ),
  };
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
