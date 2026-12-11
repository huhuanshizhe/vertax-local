import {
  API_PUBLISH_PLATFORM_IDS,
  checkFacebookPublishConfig,
  checkLinkedInPublishConfig,
  checkTikTokPublishConfig,
  checkXPublishConfig,
  checkYouTubePublishConfig,
  type SocialConnectStatus,
} from "@/lib/social/python-client";

export const PUBLISH_CONFIG_PLATFORM_IDS = [...API_PUBLISH_PLATFORM_IDS] as const;

export const PUBLISH_CONFIG_PLATFORM_LABELS: Record<string, string> = {
  x: "X (Twitter)",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
};

export const PUBLISH_CONFIG_STATUS_CACHE_KEY = "vertax.social.api-publish-config-status-v1";

export type PublishConfigStatusMap = Record<string, SocialConnectStatus>;

type LoadPublishConfigStatusesOptions = {
  platformLabels?: Record<string, string>;
  forceRefreshPlatformIds?: string[];
};

export type LoadPublishConfigStatusesResult = {
  statuses: PublishConfigStatusMap;
  fetchedPlatformIds: string[];
  failedPlatformIds: string[];
  failureMessages: Record<string, string>;
};

function getUniquePlatformIds(platformIds: string[]): string[] {
  return [...new Set(platformIds.map((platformId) => String(platformId || "").trim().toLowerCase()).filter(Boolean))];
}

function emptyLoadResult(
  platformIds: string[],
  platformLabels: Record<string, string>,
): LoadPublishConfigStatusesResult {
  return {
    statuses: getCachedPublishConfigStatuses(platformIds, { platformLabels }),
    fetchedPlatformIds: [],
    failedPlatformIds: [],
    failureMessages: {},
  };
}

export function isPublishConfigWarmupComplete(
  platformIds: string[] = [...PUBLISH_CONFIG_PLATFORM_IDS],
): boolean {
  const cached = readCachedPublishConfigStatuses();
  return getUniquePlatformIds(platformIds).every((platformId) => Boolean(cached[platformId]?.lastCheckedAt));
}

function getPlatformsNeedingWarmupCheck(platformIds: string[]): string[] {
  const cached = readCachedPublishConfigStatuses();
  return getUniquePlatformIds(platformIds).filter((platformId) => !cached[platformId]?.lastCheckedAt);
}

export function getPublishConfigCheckPlatformIds(
  platformIds: string[],
  statuses?: PublishConfigStatusMap,
): string[] {
  const cached = statuses ?? readCachedPublishConfigStatuses();
  return getUniquePlatformIds(platformIds).filter((platformId) => Boolean(cached[platformId]?.connected));
}

export function createEmptyPublishConfigStatus(platformId: string, platformLabel?: string): SocialConnectStatus {
  return {
    platform: platformId,
    platformLabel: platformLabel || platformId,
    connected: false,
    accountName: null,
    lastCheckedAt: null,
    message: null,
  };
}

function createFailedPublishConfigStatus(
  platformId: string,
  failureMessage: string,
  platformLabel?: string,
): SocialConnectStatus {
  return {
    ...createEmptyPublishConfigStatus(platformId, platformLabel),
    lastCheckedAt: new Date().toISOString(),
    message: failureMessage,
  };
}

export function readCachedPublishConfigStatuses(): PublishConfigStatusMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(PUBLISH_CONFIG_STATUS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as PublishConfigStatusMap) : {};
  } catch {
    return {};
  }
}

export function writeCachedPublishConfigStatuses(statuses: PublishConfigStatusMap) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PUBLISH_CONFIG_STATUS_CACHE_KEY, JSON.stringify(statuses));
  } catch {
    // ignore cache write failures
  }
}

export function getCachedPublishConfigStatuses(
  platformIds: string[],
  options?: Pick<LoadPublishConfigStatusesOptions, "platformLabels">,
): PublishConfigStatusMap {
  const uniquePlatformIds = getUniquePlatformIds(platformIds);
  const cachedStatuses = readCachedPublishConfigStatuses();
  const platformLabels = options?.platformLabels || {};

  return Object.fromEntries(
    uniquePlatformIds.map((platformId) => [
      platformId,
      cachedStatuses[platformId] || createEmptyPublishConfigStatus(platformId, platformLabels[platformId]),
    ]),
  );
}

export function upsertCachedPublishConfigStatus(platformId: string, status: SocialConnectStatus) {
  const normalizedPlatformId = String(platformId || "").trim().toLowerCase();
  if (!normalizedPlatformId) return;
  const cachedStatuses = readCachedPublishConfigStatuses();
  writeCachedPublishConfigStatuses({
    ...cachedStatuses,
    [normalizedPlatformId]: status,
  });
}

async function checkPublishConfigPlatform(platformId: string, platformLabel: string): Promise<SocialConnectStatus> {
  const payload =
    platformId === "facebook"
      ? await checkFacebookPublishConfig()
      : platformId === "linkedin"
        ? await checkLinkedInPublishConfig()
        : platformId === "tiktok"
          ? await checkTikTokPublishConfig()
          : platformId === "x"
            ? await checkXPublishConfig()
            : platformId === "youtube"
              ? await checkYouTubePublishConfig()
            : { connected: false, message: `${platformLabel} 暂未支持发布配置检查`, accountName: null, lastCheckedAt: new Date().toISOString() };

  return {
    platform: platformId,
    platformLabel,
    connected: Boolean(payload.connected),
    accountName: payload.accountName ?? null,
    lastCheckedAt: payload.lastCheckedAt ?? new Date().toISOString(),
    message: payload.message ?? null,
  };
}

async function checkPlatformsSequential(
  platformIds: string[],
  options?: Pick<LoadPublishConfigStatusesOptions, "platformLabels">,
): Promise<LoadPublishConfigStatusesResult> {
  const uniquePlatformIds = getUniquePlatformIds(platformIds);
  const platformLabels = options?.platformLabels || PUBLISH_CONFIG_PLATFORM_LABELS;
  const nextStatuses: PublishConfigStatusMap = { ...readCachedPublishConfigStatuses() };
  const failedPlatformIds: string[] = [];
  const failureMessages: Record<string, string> = {};

  for (const platformId of uniquePlatformIds) {
    const platformLabel = platformLabels[platformId] || platformId;
    try {
      nextStatuses[platformId] = await checkPublishConfigPlatform(platformId, platformLabel);
    } catch (err) {
      failedPlatformIds.push(platformId);
      const message = err instanceof Error ? err.message : String(err || "检查失败");
      failureMessages[platformId] = message;
      nextStatuses[platformId] = createFailedPublishConfigStatus(platformId, message, platformLabel);
    }
    writeCachedPublishConfigStatuses(nextStatuses);
  }

  return {
    statuses: getCachedPublishConfigStatuses([...PUBLISH_CONFIG_PLATFORM_IDS], { platformLabels }),
    fetchedPlatformIds: uniquePlatformIds,
    failedPlatformIds,
    failureMessages,
  };
}

let warmupPromise: Promise<LoadPublishConfigStatusesResult> | null = null;

export function warmupPublishConfigStatuses(options?: {
  platformIds?: string[];
  platformLabels?: Record<string, string>;
}): Promise<LoadPublishConfigStatusesResult> {
  const allPlatformIds = options?.platformIds ?? [...PUBLISH_CONFIG_PLATFORM_IDS];
  const platformLabels = options?.platformLabels ?? PUBLISH_CONFIG_PLATFORM_LABELS;
  const platformIdsToCheck = getPlatformsNeedingWarmupCheck(allPlatformIds);

  if (platformIdsToCheck.length === 0) {
    return Promise.resolve(emptyLoadResult(allPlatformIds, platformLabels));
  }

  if (!warmupPromise) {
    warmupPromise = checkPlatformsSequential(platformIdsToCheck, { platformLabels }).finally(() => {
      warmupPromise = null;
    });
  }

  return warmupPromise;
}

export function refreshConnectedPublishConfigStatuses(options?: {
  platformIds?: string[];
  platformLabels?: Record<string, string>;
}): Promise<LoadPublishConfigStatusesResult> {
  const allPlatformIds = options?.platformIds ?? [...PUBLISH_CONFIG_PLATFORM_IDS];
  const platformLabels = options?.platformLabels ?? PUBLISH_CONFIG_PLATFORM_LABELS;
  const connectedPlatformIds = getPublishConfigCheckPlatformIds(allPlatformIds);

  if (connectedPlatformIds.length === 0) {
    return Promise.resolve(emptyLoadResult(allPlatformIds, platformLabels));
  }

  return checkPlatformsSequential(connectedPlatformIds, { platformLabels });
}

export async function loadPublishConfigStatuses(
  platformIds: string[],
  options?: LoadPublishConfigStatusesOptions,
): Promise<LoadPublishConfigStatusesResult> {
  const uniquePlatformIds = getUniquePlatformIds(platformIds);
  const platformLabels = options?.platformLabels || PUBLISH_CONFIG_PLATFORM_LABELS;
  const forceRefreshPlatformIds = getUniquePlatformIds(options?.forceRefreshPlatformIds || []);

  if (forceRefreshPlatformIds.length === 0) {
    return emptyLoadResult(uniquePlatformIds, platformLabels);
  }

  return checkPlatformsSequential(forceRefreshPlatformIds, { platformLabels });
}
