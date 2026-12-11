import type { SocialIntegrationMode } from "@/lib/app-settings/python-client";
import {
  getCachedSocialConnectStatuses,
  SOCIAL_PLATFORM_IDS,
  SOCIAL_PLATFORM_LABELS,
  upsertCachedSocialConnectStatus,
  writeCachedSocialConnectStatuses,
} from "@/lib/social/connect-status-cache";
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
import {
  parseLoginToConnectStatus,
  runVertawLogin,
} from "@/lib/social/vertaw-cli";
import type { SocialConnectStatus } from "@/lib/social/python-client";

export type IntegrationStatusMap = Record<string, SocialConnectStatus>;

const PLATFORM_LABELS: Record<string, string> = {
  ...SOCIAL_INTEGRATION_PLATFORM_LABELS,
  ...PUBLISH_CONFIG_PLATFORM_LABELS,
  ...SOCIAL_PLATFORM_LABELS,
};

export function getIntegrationModeLabel(mode: SocialIntegrationMode): string {
  return mode === "api" ? "API 集成" : "浏览器集成";
}

export function loadIntegrationStatuses(mode: SocialIntegrationMode): IntegrationStatusMap {
  if (mode === "api") {
    return getCachedPublishConfigStatuses([...PUBLISH_CONFIG_PLATFORM_IDS, ...SOCIAL_INTEGRATION_PLATFORM_IDS], {
      platformLabels: PLATFORM_LABELS,
    });
  }
  return getCachedSocialConnectStatuses([...SOCIAL_PLATFORM_IDS], { platformLabels: PLATFORM_LABELS });
}

export function getPlatformStatus(
  statuses: IntegrationStatusMap,
  platformId: string,
): SocialConnectStatus | undefined {
  return statuses[platformId];
}

export function isPlatformConnected(
  mode: SocialIntegrationMode,
  statuses: IntegrationStatusMap,
  platformId: string,
): boolean {
  if (mode === "api" && isApiUnsupportedPlatform(platformId)) return false;
  return Boolean(statuses[platformId]?.connected);
}

export function isPlatformSelectable(
  mode: SocialIntegrationMode,
  statuses: IntegrationStatusMap,
  platformId: string,
): boolean {
  if (mode === "api" && isApiUnsupportedPlatform(platformId)) return false;
  return isPlatformConnected(mode, statuses, platformId);
}

export function isPlatformUnsupported(mode: SocialIntegrationMode, platformId: string): boolean {
  return mode === "api" && isApiUnsupportedPlatform(platformId);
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

export async function connectBrowserPlatform(platformId: string): Promise<SocialConnectStatus> {
  const loginResult = await runVertawLogin(platformId);
  if (!loginResult.ok) {
    throw new Error(loginResult.error || "去连接失败");
  }
  const parsed = parseLoginToConnectStatus(platformId, loginResult);
  const nextStatus: SocialConnectStatus = {
    ...parsed,
    accountName: sanitizeBrowserAccountName(parsed.accountName),
  };
  upsertCachedSocialConnectStatus(platformId, nextStatus);
  return nextStatus;
}

export function applyBrowserPlatformStatus(
  platformId: string,
  rowStatus: SocialConnectStatus,
  setStatuses: (updater: (prev: IntegrationStatusMap) => IntegrationStatusMap) => void,
): void {
  setStatuses((prev) => {
    const next = { ...prev, [platformId]: rowStatus };
    writeCachedSocialConnectStatuses(next);
    return next;
  });
  upsertCachedSocialConnectStatus(platformId, rowStatus);
}

export function applyApiPlatformStatus(platformId: string, rowStatus: SocialConnectStatus): void {
  upsertCachedPublishConfigStatus(platformId, rowStatus);
}

export function buildPublishContentText(title?: string | null, textContent?: string | null): string {
  return [title, textContent].map((part) => String(part || "").trim()).filter(Boolean).join("\n\n");
}
