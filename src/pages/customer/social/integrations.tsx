"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { PlatformIcon } from "@/components/social/platform-icon";
import { toast } from "sonner";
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
import { API_INTEGRATION_PLATFORMS } from "@/lib/social/platforms";

function formatLastCheckedAt(value?: string | null) {
  if (!value) return "尚未检查";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "尚未检查";
  return date.toLocaleString("zh-CN", { hour12: false });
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

export default function SocialIntegrationsPage() {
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

  const loadApiStatuses = useCallback(async (options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent);
    if (!silent) setApiLoading(true);
    const cachedStatuses = getCachedPublishConfigStatuses([...PUBLISH_CONFIG_PLATFORM_IDS], {
      platformLabels: PUBLISH_CONFIG_PLATFORM_LABELS,
    });
    setApiStatuses(cachedStatuses);
    try {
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

  useEffect(() => {
    if (!apiLoaded && !apiLoading) {
      void loadApiStatuses();
    }
  }, [apiLoaded, apiLoading, loadApiStatuses]);

  useEffect(() => {
    const syncApi = () => {
      setApiStatuses(
        getCachedPublishConfigStatuses([...PUBLISH_CONFIG_PLATFORM_IDS], {
          platformLabels: PUBLISH_CONFIG_PLATFORM_LABELS,
        }),
      );
    };
    const onFocus = () => syncApi();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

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

  const handleRefreshAll = async () => {
    await loadApiStatuses();
    toast.success("已刷新 API 集成状态");
  };

  const apiConnectedCount = [...PUBLISH_CONFIG_PLATFORM_IDS].filter(
    (id) => apiStatuses[id]?.connected,
  ).length;

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <section className="px-2 py-4">
        <div className="flex items-start justify-between gap-6">
          <div className="flex-1 space-y-2">
            <h1 className="text-xl font-semibold text-[#0B1B2B]">API 配置</h1>
            <p className="text-sm text-slate-500">通过 OAuth 连接社媒 API 发布能力</p>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-emerald-200 bg-emerald-50 text-sm font-semibold text-emerald-700">
              {apiConnectedCount}/{API_INTEGRATION_PLATFORMS.length}
            </div>
            <button
              type="button"
              onClick={() => void handleRefreshAll()}
              disabled={apiLoading}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E0D0] bg-white px-3.5 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-[#D4AF37]/35 hover:text-[#9A7A1C] disabled:opacity-50"
            >
              {apiLoading ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              全部刷新
            </button>
          </div>
        </div>
      </section>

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
