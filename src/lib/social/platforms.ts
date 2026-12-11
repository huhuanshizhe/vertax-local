export const SOCIAL_INTEGRATION_PLATFORM_IDS = [
  "linkedin",
  "x",
  "facebook",
  "instagram",
  "youtube",
  "tiktok",
] as const;

export type SocialIntegrationPlatformId = (typeof SOCIAL_INTEGRATION_PLATFORM_IDS)[number];

export const SOCIAL_INTEGRATION_PLATFORM_LABELS: Record<string, string> = {
  linkedin: "LinkedIn",
  x: "X (Twitter)",
  facebook: "Facebook",
  instagram: "Instagram",
  youtube: "YouTube",
  tiktok: "TikTok",
};

/** API 集成模式下仅展示、不可连接/发布的平台 */
export const API_UNSUPPORTED_PLATFORM_IDS = ["instagram"] as const;

export function isApiUnsupportedPlatform(platformId: string): boolean {
  return API_UNSUPPORTED_PLATFORM_IDS.includes(
    platformId as (typeof API_UNSUPPORTED_PLATFORM_IDS)[number],
  );
}

export const PLATFORM_GROUPS = {
  video: { label: "视频类", platforms: ["youtube", "tiktok"] as const },
  imageText: { label: "图文类", platforms: ["linkedin", "x", "facebook", "instagram"] as const },
} as const;

export type IntegrationPlatformDef = {
  id: string;
  name: string;
  appMode?: "production" | "sandbox";
  unsupported?: boolean;
};

export const API_INTEGRATION_PLATFORMS: IntegrationPlatformDef[] = [
  { id: "linkedin", name: "LinkedIn", appMode: "production" },
  { id: "x", name: "X (Twitter)", appMode: "production" },
  { id: "facebook", name: "Facebook", appMode: "production" },
  { id: "instagram", name: "Instagram", unsupported: true },
  { id: "youtube", name: "YouTube", appMode: "production" },
  { id: "tiktok", name: "TikTok", appMode: "sandbox" },
];

export const BROWSER_INTEGRATION_PLATFORMS: IntegrationPlatformDef[] = [
  { id: "linkedin", name: "LinkedIn" },
  { id: "x", name: "X (Twitter)" },
  { id: "facebook", name: "Facebook" },
  { id: "instagram", name: "Instagram" },
  { id: "youtube", name: "YouTube" },
  { id: "tiktok", name: "TikTok" },
];

/** vertaw-cli publish：图文 vs 视频平台 */
export const BROWSER_IMAGE_PLATFORMS = new Set(["linkedin", "x", "facebook", "instagram"]);
export const BROWSER_VIDEO_PLATFORMS = new Set(["youtube", "tiktok"]);
