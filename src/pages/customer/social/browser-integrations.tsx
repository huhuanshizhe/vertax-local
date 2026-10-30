"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FolderPlus,
  Loader2,
  MonitorPlay,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
  FileSearch,
  X,
} from "lucide-react";
import { PlatformIcon } from "@/components/social/platform-icon";
import { toast } from "sonner";
import {
  BROWSER_PLATFORM_DEFS,
  clearBrowserBindingConnection,
  createAccountGroup,
  deleteAccountGroup,
  getAccountGroup,
  getBrowserConfig,
  getBrowserStatus,
  listAccountGroups,
  listBrowserProfiles,
  cancelBrowserBindingAuth,
  loginBrowserBinding,
  openBrowserBindingWindow,
  saveBrowserConfig,
  startBrowser,
  upsertBrowserBinding,
  whoamiBrowserBinding,
  clearBrowserBinding,
  type FpbBrowserConfig,
  type FpbBrowserStatus,
  type FpbProfile,
  type SocialAccountGroup,
  type SocialAccountGroupDetail,
  type SocialBrowserBinding,
} from "@/lib/social/browser-integration-client";
import {
  readFpbBrowserPageCache,
  writeFpbBrowserPageCache,
} from "@/lib/social/fpb-browser-page-cache";

function formatLastCheckedAt(value?: string | null) {
  if (!value) return "尚未检查";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "尚未检查";
  return date.toLocaleString("zh-CN", { hour12: false });
}

export default function SocialBrowserIntegrationsPage() {
  const [bootCache] = useState(() => readFpbBrowserPageCache());
  const [groups, setGroups] = useState<SocialAccountGroup[]>(() => bootCache?.groups ?? []);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(() => bootCache?.activeGroupId ?? null);
  const [groupDetail, setGroupDetail] = useState<SocialAccountGroupDetail | null>(
    () => bootCache?.groupDetail ?? null,
  );
  const [profiles, setProfiles] = useState<FpbProfile[]>(() => bootCache?.profiles ?? []);
  const [browserStatus, setBrowserStatus] = useState<FpbBrowserStatus | null>(
    () => bootCache?.browserStatus ?? null,
  );
  const [browserConfig, setBrowserConfig] = useState<FpbBrowserConfig | null>(
    () => bootCache?.browserConfig ?? null,
  );
  /** 有 session 缓存则不白屏；后台静默刷新 */
  const [loading, setLoading] = useState(() => !bootCache);
  const [refreshing, setRefreshing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [configDraft, setConfigDraft] = useState({ apiToken: "", binPath: "" });
  const [configSaving, setConfigSaving] = useState(false);
  /** 同步锁：避免连点打开多个系统对话框 */
  const pickingExeLockRef = useRef(false);
  const [busyMap, setBusyMap] = useState<Record<string, string>>({});
  /** 用户主动取消的平台，login/whoami 收尾时抑制错误 toast */
  const cancelledAuthRef = useRef<Set<string>>(new Set());
  const hadSessionCacheRef = useRef(Boolean(bootCache));

  const profileMetaMap = useMemo(() => {
    const map = new Map<string, { name: string; isOpen: boolean; cdpPort: number | null }>();
    for (const p of profiles) {
      const port =
        p.remoteDebuggingPort != null && Number(p.remoteDebuggingPort) > 0
          ? Number(p.remoteDebuggingPort)
          : null;
      map.set(p.id, { name: p.name, isOpen: Boolean(p.isOpen), cdpPort: port });
    }
    return map;
  }, [profiles]);

  /** 页面关键态写入 sessionStorage，供下次同会话秒开 */
  useEffect(() => {
    writeFpbBrowserPageCache({
      profiles,
      browserStatus,
      browserConfig,
      groups,
      activeGroupId,
      groupDetail,
    });
  }, [profiles, browserStatus, browserConfig, groups, activeGroupId, groupDetail]);

  const loadAll = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    else setRefreshing(true);
    try {
      const [status, config, groupList, profileRes] = await Promise.all([
        getBrowserStatus().catch((err) => ({
          running: false,
          configured: false,
          message: err instanceof Error ? err.message : String(err),
        })),
        getBrowserConfig().catch(() => null),
        listAccountGroups().catch(() => [] as SocialAccountGroup[]),
        listBrowserProfiles()
          .then((r) => r.profiles)
          .catch(() => [] as FpbProfile[]),
      ]);
      setBrowserStatus(status);
      setBrowserConfig(config);
      setGroups(groupList);
      setProfiles(profileRes);

      let nextActive = activeGroupId;
      if (!nextActive || !groupList.some((g) => g.id === nextActive)) {
        nextActive = groupList[0]?.id ?? null;
      }
      setActiveGroupId(nextActive);
      if (nextActive) {
        const detail = await getAccountGroup(nextActive);
        setGroupDetail(detail);
      } else {
        setGroupDetail(null);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeGroupId]);

  useEffect(() => {
    // 有缓存：静默刷新，避免白屏；无缓存：正常 loading
    void loadAll({ silent: hadSessionCacheRef.current });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅首屏
  }, []);

  useEffect(() => {
    /** 每 10s 轮询；上一轮未完成则跳过，避免堆积 */
    const POLL_MS = 10000;
    let cancelled = false;
    let inFlight = false;
    const tick = () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      void Promise.all([
        getBrowserStatus()
          .then(setBrowserStatus)
          .catch(() => undefined),
        listBrowserProfiles()
          .then((r) => setProfiles(r.profiles))
          .catch(() => undefined),
      ]).finally(() => {
        inFlight = false;
      });
    };
    const timer = window.setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const selectGroup = async (id: string) => {
    setActiveGroupId(id);
    try {
      const detail = await getAccountGroup(id);
      setGroupDetail(detail);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载分组失败");
    }
  };

  const handleCreateGroup = async () => {
    const name = newGroupName.trim();
    if (!name) {
      toast.error("请填写分组名称");
      return;
    }
    setCreatingGroup(true);
    try {
      const created = await createAccountGroup(name);
      setNewGroupName("");
      setShowCreateGroup(false);
      setGroups((prev) => [created, ...prev.filter((g) => g.id !== created.id)]);
      setActiveGroupId(created.id);
      setGroupDetail(created);
      toast.success("分组已创建");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "创建失败");
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleDeleteGroup = async (id: string) => {
    if (!window.confirm("确定删除该账号分组？绑定信息将一并删除。")) return;
    try {
      await deleteAccountGroup(id);
      toast.success("已删除分组");
      const next = groups.filter((g) => g.id !== id);
      setGroups(next);
      if (activeGroupId === id) {
        const first = next[0]?.id ?? null;
        setActiveGroupId(first);
        setGroupDetail(first ? await getAccountGroup(first) : null);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    }
  };

  const isBrowserConfigured = Boolean((browserConfig?.binPath || "").trim());

  const handleStartBrowser = async () => {
    if (!isBrowserConfigured) {
      openConfigModal();
      toast.message("请先完成指纹浏览器配置");
      return;
    }
    setStarting(true);
    try {
      const status = await startBrowser();
      setBrowserStatus(status);
      toast.success(status.running ? "浏览器已启动" : "已发送启动请求");
      const profileRes = await listBrowserProfiles().catch(() => null);
      if (profileRes) setProfiles(profileRes.profiles);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "启动失败");
    } finally {
      setStarting(false);
    }
  };

  const openConfigModal = () => {
    setConfigDraft({
      apiToken: browserConfig?.apiToken || "",
      binPath: browserConfig?.binPath || "",
    });
    setConfigOpen(true);
  };

  const handlePickExe = async () => {
    if (pickingExeLockRef.current) return;
    const desktop = window.vertaxDesktop;
    if (!desktop?.pickExeFile) {
      toast.error("请在 Vertax 桌面客户端中选择 EXE 文件");
      return;
    }
    pickingExeLockRef.current = true;
    try {
      const result = await desktop.pickExeFile();
      if (!result.ok) {
        toast.error(result.error || "选择文件失败");
        return;
      }
      if (result.cancelled || !result.path) return;
      setConfigDraft((d) => ({ ...d, binPath: result.path! }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "选择文件失败");
    } finally {
      pickingExeLockRef.current = false;
    }
  };

  const handleSaveConfig = async () => {
    if (!configDraft.binPath.trim()) {
      toast.error("请选择 EXE 文件");
      return;
    }
    setConfigSaving(true);
    try {
      const saved = await saveBrowserConfig(configDraft);
      setBrowserConfig(saved);
      setConfigOpen(false);
      toast.success("浏览器配置已保存");
      void getBrowserStatus().then(setBrowserStatus);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存失败");
    } finally {
      setConfigSaving(false);
    }
  };

  const setBusy = (platform: string, action: string | null) => {
    setBusyMap((prev) => {
      const next = { ...prev };
      if (!action) delete next[platform];
      else next[platform] = action;
      return next;
    });
  };

  const refreshGroupDetail = async (groupId: string) => {
    const detail = await getAccountGroup(groupId);
    setGroupDetail(detail);
    return detail;
  };

  const handleBindProfile = async (platform: string, profileId: string) => {
    if (!activeGroupId) return;
    setBusy(platform, "bind");
    try {
      if (!profileId) {
        const detail = await clearBrowserBinding(activeGroupId, platform);
        setGroupDetail(detail);
        return;
      }
      const detail = await upsertBrowserBinding(activeGroupId, platform, { profileId });
      setGroupDetail(detail);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "绑定失败");
    } finally {
      setBusy(platform, null);
    }
  };

  const handleOpenWindow = async (platform: string) => {
    if (!activeGroupId) return;
    setBusy(platform, "open");
    try {
      await openBrowserBindingWindow(activeGroupId, platform);
      const profileRes = await listBrowserProfiles().catch(() => null);
      if (profileRes) setProfiles(profileRes.profiles);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "打开失败");
    } finally {
      setBusy(platform, null);
    }
  };

  const handleCancelAuth = async (platform: string) => {
    if (!activeGroupId) return;
    cancelledAuthRef.current.add(platform);
    try {
      await cancelBrowserBindingAuth(activeGroupId, platform);
      toast.message("已取消连接");
    } catch (err) {
      cancelledAuthRef.current.delete(platform);
      toast.error(err instanceof Error ? err.message : "取消失败");
    }
  };

  const isAuthCancelledError = (platform: string, msg: string) => {
    if (cancelledAuthRef.current.has(platform)) return true;
    return msg.includes("已取消");
  };

  const handleLogin = async (platform: string) => {
    if (!activeGroupId) return;
    if (busyMap[platform] === "login") {
      await handleCancelAuth(platform);
      return;
    }
    cancelledAuthRef.current.delete(platform);
    setBusy(platform, "login");
    try {
      const detail = await loginBrowserBinding(activeGroupId, platform);
      setGroupDetail(detail);
      const profileRes = await listBrowserProfiles().catch(() => null);
      if (profileRes) setProfiles(profileRes.profiles);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "连接失败";
      if (!isAuthCancelledError(platform, msg)) {
        toast.error(msg);
        try {
          await refreshGroupDetail(activeGroupId);
        } catch {
          /* ignore */
        }
      }
    } finally {
      cancelledAuthRef.current.delete(platform);
      setBusy(platform, null);
    }
  };

  const handleWhoami = async (platform: string) => {
    if (!activeGroupId) return;
    if (busyMap[platform] === "whoami") {
      await handleCancelAuth(platform);
      return;
    }
    cancelledAuthRef.current.delete(platform);
    setBusy(platform, "whoami");
    try {
      const detail = await whoamiBrowserBinding(activeGroupId, platform);
      setGroupDetail(detail);
      const profileRes = await listBrowserProfiles().catch(() => null);
      if (profileRes) setProfiles(profileRes.profiles);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "刷新失败";
      if (!isAuthCancelledError(platform, msg)) toast.error(msg);
    } finally {
      cancelledAuthRef.current.delete(platform);
      setBusy(platform, null);
    }
  };

  const handleDisconnect = async (platform: string) => {
    if (!activeGroupId) return;
    setBusy(platform, "disconnect");
    try {
      const detail = await clearBrowserBindingConnection(activeGroupId, platform);
      setGroupDetail(detail);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "断开失败");
    } finally {
      setBusy(platform, null);
    }
  };

  const running = Boolean(browserStatus?.running);
  const available = browserStatus?.available === true;
  const statusHint = running ? (available ? "API 可用" : "API 不可用") : null;
  const bindingsByPlatform = useMemo(() => {
    const map = new Map<string, SocialBrowserBinding>();
    for (const p of groupDetail?.platforms || []) map.set(p.platform, p);
    return map;
  }, [groupDetail]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#0B1B2B]">浏览器集成</h1>
          <p className="mt-1 text-sm text-slate-500">
            按账号分组绑定指纹浏览器 profile，通过 opencli 完成登录与状态检查
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-[#E8E0D0] bg-white px-3 py-2 text-sm">
            <span
              className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                running && available
                  ? "bg-emerald-500"
                  : running
                    ? "bg-amber-400"
                    : "bg-slate-300"
              }`}
            />
            <span className="text-[#0B1B2B]">
              {running ? "浏览器运行中" : "浏览器未运行"}
              {statusHint ? (
                <span className="ml-1.5 text-xs font-normal text-slate-500">{statusHint}</span>
              ) : null}
            </span>
            <button
              type="button"
              onClick={openConfigModal}
              className="rounded-md p-1 text-slate-500 hover:bg-[#FCFAF7] hover:text-[#0B1B2B]"
              title="修改浏览器配置"
            >
              <Settings2 size={16} />
            </button>
            {!running ? (
              <button
                type="button"
                onClick={() => void handleStartBrowser()}
                disabled={starting}
                className="ml-1 inline-flex items-center gap-1 rounded-lg bg-[#0B1B2B] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#10263B] disabled:opacity-60"
              >
                {starting ? <Loader2 size={12} className="animate-spin" /> : <MonitorPlay size={12} />}
                启动浏览器
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => void loadAll({ silent: true })}
            disabled={refreshing || loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8E0D0] bg-white px-3 py-2 text-sm font-medium text-[#0B1B2B] hover:bg-[#FCFAF7] disabled:opacity-60"
          >
            <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
            全部刷新
          </button>
        </div>
      </div>

      {browserStatus?.message ? (
        <div
          className={`rounded-xl border px-4 py-2 text-sm ${
            running && !available
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
        >
          {browserStatus.message}
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center py-24 text-slate-400">
          <Loader2 className="animate-spin" size={20} />
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#E8E0D0] bg-white px-6 py-20 text-center">
          <FolderPlus className="mb-3 text-slate-300" size={36} />
          <p className="text-base font-medium text-[#0B1B2B]">暂无账号分组</p>
          <p className="mt-1 text-sm text-slate-500">创建分组后可为每组绑定六大社媒与指纹 profile</p>
          <button
            type="button"
            onClick={() => setShowCreateGroup(true)}
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#0B1B2B] px-4 py-2 text-sm font-medium text-white hover:bg-[#10263B]"
          >
            <Plus size={14} /> 创建分组
          </button>
        </div>
      ) : (
        <div className="flex min-h-[520px] gap-4">
          <aside className="w-56 shrink-0 rounded-2xl border border-[#E8E0D0] bg-white p-3">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-xs font-medium uppercase tracking-wide text-slate-400">账号分组</span>
              <button
                type="button"
                onClick={() => setShowCreateGroup(true)}
                className="rounded-md p-1 text-slate-500 hover:bg-[#FCFAF7] hover:text-[#0B1B2B]"
                title="创建分组"
              >
                <Plus size={14} />
              </button>
            </div>
            <ul className="space-y-1">
              {groups.map((g) => (
                <li key={g.id}>
                  <div
                    className={`group flex items-center gap-1 rounded-xl px-2 py-2 text-sm ${
                      activeGroupId === g.id ? "bg-[#0B1B2B] text-white" : "text-[#0B1B2B] hover:bg-[#FCFAF7]"
                    }`}
                  >
                    <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => void selectGroup(g.id)}>
                      {g.name}
                    </button>
                    <button
                      type="button"
                      className={`rounded p-1 opacity-0 group-hover:opacity-100 ${
                        activeGroupId === g.id ? "hover:bg-white/10" : "hover:bg-slate-100"
                      }`}
                      onClick={() => void handleDeleteGroup(g.id)}
                      title="删除"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </aside>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex items-baseline justify-between px-1">
              <h2 className="text-lg font-semibold text-[#0B1B2B]">
                {groupDetail?.name || "分组"} · 浏览器集成
              </h2>
              <span
                className={`text-xs font-medium ${
                  (groupDetail?.platforms || []).filter((p) => p.connected).length > 0
                    ? "text-emerald-600"
                    : "text-slate-400"
                }`}
              >
                {(groupDetail?.platforms || []).filter((p) => p.connected).length}/
                {BROWSER_PLATFORM_DEFS.length} 已连接
              </span>
            </div>

            <div className="overflow-hidden rounded-2xl border border-[#E8E0D0] bg-white">
              {BROWSER_PLATFORM_DEFS.map((plat, index) => {
                const binding = bindingsByPlatform.get(plat.id);
                const connected = Boolean(binding?.connected);
                const profileId = binding?.profileId || "";
                const profileMeta = profileId ? profileMetaMap.get(profileId) : undefined;
                const isOpen = Boolean(profileMeta?.isOpen);
                const cdpPort = profileMeta?.cdpPort ?? null;
                const busy = busyMap[plat.id];
                // Name comes from live FPB list by profileId; SQLite only stores id.
                const liveProfileName = profileMeta?.name || null;
                const displayName = binding?.accountName || liveProfileName || null;

                return (
                  <div
                    key={plat.id}
                    className={`flex flex-wrap items-center gap-4 px-5 py-4 transition-colors hover:bg-[#FCFAF7] ${
                      index < BROWSER_PLATFORM_DEFS.length - 1 ? "border-b border-[#F0EBE1]" : ""
                    }`}
                  >
                    <div className="flex min-w-[200px] items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B1B2B] text-xs font-semibold text-white">
                        {index + 1}
                      </span>
                      <PlatformIcon platform={plat.id} size={36} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-[#0B1B2B]">{plat.name}</span>
                        </div>
                        {connected && displayName ? (
                          <span className="flex items-center gap-1 text-xs text-emerald-600">
                            <CheckCircle2 size={11} />
                            {displayName}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 text-xs text-slate-400">
                      {connected ? (
                        <div className="space-y-0.5">
                          {liveProfileName || profileId ? (
                            <div>Profile {liveProfileName || profileId}</div>
                          ) : null}
                          {binding?.lastCheckedAt ? (
                            <div>最后检查 {formatLastCheckedAt(binding.lastCheckedAt)}</div>
                          ) : null}
                        </div>
                      ) : (
                        <select
                          className="w-36 rounded-lg border border-[#E8E0D0] bg-white px-2.5 py-1.5 text-sm text-[#0B1B2B] disabled:cursor-not-allowed disabled:opacity-50"
                          value={profileId}
                          disabled={!running || Boolean(busy)}
                          title={!running ? "请先启动浏览器" : undefined}
                          onChange={(e) => {
                            void handleBindProfile(plat.id, e.target.value);
                          }}
                        >
                          <option value="">选择 profile</option>
                          {profiles.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!running || !profileId || Boolean(busy)}
                        onClick={() => void handleOpenWindow(plat.id)}
                        title={
                          !running
                            ? "请先启动浏览器"
                            : cdpPort != null
                              ? `打开窗口 · CDP :${cdpPort}`
                              : "打开窗口"
                        }
                        className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                          isOpen
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            : "border-[#E8E0D0] text-slate-500 hover:bg-slate-50 hover:text-slate-700"
                        }`}
                      >
                        {busy === "open" ? <Loader2 size={13} className="animate-spin" /> : <MonitorPlay size={13} />}
                        打开窗口
                      </button>

                      {connected ? (
                        <>
                          <button
                            type="button"
                            disabled={busy === "whoami" ? false : !running || Boolean(busy)}
                            onClick={() => void handleWhoami(plat.id)}
                            title={
                              busy === "whoami"
                                ? "取消"
                                : !running
                                  ? "请先启动浏览器"
                                  : "刷新状态"
                            }
                            className="group inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E0D0] text-slate-400 transition-colors hover:bg-slate-50 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {busy === "whoami" ? (
                              <Loader2 size={13} className="animate-spin group-hover:hidden" />
                            ) : (
                              <RefreshCw size={13} />
                            )}
                            {busy === "whoami" ? (
                              <span className="hidden text-[10px] font-medium text-red-500 group-hover:inline">取消</span>
                            ) : null}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => void handleDisconnect(plat.id)}
                            title="断开连接"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E0D0] text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-500 disabled:opacity-50"
                          >
                            <Trash2 size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={busy === "login" ? false : !running || Boolean(busy)}
                            onClick={() => void handleLogin(plat.id)}
                            title={
                              busy === "login"
                                ? "取消"
                                : !running
                                  ? "请先启动浏览器"
                                  : "重新连接"
                            }
                            className="group inline-flex min-w-[6.5rem] items-center justify-center gap-1.5 rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-red-200 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {busy === "login" ? (
                              <>
                                <span className="inline-flex items-center gap-1.5 group-hover:hidden">
                                  <Loader2 size={14} className="animate-spin" />
                                  重新连接
                                </span>
                                <span className="hidden items-center gap-1.5 group-hover:inline-flex">
                                  <X size={14} />
                                  取消
                                </span>
                              </>
                            ) : (
                              "重新连接"
                            )}
                          </button>
                          <span className="inline-flex items-center gap-1 px-1 text-sm font-medium text-emerald-700">
                            <CheckCircle2 size={14} />
                            已连接
                          </span>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={
                            busy === "login" ? false : !running || !profileId || Boolean(busy)
                          }
                          onClick={() => void handleLogin(plat.id)}
                          title={
                            busy === "login"
                              ? "取消"
                              : !running
                                ? "请先启动浏览器"
                                : "去连接"
                          }
                          className={`group inline-flex min-w-[6.5rem] items-center justify-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-medium transition-all disabled:cursor-not-allowed ${
                            busy === "login"
                              ? "border-[#0B1B2B] bg-[#0B1B2B] text-white opacity-80 hover:border-red-600 hover:bg-red-600 hover:opacity-100"
                              : "border-[#0B1B2B] bg-[#0B1B2B] text-white hover:bg-[#162D44] disabled:opacity-50"
                          }`}
                        >
                          {busy === "login" ? (
                            <>
                              <span className="inline-flex items-center gap-1.5 group-hover:hidden">
                                <Loader2 size={14} className="animate-spin" />
                                去连接
                              </span>
                              <span className="hidden items-center gap-1.5 group-hover:inline-flex">
                                <X size={14} />
                                取消
                              </span>
                            </>
                          ) : (
                            <>
                              <ExternalLink size={14} />
                              去连接
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {showCreateGroup ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-lg font-semibold text-[#0B1B2B]">创建账号分组</h3>
            <label className="mt-4 block text-sm text-slate-600">
              名称
              <input
                className="mt-1.5 w-full rounded-xl border border-[#E8E0D0] px-3 py-2 text-sm"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="例如：北美运营组"
                autoFocus
              />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-xl border border-[#E8E0D0] px-4 py-2 text-sm"
                onClick={() => setShowCreateGroup(false)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={creatingGroup}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1B2B] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
                onClick={() => void handleCreateGroup()}
              >
                {creatingGroup ? <Loader2 size={14} className="animate-spin" /> : null}
                创建
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {configOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-lg font-semibold text-[#0B1B2B]">指纹浏览器配置</h3>
            <p className="mt-1 text-xs text-slate-500">
              API Base：{browserConfig?.baseUrl || "http://localhost:50213"}（环境变量 FPB_BASE_URL）
            </p>
            <label className="mt-4 block text-sm text-slate-600">
              EXE 文件
              <div className="mt-1.5 flex gap-2">
                <div className="min-w-0 flex-1 truncate rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-2 text-sm font-mono text-[#0B1B2B]">
                  {configDraft.binPath || (
                    <span className="font-sans text-slate-400">尚未选择（请选择 YunLogin.exe）</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={configSaving}
                  onClick={() => void handlePickExe()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#E8E0D0] bg-white px-3 py-2 text-sm font-medium text-[#0B1B2B] hover:bg-[#FCFAF7] disabled:opacity-60"
                >
                  <FileSearch size={14} />
                  选择文件
                </button>
              </div>
            </label>
            <label className="mt-3 block text-sm text-slate-600">
              API Token（可选）
              <input
                className="mt-1.5 w-full rounded-xl border border-[#E8E0D0] px-3 py-2 text-sm font-mono"
                value={configDraft.apiToken}
                onChange={(e) => setConfigDraft((d) => ({ ...d, apiToken: e.target.value }))}
                placeholder="可选 Bearer Token"
              />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-xl border border-[#E8E0D0] px-4 py-2 text-sm"
                onClick={() => setConfigOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={configSaving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1B2B] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
                onClick={() => void handleSaveConfig()}
              >
                {configSaving ? <Loader2 size={14} className="animate-spin" /> : null}
                保存
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
