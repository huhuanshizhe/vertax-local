import type { ContentMapItem, TopicClusterPayload } from "@/lib/growth/python-client";

export function flattenTopicContentDirections(
  content: TopicClusterPayload["content"] | undefined
): ContentMapItem[] {
  const clusters = content?.topicCluster?.clusters;
  if (!Array.isArray(clusters)) return [];

  const items: ContentMapItem[] = [];
  clusters.forEach((cluster, clusterIndex) => {
    if (!cluster || typeof cluster !== "object") return;
    const pillar = String(cluster.pillar || cluster.clusterName || "");
    const contentMap = cluster.contentMap;
    if (!Array.isArray(contentMap)) return;
    contentMap.forEach((item, itemIndex) => {
      if (!item || typeof item !== "object" || !item.title) return;
      items.push({
        ...item,
        pillar,
        clusterIndex,
        itemIndex,
      });
    });
  });
  return items;
}

export function toTopicItemId(item: Pick<ContentMapItem, "clusterIndex" | "itemIndex">): string {
  return `${item.clusterIndex}:${item.itemIndex}`;
}

export function parseTopicItemId(topicItemId: string): { clusterIndex: number; itemIndex: number } | null {
  const parts = topicItemId.split(":");
  if (parts.length !== 2) return null;
  const clusterIndex = Number(parts[0]);
  const itemIndex = Number(parts[1]);
  if (!Number.isInteger(clusterIndex) || !Number.isInteger(itemIndex)) return null;
  return { clusterIndex, itemIndex };
}

export function filterDirectionsByRole(items: ContentMapItem[], personaRef: string): ContentMapItem[] {
  const ref = personaRef.trim();
  if (!ref) return [];
  return items.filter((item) => item.targetRole === ref);
}

export function formatDirectionLabel(item: ContentMapItem): string {
  const parts = [item.title, item.funnel, item.pillar].filter(Boolean);
  return parts.join(" · ");
}

export function formatDirectionMeta(item: ContentMapItem): string {
  return [item.type, item.funnel, item.pillar].filter(Boolean).join(" · ");
}

export function formatDirectionShortLabel(item: ContentMapItem, maxTitleLength = 52): string {
  const title = String(item.title || "").trim();
  const truncated = title.length > maxTitleLength ? `${title.slice(0, maxTitleLength)}…` : title;
  const meta = formatDirectionMeta(item);
  return meta ? `${truncated} · ${meta}` : truncated;
}

export function findDirectionByTopicItemId(
  items: ContentMapItem[],
  topicItemId: string | null | undefined
): ContentMapItem | null {
  if (!topicItemId) return null;
  const parsed = parseTopicItemId(topicItemId);
  if (!parsed) return null;
  return (
    items.find(
      (item) => item.clusterIndex === parsed.clusterIndex && item.itemIndex === parsed.itemIndex
    ) || null
  );
}
