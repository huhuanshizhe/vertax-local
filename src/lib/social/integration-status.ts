import {
  isApiUnsupportedPlatform,
  SOCIAL_INTEGRATION_PLATFORM_IDS,
  SOCIAL_INTEGRATION_PLATFORM_LABELS,
} from "@/lib/social/platforms";
import {
  getCachedPublishConfigStatuses,
  PUBLISH_CONFIG_PLATFORM_IDS,
  PUBLISH_CONFIG_PLATFORM_LABELS,
  upsertCachedPublishConfigStatus,
} from "@/lib/social/publish-config-status-cache";
import type { SocialConnectStatus } from "@/lib/social/python-client";

export type IntegrationStatusMap = Record<string, SocialConnectStatus>;

const PLATFORM_LABELS: Record<string, string> = {
  ...SOCIAL_INTEGRATION_PLATFORM_LABELS,
  ...PUBLISH_CONFIG_PLATFORM_LABELS,
};

/** @deprecated 发布已统一浏览器路径；保留标签仅供 API 配置页展示 */
export function getIntegrationModeLabel(mode: "browser" | "api"): string {
  return mode === "api" ? "API 集成" : "浏览器集成";
}

export function loadApiIntegrationStatuses(): IntegrationStatusMap {
  return getCachedPublishConfigStatuses([...PUBLISH_CONFIG_PLATFORM_IDS, ...SOCIAL_INTEGRATION_PLATFORM_IDS], {
    platformLabels: PLATFORM_LABELS,
  });
}

/** @deprecated 使用 loadApiIntegrationStatuses 或分组绑定状态 */
export function loadIntegrationStatuses(mode: "browser" | "api"): IntegrationStatusMap {
  if (mode === "api") return loadApiIntegrationStatuses();
  return {};
}

export function getPlatformStatus(
  statuses: IntegrationStatusMap,
  platformId: string,
): SocialConnectStatus | undefined {
  return statuses[platformId];
}

export function isPlatformConnected(
  statuses: IntegrationStatusMap,
  platformId: string,
): boolean {
  return Boolean(statuses[platformId]?.connected);
}

export function isPlatformSelectable(
  statuses: IntegrationStatusMap,
  platformId: string,
): boolean {
  if (isApiUnsupportedPlatform(platformId)) return false;
  return isPlatformConnected(statuses, platformId);
}

export function isPlatformUnsupported(platformId: string): boolean {
  return isApiUnsupportedPlatform(platformId);
}

export function sanitizeBrowserAccountName(accountName?: string | null): string | null {
  const name = String(accountName || "").trim();
  if (!name) return null;
  const lower = name.toLowerCase();
  if (
    lower.includes("wait timed out") ||
    lower.includes("timed out") ||
    lower.includes("timeout")
  ) {
    return null;
  }
  return name;
}

export function applyApiPlatformStatus(platformId: string, rowStatus: SocialConnectStatus): void {
  upsertCachedPublishConfigStatus(platformId, rowStatus);
}

export function buildPublishContentText(title?: string | null, textContent?: string | null): string {
  return [title, textContent].map((part) => String(part || "").trim()).filter(Boolean).join("\n\n");
}
