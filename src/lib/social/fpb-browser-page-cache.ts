import type {
  FpbBrowserConfig,
  FpbBrowserStatus,
  FpbProfile,
  SocialAccountGroup,
  SocialAccountGroupDetail,
} from "@/lib/social/browser-integration-client";

/** sessionStorage：同会话复用；浏览器重启后自动清空 → 冷启动仍拉最新 */
export const FPB_BROWSER_PAGE_CACHE_KEY = "vertax.social.fpb-browser-page-v1";

export type FpbBrowserPageCache = {
  savedAt: number;
  profiles: FpbProfile[];
  browserStatus: FpbBrowserStatus | null;
  browserConfig: FpbBrowserConfig | null;
  groups: SocialAccountGroup[];
  activeGroupId: string | null;
  groupDetail: SocialAccountGroupDetail | null;
};

export function readFpbBrowserPageCache(): FpbBrowserPageCache | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(FPB_BROWSER_PAGE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FpbBrowserPageCache>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : Date.now(),
      profiles: Array.isArray(parsed.profiles) ? (parsed.profiles as FpbProfile[]) : [],
      browserStatus: (parsed.browserStatus as FpbBrowserStatus | null) ?? null,
      browserConfig: (parsed.browserConfig as FpbBrowserConfig | null) ?? null,
      groups: Array.isArray(parsed.groups) ? (parsed.groups as SocialAccountGroup[]) : [],
      activeGroupId: typeof parsed.activeGroupId === "string" ? parsed.activeGroupId : null,
      groupDetail: (parsed.groupDetail as SocialAccountGroupDetail | null) ?? null,
    };
  } catch {
    return null;
  }
}

export function writeFpbBrowserPageCache(payload: Omit<FpbBrowserPageCache, "savedAt">): void {
  if (typeof window === "undefined") return;
  try {
    const next: FpbBrowserPageCache = { ...payload, savedAt: Date.now() };
    window.sessionStorage.setItem(FPB_BROWSER_PAGE_CACHE_KEY, JSON.stringify(next));
  } catch {
    /* quota / private mode */
  }
}
