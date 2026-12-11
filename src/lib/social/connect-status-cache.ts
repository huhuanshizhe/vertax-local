import { checkSocialConnect, connectSocialPlatform, type SocialConnectStatus } from "@/lib/social/python-client";

export const SOCIAL_PLATFORM_IDS = ["linkedin", "x", "facebook", "instagram", "youtube", "tiktok"] as const;

export const SOCIAL_PLATFORM_LABELS: Record<string, string> = {
  linkedin: "LinkedIn",
  x: "X (Twitter)",
  facebook: "Facebook",
  instagram: "Instagram",
  youtube: "YouTube",
  tiktok: "TikTok",
};

export const SOCIAL_STATUS_CACHE_KEY = "vertax.social.browser-connect-status-v1";

export type SocialConnectStatusMap = Record<string, SocialConnectStatus>;

type LoadSocialConnectStatusesOptions = {
  platformLabels?: Record<string, string>;
  /** 显式指定要 check-connect 的渠道（刷新时由调用方传入已连接列表） */
  forceRefreshPlatformIds?: string[];
};

export type LoadSocialConnectStatusesResult = {
  statuses: SocialConnectStatusMap;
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
): LoadSocialConnectStatusesResult {
  return {
    statuses: getCachedSocialConnectStatuses(platformIds, { platformLabels }),
    fetchedPlatformIds: [],
    failedPlatformIds: [],
    failureMessages: {},
  };
}

/** 本会话是否已完成预热（每个渠道至少 check-connect 过一次） */
export function isSocialConnectWarmupComplete(platformIds: string[] = [...SOCIAL_PLATFORM_IDS]): boolean {
  const cached = readCachedSocialConnectStatuses();
  return getUniquePlatformIds(platformIds).every((platformId) => Boolean(cached[platformId]?.lastCheckedAt));
}

/** 预热阶段：尚未 check 过的渠道（首次启动缓存为空时会返回全部渠道） */
function getPlatformsNeedingWarmupCheck(platformIds: string[]): string[] {
  const cached = readCachedSocialConnectStatuses();
  return getUniquePlatformIds(platformIds).filter((platformId) => !cached[platformId]?.lastCheckedAt);
}

/** 刷新阶段：仅已连接的渠道需要再次 check-connect */
export function getConnectCheckPlatformIds(
  platformIds: string[],
  statuses?: SocialConnectStatusMap,
): string[] {
  const cached = statuses ?? readCachedSocialConnectStatuses();
  return getUniquePlatformIds(platformIds).filter((platformId) => Boolean(cached[platformId]?.connected));
}

export function createEmptySocialConnectStatus(platformId: string, platformLabel?: string): SocialConnectStatus {
  return {
    platform: platformId,
    platformLabel: platformLabel || platformId,
    connected: false,
    accountName: null,
    lastCheckedAt: null,
    message: null,
  };
}

function createFailedSocialConnectStatus(platformId: string, failureMessage: string, platformLabel?: string): SocialConnectStatus {
  return {
    ...createEmptySocialConnectStatus(platformId, platformLabel),
    lastCheckedAt: new Date().toISOString(),
    message: failureMessage,
  };
}

export function readCachedSocialConnectStatuses(): SocialConnectStatusMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(SOCIAL_STATUS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as SocialConnectStatusMap) : {};
  } catch {
    return {};
  }
}

export function writeCachedSocialConnectStatuses(statuses: SocialConnectStatusMap) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SOCIAL_STATUS_CACHE_KEY, JSON.stringify(statuses));
  } catch {
    // ignore cache write failures
  }
}

export function getCachedSocialConnectStatuses(
  platformIds: string[],
  options?: Pick<LoadSocialConnectStatusesOptions, "platformLabels">,
): SocialConnectStatusMap {
  const uniquePlatformIds = getUniquePlatformIds(platformIds);
  const cachedStatuses = readCachedSocialConnectStatuses();
  const platformLabels = options?.platformLabels || {};

  return Object.fromEntries(
    uniquePlatformIds.map((platformId) => [
      platformId,
      cachedStatuses[platformId] || createEmptySocialConnectStatus(platformId, platformLabels[platformId]),
    ]),
  );
}

export function upsertCachedSocialConnectStatus(platformId: string, status: SocialConnectStatus) {
  const normalizedPlatformId = String(platformId || "").trim().toLowerCase();
  if (!normalizedPlatformId) return;
  const cachedStatuses = readCachedSocialConnectStatuses();
  writeCachedSocialConnectStatuses({
    ...cachedStatuses,
    [normalizedPlatformId]: status,
  });
}

async function checkAllPlatformsSequential(
  platformIds: string[],
  options?: Pick<LoadSocialConnectStatusesOptions, "platformLabels">,
): Promise<LoadSocialConnectStatusesResult> {
  const uniquePlatformIds = getUniquePlatformIds(platformIds);
  const platformLabels = options?.platformLabels || SOCIAL_PLATFORM_LABELS;
  const nextStatuses: SocialConnectStatusMap = { ...readCachedSocialConnectStatuses() };
  const failedPlatformIds: string[] = [];
  const failureMessages: Record<string, string> = {};

  for (const platformId of uniquePlatformIds) {
    try {
      nextStatuses[platformId] = await checkSocialConnect(platformId);
    } catch (err) {
      failedPlatformIds.push(platformId);
      const message = err instanceof Error ? err.message : String(err || "检查失败");
      failureMessages[platformId] = message;
      nextStatuses[platformId] = createFailedSocialConnectStatus(platformId, message, platformLabels[platformId]);
    }
    writeCachedSocialConnectStatuses(nextStatuses);
  }

  return {
    statuses: getCachedSocialConnectStatuses([...SOCIAL_PLATFORM_IDS], { platformLabels }),
    fetchedPlatformIds: uniquePlatformIds,
    failedPlatformIds,
    failureMessages,
  };
}

let warmupPromise: Promise<LoadSocialConnectStatusesResult> | null = null;

/**
 * 预热：缓存中尚无 lastCheckedAt 的渠道做 check-connect；
 * 预热完成后仅返回缓存，不再发请求。
 */
export function warmupSocialConnectStatuses(options?: {
  platformIds?: string[];
  platformLabels?: Record<string, string>;
}): Promise<LoadSocialConnectStatusesResult> {
  const allPlatformIds = options?.platformIds ?? [...SOCIAL_PLATFORM_IDS];
  const platformLabels = options?.platformLabels ?? SOCIAL_PLATFORM_LABELS;
  const platformIdsToCheck = getPlatformsNeedingWarmupCheck(allPlatformIds);

  if (platformIdsToCheck.length === 0) {
    return Promise.resolve(emptyLoadResult(allPlatformIds, platformLabels));
  }

  if (!warmupPromise) {
    warmupPromise = checkAllPlatformsSequential(platformIdsToCheck, { platformLabels }).finally(() => {
      warmupPromise = null;
    });
  }

  return warmupPromise;
}

/**
 * 刷新：预热完成后，仅对已连接渠道再次 check-connect。
 */
export function refreshConnectedSocialConnectStatuses(options?: {
  platformIds?: string[];
  platformLabels?: Record<string, string>;
}): Promise<LoadSocialConnectStatusesResult> {
  const allPlatformIds = options?.platformIds ?? [...SOCIAL_PLATFORM_IDS];
  const platformLabels = options?.platformLabels ?? SOCIAL_PLATFORM_LABELS;
  const connectedPlatformIds = getConnectCheckPlatformIds(allPlatformIds);

  if (connectedPlatformIds.length === 0) {
    return Promise.resolve(emptyLoadResult(allPlatformIds, platformLabels));
  }

  return checkAllPlatformsSequential(connectedPlatformIds, { platformLabels });
}

/** 单渠道强制 check（卡片上的刷新按钮，调用方保证仅对已连接渠道使用） */
export async function loadSocialConnectStatuses(
  platformIds: string[],
  options?: LoadSocialConnectStatusesOptions,
): Promise<LoadSocialConnectStatusesResult> {
  const uniquePlatformIds = getUniquePlatformIds(platformIds);
  const platformLabels = options?.platformLabels || SOCIAL_PLATFORM_LABELS;
  const forceRefreshPlatformIds = getUniquePlatformIds(options?.forceRefreshPlatformIds || []);

  if (forceRefreshPlatformIds.length === 0) {
    return emptyLoadResult(uniquePlatformIds, platformLabels);
  }

  const cachedStatuses = readCachedSocialConnectStatuses();
  const platformIdsToCheck = getConnectCheckPlatformIds(forceRefreshPlatformIds, cachedStatuses);
  if (platformIdsToCheck.length === 0) {
    return emptyLoadResult(uniquePlatformIds, platformLabels);
  }

  return checkAllPlatformsSequential(platformIdsToCheck, { platformLabels });
}

export async function connectSocialPlatformWithCache(platformId: string): Promise<SocialConnectStatus> {
  const normalizedPlatformId = String(platformId || "").trim().toLowerCase();
  const nextStatus = await connectSocialPlatform(normalizedPlatformId);
  upsertCachedSocialConnectStatus(normalizedPlatformId, nextStatus);
  return nextStatus;
}
