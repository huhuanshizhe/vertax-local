"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Code2,
  ExternalLink,
  Globe2,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { PlatformIcon } from "@/components/social/platform-icon";
import { toast } from "sonner";
import {
  getAppSettings,
  patchAppSettings,
  readSocialIntegrationMode,
  SOCIAL_INTEGRATION_MODE_KEY,
  type SocialIntegrationMode,
} from "@/lib/app-settings/python-client";
import {
  PUBLISH_CONFIG_PLATFORM_IDS,
  PUBLISH_CONFIG_PLATFORM_LABELS,
  getCachedPublishConfigStatuses,
  isPublishConfigWarmupComplete,
  loadPublishConfigStatuses,
  refreshConnectedPublishConfigStatuses,
  upsertCachedPublishConfigStatus,
  warmupPublishConfigStatuses,
  writeCachedPublishConfigStatuses,
} from "@/lib/social/publish-config-status-cache";
import {
  SOCIAL_PLATFORM_IDS,
  SOCIAL_PLATFORM_LABELS,
  getCachedSocialConnectStatuses,
  upsertCachedSocialConnectStatus,
  writeCachedSocialConnectStatuses,
} from "@/lib/social/connect-status-cache";
import {
  getVertawCliProbeResult,
  isVertawWhoamiFailed,
  isVertawWhoamiFailureText,
  parseLoginToConnectStatus,
  parseWhoamiToConnectStatus,
  probeVertawCli,
  runVertawLogin,
  runVertawWhoami,
  vertawCliProbeBannerMessage,
} from "@/lib/social/vertaw-cli";
import {
  completeFacebookOAuth,
  completeLinkedInOAuth,
  completeTikTokOAuth,
  completeXOAuth,
  completeYouTubeOAuth,
  deletePublishConfig,
  getSocialAccounts,
  type FacebookOAuthPage,
  type SocialAccount,
  type SocialConnectStatus,
} from "@/lib/social/python-client";

import {
  API_INTEGRATION_PLATFORMS,
  BROWSER_INTEGRATION_PLATFORMS,
} from "@/lib/social/platforms";

function formatLastCheckedAt(value?: string | null) {
  if (!value) return "尚未检查";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "尚未检查";
  return date.toLocaleString("zh-CN", { hour12: false });
}

/** CLI 不可用 / PATH / 非桌面环境等全局问题，不应逐行重复展示 */
function isVertawCliInfraError(message?: string | null): boolean {
  const text = String(message || "").toLowerCase();
  if (!text) return false;
  return (
    text.includes("vertaw-cli") ||
    text.includes("program not found") ||
    text.includes("无法启动") ||
    text.includes("请确认已加入 path") ||
    text.includes("请在 vertax 桌面客户端") ||
    text.includes("desktop")
  );
}

function sanitizeBrowserAccountName(accountName?: string | null): string | null {
  const name = String(accountName || "").trim();
  if (!name || isVertawWhoamiFailureText(name)) return null;
  return name;
}

function shouldPreserveBrowserStatusOnWhoamiFailure(
  previous: SocialConnectStatus | undefined,
  nextStatus: SocialConnectStatus,
  result: Parameters<typeof parseWhoamiToConnectStatus>[1],
): boolean {
  if (!previous?.connected) return false;
  if (!sanitizeBrowserAccountName(previous.accountName)) return false;
  return isVertawWhoamiFailed(result, nextStatus);
}

function isPublishConfigAccount(account: SocialAccount) {
  if (!account.isActive) return false;
  if (
    account.platform === "facebook" ||
    account.platform === "linkedin" ||
    account.platform === "tiktok" ||
    account.platform === "x" ||
    account.platform === "youtube"
  ) {
    return account.metadata?.authMethod === "oauth2";
  }
  return account.metadata?.authMethod === "api_keys";
}

// ─── Main Component ─────────────────────────────────────────

export default function SocialIntegrationsPage() {
  /** 已持久化的模式（真正生效） */
  const [savedIntegrationMode, setSavedIntegrationMode] =
    useState<SocialIntegrationMode>("browser");
  /** 界面上选中的草稿，未点保存前不写库 */
  const [draftIntegrationMode, setDraftIntegrationMode] =
    useState<SocialIntegrationMode>("browser");
  const [modeSaving, setModeSaving] = useState(false);
  const modeDirty = draftIntegrationMode !== savedIntegrationMode;

  // ── API channel state ──
  const [apiAccounts, setApiAccounts] = useState<SocialAccount[]>([]);
  const [apiStatuses, setApiStatuses] = useState<Record<string, SocialConnectStatus>>(() =>
    getCachedPublishConfigStatuses([...PUBLISH_CONFIG_PLATFORM_IDS], {
      platformLabels: PUBLISH_CONFIG_PLATFORM_LABELS,
    }),
  );
  const [apiLoading, setApiLoading] = useState(false);
  const [apiLoaded, setApiLoaded] = useState(false);
  const [apiCheckingMap, setApiCheckingMap] = useState<Record<string, boolean>>({});

  const [facebookConnecting, setFacebookConnecting] = useState(false);
  const [linkedinConnecting, setLinkedInConnecting] = useState(false);
  const [tiktokConnecting, setTikTokConnecting] = useState(false);
  const [xConnecting, setXConnecting] = useState(false);
  const [youtubeConnecting, setYouTubeConnecting] = useState(false);

  const [facebookPageSelection, setFacebookPageSelection] = useState<{
    userAccessToken: string;
    expiresIn?: string;
    pages: FacebookOAuthPage[];
  } | null>(null);
  const [isCompletingFacebookOAuth, setIsCompletingFacebookOAuth] = useState(false);

  // ── Browser channel state ──
  const [browserStatuses, setBrowserStatuses] = useState<Record<string, SocialConnectStatus>>(() =>
    getCachedSocialConnectStatuses([...SOCIAL_PLATFORM_IDS], { platformLabels: SOCIAL_PLATFORM_LABELS }),
  );
  const [browserLoaded, setBrowserLoaded] = useState(false);
  const [browserCheckingMap, setBrowserCheckingMap] = useState<Record<string, boolean>>({});
  const [browserConnectingMap, setBrowserConnectingMap] = useState<Record<string, boolean>>({});
  /** 浏览器通道全局提示（如 CLI 未安装），只显示一行，不在每行重复 */
  const [browserCliBanner, setBrowserCliBanner] = useState<string | null>(null);

  // ── Load integration mode（不挡首屏；默认 browser）──
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const settings = await getAppSettings();
        if (!cancelled) {
          const mode = readSocialIntegrationMode(settings);
          setSavedIntegrationMode(mode);
          setDraftIntegrationMode(mode);
        }
      } catch (err) {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : "加载集成模式失败");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDraftModeSelect = (next: SocialIntegrationMode) => {
    if (modeSaving) return;
    setDraftIntegrationMode(next);
  };

  const handleRestoreMode = () => {
    if (modeSaving) return;
    setDraftIntegrationMode(savedIntegrationMode);
  };

  const handleSaveMode = async () => {
    if (!modeDirty || modeSaving) return;
    setModeSaving(true);
    try {
      const settings = await patchAppSettings({
        [SOCIAL_INTEGRATION_MODE_KEY]: draftIntegrationMode,
      });
      const mode = readSocialIntegrationMode(settings);
      setSavedIntegrationMode(mode);
      setDraftIntegrationMode(mode);
      toast.success(
        mode === "api" ? "已切换为 API 集成" : "已切换为浏览器集成",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存集成模式失败");
    } finally {
      setModeSaving(false);
    }
  };

  // ── API channel: load statuses ──
  const loadApiStatuses = useCallback(async (options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent);
    if (!silent) setApiLoading(true);
    const cachedStatuses = getCachedPublishConfigStatuses([...PUBLISH_CONFIG_PLATFORM_IDS], {
      platformLabels: PUBLISH_CONFIG_PLATFORM_LABELS,
    });
    setApiStatuses(cachedStatuses);
    try {
      // 无持久缓存：warmup 补齐；有缓存：只后台校验已连接平台（OAuth token 仍以 DB 为准）
      const statusLoader = isPublishConfigWarmupComplete()
        ? refreshConnectedPublishConfigStatuses({ platformLabels: PUBLISH_CONFIG_PLATFORM_LABELS })
        : warmupPublishConfigStatuses({ platformLabels: PUBLISH_CONFIG_PLATFORM_LABELS });
      const [{ statuses: nextStatuses }, accountsData] = await Promise.all([
        statusLoader,
        getSocialAccounts(),
      ]);
      setApiStatuses(nextStatuses);
      setApiAccounts((accountsData || []).filter(isPublishConfigAccount));
      setApiLoaded(true);
    } catch {
      // silent error
    } finally {
      if (!silent) setApiLoading(false);
    }
  }, []);

  const refreshApiPlatform = useCallback(async (platformId: string) => {
    const result = await loadPublishConfigStatuses([platformId], {
      platformLabels: PUBLISH_CONFIG_PLATFORM_LABELS,
      forceRefreshPlatformIds: [platformId],
    });
    const nextStatus = result.statuses[platformId];
    if (nextStatus) {
      setApiStatuses((prev) => {
        const next = { ...prev, [platformId]: nextStatus };
        writeCachedPublishConfigStatuses(next);
        return next;
      });
    }
    if (result.failedPlatformIds.includes(platformId)) {
      throw new Error(
        result.failureMessages[platformId] ||
          `${PUBLISH_CONFIG_PLATFORM_LABELS[platformId] || platformId} 检查失败`,
      );
    }
    return nextStatus;
  }, []);

  // ── Browser channel：不自动遍历 whoami；仅用户点「刷新/去连接」时同步 ──
  const refreshBrowserPlatform = useCallback(async (platformId: string) => {
    const result = await runVertawWhoami(platformId);
    const parsed = parseWhoamiToConnectStatus(platformId, result);
    const rowStatusBase =
      !parsed.connected && isVertawCliInfraError(parsed.message)
        ? { ...parsed, message: null }
        : parsed;
    const whoamiFailed = isVertawWhoamiFailed(result, rowStatusBase);

    let resolvedStatus = rowStatusBase;
    setBrowserStatuses((prev) => {
      const previous = prev[platformId];
      let rowStatus = rowStatusBase;
      if (shouldPreserveBrowserStatusOnWhoamiFailure(previous, rowStatusBase, result)) {
        rowStatus = {
          ...previous,
          connected: true,
          accountName: sanitizeBrowserAccountName(previous.accountName),
          lastCheckedAt: rowStatusBase.lastCheckedAt,
          message:
            rowStatusBase.message ||
            result.error ||
            result.stderr ||
            result.stdout ||
            previous.message,
        };
      }
      resolvedStatus = rowStatus;
      const next = { ...prev, [platformId]: rowStatus };
      writeCachedSocialConnectStatuses(next);
      return next;
    });
    upsertCachedSocialConnectStatus(platformId, resolvedStatus);

    if (whoamiFailed) {
      const detail =
        result.error ||
        result.stderr ||
        result.stdout ||
        resolvedStatus.message ||
        `${SOCIAL_PLATFORM_LABELS[platformId] || platformId} 检查失败`;
      throw new Error(detail);
    }
    return resolvedStatus;
  }, []);

  const applyBrowserPlatformStatus = useCallback((platformId: string, rowStatus: SocialConnectStatus) => {
    setBrowserStatuses((prev) => {
      const next = { ...prev, [platformId]: rowStatus };
      writeCachedSocialConnectStatuses(next);
      return next;
    });
    upsertCachedSocialConnectStatus(platformId, rowStatus);
  }, []);

  /** 进入浏览器模式：只读本地连接缓存，不在此页触发 --help 探测 */
  const initBrowserChannel = useCallback(() => {
    const cachedStatuses = getCachedSocialConnectStatuses([...SOCIAL_PLATFORM_IDS], {
      platformLabels: SOCIAL_PLATFORM_LABELS,
    });
    const sanitizedStatuses = Object.fromEntries(
      Object.entries(cachedStatuses).map(([platformId, status]) => [
        platformId,
        {
          ...status,
          accountName: sanitizeBrowserAccountName(status.accountName),
        },
      ]),
    );
    setBrowserStatuses(sanitizedStatuses);
    writeCachedSocialConnectStatuses(sanitizedStatuses);
    setBrowserLoaded(true);

    const cachedProbe = getVertawCliProbeResult();
    if (cachedProbe) {
      setBrowserCliBanner(vertawCliProbeBannerMessage(cachedProbe));
      return;
    }
    // 启动预热可能尚未完成：等待已有探测结果，不 force 重复 spawn
    void probeVertawCli().then((probe) => {
      setBrowserCliBanner(vertawCliProbeBannerMessage(probe));
    });
  }, []);

  useEffect(() => {
    if (draftIntegrationMode === "api" && !apiLoaded && !apiLoading) {
      void loadApiStatuses();
    }
    if (draftIntegrationMode === "browser" && !browserLoaded) {
      initBrowserChannel();
    }
  }, [
    draftIntegrationMode,
    apiLoaded,
    apiLoading,
    browserLoaded,
    loadApiStatuses,
    initBrowserChannel,
  ]);

  // ── Sync cache on focus/visibility ──
  useEffect(() => {
    const syncApi = () => {
      setApiStatuses(
        getCachedPublishConfigStatuses([...PUBLISH_CONFIG_PLATFORM_IDS], {
          platformLabels: PUBLISH_CONFIG_PLATFORM_LABELS,
        }),
      );
    };
    const syncBrowser = () => {
      setBrowserStatuses(
        getCachedSocialConnectStatuses([...SOCIAL_PLATFORM_IDS], {
          platformLabels: SOCIAL_PLATFORM_LABELS,
        }),
      );
    };
    const onFocus = () => {
      syncApi();
      syncBrowser();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

  // ── API channel: OAuth listeners ──
  useEffect(() => {
    const desktop = window.vertaxDesktop;
    if (!desktop?.onFacebookOAuth) return undefined;
    const removeListener = desktop.onFacebookOAuth((payload) => {
      void (async () => {
        if (payload.error) {
          setFacebookConnecting(false);
          toast.error(payload.errorDescription || payload.error || "Facebook 授权失败");
          return;
        }
        const userAccessToken = payload.accessToken?.trim();
        if (!userAccessToken) {
          setFacebookConnecting(false);
          return;
        }
        try {
          const result = await completeFacebookOAuth({
            userAccessToken,
            expiresIn: payload.expiresIn,
          });
          if (result.needsPageSelection && result.pages?.length) {
            setFacebookPageSelection({
              userAccessToken,
              expiresIn: payload.expiresIn,
              pages: result.pages,
            });
            return;
          }
          setFacebookConnecting(false);
          toast.success(`Facebook 已连接 ${result.accountName || ""}`.trim());
          if (result.accountName) {
            upsertCachedPublishConfigStatus("facebook", {
              platform: "facebook",
              platformLabel: PUBLISH_CONFIG_PLATFORM_LABELS.facebook,
              connected: true,
              accountName: result.accountName,
              lastCheckedAt: new Date().toISOString(),
              message: null,
            });
          }
          await loadApiStatuses({ silent: true });
        } catch (err) {
          setFacebookConnecting(false);
          toast.error(err instanceof Error ? err.message : "Facebook OAuth 连接失败");
        }
      })();
    });
    return () => {
      removeListener();
    };
  }, [loadApiStatuses]);

  useEffect(() => {
    const desktop = window.vertaxDesktop;
    if (!desktop?.onLinkedInOAuth) return undefined;
    const removeListener = desktop.onLinkedInOAuth((payload) => {
      void (async () => {
        if (payload.error) {
          setLinkedInConnecting(false);
          toast.error(payload.errorDescription || payload.error || "LinkedIn 授权失败");
          return;
        }
        const userAccessToken = payload.accessToken?.trim();
        if (!userAccessToken) {
          setLinkedInConnecting(false);
          return;
        }
        try {
          const result = await completeLinkedInOAuth({
            userAccessToken,
            expiresIn: payload.expiresIn,
          });
          setLinkedInConnecting(false);
          toast.success(`LinkedIn 已连接 ${result.accountName || ""}`.trim());
          if (result.accountName) {
            upsertCachedPublishConfigStatus("linkedin", {
              platform: "linkedin",
              platformLabel: PUBLISH_CONFIG_PLATFORM_LABELS.linkedin,
              connected: true,
              accountName: result.accountName,
              lastCheckedAt: new Date().toISOString(),
              message: null,
            });
          }
          await loadApiStatuses({ silent: true });
        } catch (err) {
          setLinkedInConnecting(false);
          toast.error(err instanceof Error ? err.message : "LinkedIn OAuth 连接失败");
        }
      })();
    });
    return () => {
      removeListener();
    };
  }, [loadApiStatuses]);

  useEffect(() => {
    const desktop = window.vertaxDesktop;
    if (!desktop?.onTikTokOAuth) return undefined;
    const removeListener = desktop.onTikTokOAuth((payload) => {
      void (async () => {
        if (payload.error) {
          setTikTokConnecting(false);
          toast.error(payload.errorDescription || payload.error || "TikTok 授权失败");
          return;
        }
        const userAccessToken = payload.accessToken?.trim();
        if (!userAccessToken) {
          setTikTokConnecting(false);
          return;
        }
        try {
          const result = await completeTikTokOAuth({
            userAccessToken,
            refreshToken: payload.refreshToken,
            openId: payload.openId,
            expiresIn: payload.expiresIn,
          });
          setTikTokConnecting(false);
          toast.success(`TikTok 已连接 ${result.accountName || ""}`.trim());
          if (result.accountName) {
            upsertCachedPublishConfigStatus("tiktok", {
              platform: "tiktok",
              platformLabel: PUBLISH_CONFIG_PLATFORM_LABELS.tiktok,
              connected: true,
              accountName: result.accountName,
              lastCheckedAt: new Date().toISOString(),
              message: null,
            });
          }
          await loadApiStatuses({ silent: true });
        } catch (err) {
          setTikTokConnecting(false);
          toast.error(err instanceof Error ? err.message : "TikTok OAuth 连接失败");
        }
      })();
    });
    return () => {
      removeListener();
    };
  }, [loadApiStatuses]);

  useEffect(() => {
    const desktop = window.vertaxDesktop;
    if (!desktop?.onTwitterOAuth) return undefined;
    const removeListener = desktop.onTwitterOAuth((payload) => {
      void (async () => {
        if (payload.error) {
          setXConnecting(false);
          toast.error(payload.errorDescription || payload.error || "X 授权失败");
          return;
        }
        const userAccessToken = payload.accessToken?.trim();
        if (!userAccessToken) {
          setXConnecting(false);
          return;
        }
        try {
          const result = await completeXOAuth({
            userAccessToken,
            refreshToken: payload.refreshToken,
            expiresIn: payload.expiresIn,
          });
          setXConnecting(false);
          toast.success(`X 已连接 ${result.accountName || ""}`.trim());
          if (result.accountName) {
            upsertCachedPublishConfigStatus("x", {
              platform: "x",
              platformLabel: PUBLISH_CONFIG_PLATFORM_LABELS.x,
              connected: true,
              accountName: result.accountName,
              lastCheckedAt: new Date().toISOString(),
              message: null,
            });
          }
          await loadApiStatuses({ silent: true });
        } catch (err) {
          setXConnecting(false);
          toast.error(err instanceof Error ? err.message : "X OAuth 连接失败");
        }
      })();
    });
    return () => {
      removeListener();
    };
  }, [loadApiStatuses]);

  useEffect(() => {
    const desktop = window.vertaxDesktop;
    if (!desktop?.onYouTubeOAuth) return undefined;
    const removeListener = desktop.onYouTubeOAuth((payload) => {
      void (async () => {
        if (payload.error) {
          setYouTubeConnecting(false);
          toast.error(payload.errorDescription || payload.error || "YouTube 授权失败");
          return;
        }
        const userAccessToken = payload.accessToken?.trim();
        if (!userAccessToken) {
          setYouTubeConnecting(false);
          return;
        }
        try {
          const result = await completeYouTubeOAuth({
            userAccessToken,
            refreshToken: payload.refreshToken,
            expiresIn: payload.expiresIn,
          });
          setYouTubeConnecting(false);
          toast.success(`YouTube 已连接 ${result.accountName || ""}`.trim());
          if (result.accountName) {
            upsertCachedPublishConfigStatus("youtube", {
              platform: "youtube",
              platformLabel: PUBLISH_CONFIG_PLATFORM_LABELS.youtube,
              connected: true,
              accountName: result.accountName,
              lastCheckedAt: new Date().toISOString(),
              message: null,
            });
          }
          await loadApiStatuses({ silent: true });
        } catch (err) {
          setYouTubeConnecting(false);
          toast.error(err instanceof Error ? err.message : "YouTube OAuth 连接失败");
        }
      })();
    });
    return () => {
      removeListener();
    };
  }, [loadApiStatuses]);

  // ── API channel: connect handlers ──
  const handleApiConnect = async (platformId: string) => {
    const desktop = window.vertaxDesktop;
    const oauthUrlFn: Record<
      string,
      (() => Promise<{ ok: boolean; url?: string; error?: string }>) | undefined
    > = {
      facebook: desktop?.getFacebookOAuthUrl,
      linkedin: desktop?.getLinkedInOAuthUrl,
      tiktok: desktop?.getTikTokOAuthUrl,
      x: desktop?.getTwitterOAuthUrl,
      youtube: desktop?.getYouTubeOAuthUrl,
    };
    const connectingSetter: Record<string, React.Dispatch<React.SetStateAction<boolean>>> = {
      facebook: setFacebookConnecting,
      linkedin: setLinkedInConnecting,
      tiktok: setTikTokConnecting,
      x: setXConnecting,
      youtube: setYouTubeConnecting,
    };
    const setter = connectingSetter[platformId];
    const urlFn = oauthUrlFn[platformId];
    if (!desktop?.openExternal || !urlFn) {
      toast.error(
        `请在 Vertax 桌面客户端中使用 OAuth 连接 ${PUBLISH_CONFIG_PLATFORM_LABELS[platformId] || platformId}`,
      );
      return;
    }
    setter(true);
    try {
      const oauthUrlResult = await urlFn();
      if (!oauthUrlResult.ok || !oauthUrlResult.url) {
        setter(false);
        toast.error(oauthUrlResult.error || "无法生成 OAuth 地址");
        return;
      }
      const openResult = await desktop.openExternal(oauthUrlResult.url);
      if (!openResult.ok) {
        setter(false);
        toast.error(openResult.error || "无法打开系统浏览器");
        return;
      }
      toast.message(
        `请在系统浏览器中完成 ${PUBLISH_CONFIG_PLATFORM_LABELS[platformId] || platformId} 授权`,
      );
    } catch (err) {
      setter(false);
      toast.error(err instanceof Error ? err.message : "启动 OAuth 失败");
    }
  };

  const handleApiCheck = async (platformId: string) => {
    setApiCheckingMap((prev) => ({ ...prev, [platformId]: true }));
    try {
      const result = await refreshApiPlatform(platformId);
      if (result?.connected) {
        toast.success(
          `${result.accountName || PUBLISH_CONFIG_PLATFORM_LABELS[platformId] || platformId} 连接正常`,
        );
        await loadApiStatuses({ silent: true });
      } else {
        toast.error(
          result?.message ||
            `${PUBLISH_CONFIG_PLATFORM_LABELS[platformId] || platformId} 未连接，请重新授权`,
        );
        await loadApiStatuses();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "检查失败");
      await loadApiStatuses();
    } finally {
      setApiCheckingMap((prev) => ({ ...prev, [platformId]: false }));
    }
  };

  const handleApiDisconnect = async (platformId: string) => {
    if (!window.confirm("确定要移除该平台的 API 发布配置吗？")) return;
    try {
      await deletePublishConfig(platformId);
      toast.success("该平台 API 配置已移除");
      const connectingSetters: Record<string, React.Dispatch<React.SetStateAction<boolean>>> = {
        facebook: setFacebookConnecting,
        linkedin: setLinkedInConnecting,
        tiktok: setTikTokConnecting,
        x: setXConnecting,
        youtube: setYouTubeConnecting,
      };
      connectingSetters[platformId]?.(false);
      if (platformId === "facebook") setFacebookPageSelection(null);
      upsertCachedPublishConfigStatus(platformId, {
        platform: platformId,
        platformLabel: PUBLISH_CONFIG_PLATFORM_LABELS[platformId] || platformId,
        connected: false,
        accountName: null,
        lastCheckedAt: new Date().toISOString(),
        message: null,
      });
      await loadApiStatuses();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "移除失败，请稍后重试");
    }
  };

  const handleFacebookPageSelect = async (pageId: string) => {
    if (!facebookPageSelection) return;
    setIsCompletingFacebookOAuth(true);
    try {
      const result = await completeFacebookOAuth({
        userAccessToken: facebookPageSelection.userAccessToken,
        expiresIn: facebookPageSelection.expiresIn,
        pageId,
      });
      setFacebookPageSelection(null);
      setFacebookConnecting(false);
      toast.success(`Facebook 已连接 ${result.accountName || ""}`.trim());
      await loadApiStatuses({ silent: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存 Page 失败");
    } finally {
      setIsCompletingFacebookOAuth(false);
    }
  };

  // ── Browser channel: login / whoami ──
  const handleBrowserConnect = async (platformId: string) => {
    setBrowserConnectingMap((prev) => ({ ...prev, [platformId]: true }));
    try {
      const loginResult = await runVertawLogin(platformId);
      if (!loginResult.ok) {
        const detail = loginResult.error || "去连接失败";
        if (isVertawCliInfraError(detail)) {
          setBrowserCliBanner(detail);
        }
        throw new Error(detail);
      }
      setBrowserCliBanner(null);
      const parsed = parseLoginToConnectStatus(platformId, loginResult);
      const nextStatus: SocialConnectStatus = {
        ...parsed,
        accountName: sanitizeBrowserAccountName(parsed.accountName),
      };
      applyBrowserPlatformStatus(platformId, nextStatus);
      if (!nextStatus.connected) {
        throw new Error(nextStatus.message || "去连接失败");
      }
      toast.success(
        `${nextStatus.accountName || nextStatus.platformLabel || platformId} 已连接`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "去连接失败";
      if (isVertawCliInfraError(message)) {
        setBrowserCliBanner(message);
        // 全局横幅已展示，避免再弹一层重复 toast
      } else {
        toast.error(message);
      }
    } finally {
      setBrowserConnectingMap((prev) => ({ ...prev, [platformId]: false }));
    }
  };

  const handleBrowserDisconnect = (platformId: string) => {
    if (!window.confirm("确定要清除该平台的浏览器连接状态吗？")) return;
    const cleared = {
      platform: platformId,
      platformLabel: SOCIAL_PLATFORM_LABELS[platformId] || platformId,
      connected: false,
      accountName: null,
      lastCheckedAt: null,
      message: null,
    };
    upsertCachedSocialConnectStatus(platformId, cleared);
    setBrowserStatuses((prev) => ({ ...prev, [platformId]: cleared }));
    setBrowserConnectingMap((prev) => ({ ...prev, [platformId]: false }));
    toast.success("该平台浏览器连接状态已清除");
  };

  const handleBrowserCheck = async (platformId: string) => {
    setBrowserCheckingMap((prev) => ({ ...prev, [platformId]: true }));
    toast.message(
      `正在通过 Vertaw 检查 ${SOCIAL_PLATFORM_LABELS[platformId] || platformId}，请在弹出窗口完成确认（最长约 5 分钟）`,
      { duration: 5000 },
    );
    try {
      const nextStatus = await refreshBrowserPlatform(platformId);
      toast.success(
        nextStatus.connected
          ? `${sanitizeBrowserAccountName(nextStatus.accountName) || nextStatus.platformLabel || platformId} 当前状态正常`
          : nextStatus.message || `${nextStatus.platformLabel || platformId} 尚未完成连接`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "检查失败";
      if (isVertawCliInfraError(message)) {
        setBrowserCliBanner(message);
      } else {
        toast.error(message);
      }
    } finally {
      setBrowserCheckingMap((prev) => ({ ...prev, [platformId]: false }));
    }
  };

  const handleRefreshAll = async () => {
    if (draftIntegrationMode === "api") {
      await loadApiStatuses();
      toast.success("已刷新 API 集成状态");
      return;
    }
    // 浏览器模式：不批量 whoami；「全部刷新」可强制再探测一次 CLI
    initBrowserChannel();
    void probeVertawCli({ force: true }).then((probe) => {
      setBrowserCliBanner(vertawCliProbeBannerMessage(probe));
    });
    toast.success("已检查 vertaw-cli；各平台请按需单独刷新");
  };

  const apiConnectedCount = [...PUBLISH_CONFIG_PLATFORM_IDS].filter(
    (id) => apiStatuses[id]?.connected,
  ).length;
  const browserConnectedCount = [...SOCIAL_PLATFORM_IDS].filter(
    (id) => browserStatuses[id]?.connected,
  ).length;
  const activeConnected =
    draftIntegrationMode === "api" ? apiConnectedCount : browserConnectedCount;
  const activeTotal =
    draftIntegrationMode === "api" ? API_INTEGRATION_PLATFORMS.length : BROWSER_INTEGRATION_PLATFORMS.length;

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <section className="px-2 py-4">
        <div className="flex items-start justify-between gap-6">
          <div className="flex-1 space-y-2">
            <h1 className="text-xl font-semibold text-[#0B1B2B]">
              连接你的账号，实现自动化营销
            </h1>
            <p className="text-sm text-slate-500">
              Vertax 将基于你的账号自动创建和发布内容，并从表现数据中学习优化。
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-emerald-200 bg-emerald-50 text-sm font-semibold text-emerald-700">
              {activeConnected}/{activeTotal}
            </div>
            <button
              type="button"
              onClick={() => void handleRefreshAll()}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E0D0] bg-white px-3.5 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-[#D4AF37]/35 hover:text-[#9A7A1C]"
            >
              <RefreshCw size={14} />
              全部刷新
            </button>
          </div>
        </div>

        {/* Mode picker — flat option cards + dirty actions */}
        <div className="mt-5 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(
              [
                {
                  id: "browser" as const,
                  label: "浏览器集成",
                  hint: "保持浏览器登录态，适合需人工确认的发布",
                  icon: Globe2,
                },
                {
                  id: "api" as const,
                  label: "API 集成",
                  hint: "官方 OAuth 授权，适合自动发布与数据回传",
                  icon: Code2,
                },
              ] as const
            ).map((option) => {
              const selected = draftIntegrationMode === option.id;
              const isSaved = savedIntegrationMode === option.id;
              const Icon = option.icon;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={modeSaving}
                  onClick={() => handleDraftModeSelect(option.id)}
                  className={`group relative flex items-start gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors disabled:opacity-60 ${
                    selected
                      ? "border-[#D4AF37] bg-[#FBF8F1]"
                      : "border-[#E8E0D0] bg-white hover:border-[#D4AF37]/45 hover:bg-[#FCFAF7]"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                      selected
                        ? "border-[#E3D6BE] bg-white text-[#9A7A1C]"
                        : "border-[#E8E0D0] bg-[#FCFAF7] text-slate-500 group-hover:text-[#0B1B2B]"
                    }`}
                  >
                    <Icon size={18} strokeWidth={1.75} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span
                        className={`text-sm font-semibold ${
                          selected ? "text-[#0B1B2B]" : "text-slate-700"
                        }`}
                      >
                        {option.label}
                      </span>
                      {isSaved ? (
                        <span className="rounded border border-[#E3D6BE] bg-white px-1.5 py-px text-[10px] font-medium text-[#9A7A1C]">
                          当前
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                      {option.hint}
                    </span>
                  </span>
                  <span
                    className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      selected
                        ? "border-[#D4AF37] bg-[#D4AF37]"
                        : "border-[#D6D0C4] bg-white"
                    }`}
                    aria-hidden
                  >
                    {selected ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
                  </span>
                </button>
              );
            })}
          </div>

          {modeDirty ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="mr-auto text-xs text-amber-700">
                集成模式已更改，保存后才会正式生效
              </span>
              <button
                type="button"
                disabled={modeSaving}
                onClick={handleRestoreMode}
                className="inline-flex items-center rounded-lg border border-[#E8E0D0] bg-white px-3.5 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7] disabled:opacity-50"
              >
                恢复
              </button>
              <button
                type="button"
                disabled={modeSaving}
                onClick={() => void handleSaveMode()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B1B2B] bg-[#0B1B2B] px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#162D44] disabled:opacity-50"
              >
                {modeSaving ? <Loader2 size={14} className="animate-spin" /> : null}
                保存
              </button>
            </div>
          ) : null}
        </div>
      </section>

      {draftIntegrationMode === "api" ? (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-semibold text-[#0B1B2B]">社媒 API 集成</h2>
            <span
              className={`text-xs font-medium ${apiConnectedCount > 0 ? "text-emerald-600" : "text-slate-400"}`}
            >
              {apiConnectedCount}/{API_INTEGRATION_PLATFORMS.length} 已连接
            </span>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#E8E0D0] bg-white">
            {API_INTEGRATION_PLATFORMS.map((platform, idx) => {
              const status = apiStatuses[platform.id];
              const isUnsupported = Boolean(platform.unsupported);
              const isConnected = !isUnsupported && Boolean(status?.connected);
              const isChecking = Boolean(apiCheckingMap[platform.id]);
              const account = apiAccounts.find((a) => a.platform === platform.id && a.isActive);
              const displayAccountName = status?.accountName || account?.accountName;
              const isApiConnecting =
                (platform.id === "facebook" && facebookConnecting) ||
                (platform.id === "linkedin" && linkedinConnecting) ||
                (platform.id === "tiktok" && tiktokConnecting) ||
                (platform.id === "x" && xConnecting) ||
                (platform.id === "youtube" && youtubeConnecting);

              return (
                <div
                  key={platform.id}
                  className={`flex items-center gap-4 px-5 py-4 transition-colors hover:bg-[#FCFAF7] ${
                    idx < API_INTEGRATION_PLATFORMS.length - 1 ? "border-b border-[#F0EBE1]" : ""
                  }`}
                >
                  <div className="flex min-w-[180px] items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B1B2B] text-xs font-semibold text-white">
                      {idx + 1}
                    </span>
                    <PlatformIcon platform={platform.id} size={36} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-[#0B1B2B]">{platform.name}</span>
                        {platform.appMode === "production" && (
                          <span className="rounded border border-emerald-200 bg-emerald-50 px-1 py-px text-[9px] font-medium text-emerald-700">
                            Production
                          </span>
                        )}
                        {platform.appMode === "sandbox" && (
                          <span className="rounded border border-amber-200 bg-amber-50 px-1 py-px text-[9px] font-medium text-amber-700">
                            Sandbox
                          </span>
                        )}
                        {isUnsupported ? (
                          <span className="rounded border border-slate-200 bg-slate-50 px-1 py-px text-[9px] font-medium text-slate-500">
                            未支持
                          </span>
                        ) : null}
                      </div>
                      {isConnected && displayAccountName ? (
                        <span className="flex items-center gap-1 text-xs text-emerald-600">
                          <CheckCircle2 size={11} />
                          {displayAccountName}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex-1 text-xs text-slate-400">
                    {isConnected && status?.lastCheckedAt ? (
                      <span>最后检查 {formatLastCheckedAt(status.lastCheckedAt)}</span>
                    ) : null}
                    {isApiConnecting ? (
                      <span className="text-amber-600">正在等待浏览器授权…</span>
                    ) : null}
                    {isUnsupported ? (
                      <span className="text-slate-400">API 集成暂不支持该平台</span>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {isUnsupported ? (
                      <span className="inline-flex items-center gap-1 px-1 text-sm font-medium text-slate-400">
                        未支持
                      </span>
                    ) : isConnected ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleApiCheck(platform.id)}
                          disabled={isChecking || isApiConnecting}
                          title="刷新状态"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E0D0] text-slate-400 transition-colors hover:bg-slate-50 hover:text-slate-600 disabled:opacity-50"
                        >
                          {isChecking ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <RefreshCw size={13} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApiDisconnect(platform.id)}
                          title="移除配置"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E0D0] text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-500"
                        >
                          <Trash2 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApiConnect(platform.id)}
                          disabled={isApiConnecting || isChecking}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-[#D4AF37]/35 hover:text-[#9A7A1C] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isApiConnecting ? <Loader2 size={14} className="animate-spin" /> : null}
                          重新连接
                        </button>
                        <span className="inline-flex items-center gap-1 px-1 text-sm font-medium text-emerald-700">
                          <CheckCircle2 size={14} />
                          已连接
                        </span>
                      </>
                    ) : (
                      <>
                        {account ? (
                          <button
                            type="button"
                            onClick={() => void handleApiDisconnect(platform.id)}
                            title="移除配置"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E0D0] text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-500"
                          >
                            <Trash2 size={13} />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void handleApiConnect(platform.id)}
                          disabled={isApiConnecting}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B1B2B] bg-[#0B1B2B] px-4 py-2 text-sm font-medium text-white transition-all hover:bg-[#162D44] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isApiConnecting ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <ExternalLink size={14} />
                          )}
                          去连接
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-semibold text-[#0B1B2B]">社媒浏览器集成</h2>
            <span
              className={`text-xs font-medium ${browserConnectedCount > 0 ? "text-emerald-600" : "text-slate-400"}`}
            >
              {browserConnectedCount}/{BROWSER_INTEGRATION_PLATFORMS.length} 已连接
            </span>
          </div>

          {browserCliBanner ? (
            <div className="rounded border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
              {browserCliBanner}
            </div>
          ) : null}

          <div className="overflow-hidden rounded-2xl border border-[#E8E0D0] bg-white">
            {BROWSER_INTEGRATION_PLATFORMS.map((platform, idx) => {
              const status = browserStatuses[platform.id];
              const isConnected = Boolean(status?.connected);
              const displayAccountName = sanitizeBrowserAccountName(status?.accountName);
              const isChecking = Boolean(browserCheckingMap[platform.id]);
              const isConnecting = Boolean(browserConnectingMap[platform.id]);
              const rowMessage =
                !isConnected && status?.message && !isVertawCliInfraError(status.message) && !browserCliBanner
                  ? status.message
                  : null;

              return (
                <div
                  key={platform.id}
                  className={`flex items-center gap-4 px-5 py-4 transition-colors hover:bg-[#FCFAF7] ${
                    idx < BROWSER_INTEGRATION_PLATFORMS.length - 1 ? "border-b border-[#F0EBE1]" : ""
                  }`}
                >
                  <div className="flex min-w-[180px] items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B1B2B] text-xs font-semibold text-white">
                      {idx + 1}
                    </span>
                    <PlatformIcon platform={platform.id} size={36} />
                    <div className="min-w-0">
                      <span className="text-sm font-medium text-[#0B1B2B]">{platform.name}</span>
                      {isConnected && displayAccountName ? (
                        <span className="mt-0.5 flex items-center gap-1 text-xs text-emerald-600">
                          <CheckCircle2 size={11} />
                          {displayAccountName}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="min-w-0 flex-1 text-xs text-slate-400">
                    {isConnected && status?.lastCheckedAt ? (
                      <div>最后检查 {formatLastCheckedAt(status.lastCheckedAt)}</div>
                    ) : null}
                    {isConnected && status?.message && !isVertawCliInfraError(status.message) ? (
                      <div
                        className={`mt-0.5 break-all ${
                          isVertawWhoamiFailureText(status.message) ? "text-amber-600" : "text-emerald-700"
                        }`}
                      >
                        {status.message}
                      </div>
                    ) : null}
                    {rowMessage ? <span className="text-amber-600">{rowMessage}</span> : null}
                    {isConnecting ? (
                      <span className="text-amber-600">正在启动 vertaw-cli 登录…</span>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {isConnected ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleBrowserCheck(platform.id)}
                          disabled={isChecking || isConnecting}
                          title="刷新状态（whoami）"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E0D0] text-slate-400 transition-colors hover:bg-slate-50 hover:text-slate-600 disabled:opacity-50"
                        >
                          {isChecking ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <RefreshCw size={13} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBrowserDisconnect(platform.id)}
                          disabled={isChecking || isConnecting}
                          title="移除配置"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E0D0] text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-500 disabled:opacity-50"
                        >
                          <Trash2 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleBrowserConnect(platform.id)}
                          disabled={isConnecting || isChecking}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-[#D4AF37]/35 hover:text-[#9A7A1C] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isConnecting ? <Loader2 size={14} className="animate-spin" /> : null}
                          重新连接
                        </button>
                        <span className="inline-flex items-center gap-1 px-1 text-sm font-medium text-emerald-700">
                          <CheckCircle2 size={14} />
                          已连接
                        </span>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleBrowserConnect(platform.id)}
                        disabled={isConnecting}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B1B2B] bg-[#0B1B2B] px-4 py-2 text-sm font-medium text-white transition-all hover:bg-[#162D44] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isConnecting ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <ExternalLink size={14} />
                        )}
                        去连接
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {facebookPageSelection && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-md rounded-2xl border border-[#E8E0D0] bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-[#0B1B2B]">选择 Facebook 主页</h3>
            <p className="mt-1 text-sm text-slate-500">请选择要连接的 Facebook 主页</p>
            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto">
              {facebookPageSelection.pages.map((page) => (
                <button
                  key={page.id}
                  type="button"
                  onClick={() => void handleFacebookPageSelect(page.id)}
                  disabled={isCompletingFacebookOAuth}
                  className="flex w-full items-center gap-3 rounded-xl border border-[#E8E0D0] bg-white px-4 py-3 text-left transition-colors hover:border-[#D4AF37]/35 hover:bg-[#FCFAF7] disabled:opacity-50"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#2563EB] text-sm font-semibold text-white">
                    F
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-[#0B1B2B]">{page.name}</div>
                    <div className="text-xs text-slate-400">{page.category}</div>
                  </div>
                  {isCompletingFacebookOAuth ? (
                    <Loader2 size={14} className="animate-spin text-[#D4AF37]" />
                  ) : null}
                </button>
              ))}
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setFacebookPageSelection(null);
                  setFacebookConnecting(false);
                }}
                className="rounded-lg px-4 py-2 text-sm text-slate-500 hover:bg-slate-50"
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
