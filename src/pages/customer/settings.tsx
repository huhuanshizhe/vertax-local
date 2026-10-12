"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, RefreshCw, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useClientLoginUser } from "@/contexts/client-login-context";
import { useLicense } from "@/contexts/license-context";
import type { ClientLoginUser } from "@/lib/auth/client-login";
import { clearClientLicense } from "@/lib/license/python-client";
import {
  clearStoredUnlockToken,
  getStoredUnlockToken,
  getTaskSettings,
  patchTaskSettings,
  purgeTaskSettingsGroup,
  resetMonthlyLeadsRemaining,
  unlockTaskSettings,
  updateDiscoveryIntervalMinutes,
  updateDiscoveryProvider,
} from "@/lib/task-settings/python-client";
import type { TaskSettingsGroup, TaskSettingsGroupKey, TaskSettingsPayload } from "@/lib/task-settings/types";

const FLAG_BY_GROUP: Record<
  TaskSettingsGroupKey,
  "discovery_enabled" | "discovery_info_enabled" | "kb_enabled" | "growth_enabled"
> = {
  discovery: "discovery_enabled",
  discovery_info: "discovery_info_enabled",
  kb: "kb_enabled",
  growth: "growth_enabled",
};

function displayRemainingInput(data: TaskSettingsPayload | null): string {
  if (!data) return "";
  // -1 = 不限制 → 输入框留空；其余整数（含 0、负数）原样回填
  const remaining = data.monthly_leads_remaining;
  if (typeof remaining === "number" && Number.isFinite(remaining) && remaining !== -1) {
    return String(remaining);
  }
  const display = data.monthly_leads_remaining_display;
  if (typeof display === "number" && Number.isFinite(display) && display !== -1) {
    return String(display);
  }
  return "";
}

function formatStoredRemaining(data: TaskSettingsPayload | null): string {
  if (!data) return "—";
  const remaining = data.monthly_leads_remaining;
  if (typeof remaining !== "number" || !Number.isFinite(remaining)) return "—";
  if (remaining === -1) return "不限制";
  return String(remaining);
}

function displayIntervalInput(data: TaskSettingsPayload | null): string {
  if (!data) return "";
  const raw = data.discovery_interval_minutes;
  const minutes = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(minutes) || minutes < 1) return "";
  return String(Math.trunc(minutes));
}

function formatStoredInterval(data: TaskSettingsPayload | null): string {
  const text = displayIntervalInput(data);
  return text || "—";
}

function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "true" : "false";
  const text = String(value).trim();
  return text || "—";
}

function formatAuditDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.toLocaleString()}（${value}）`;
}

const LOGIN_AUDIT_FIELDS: Array<{
  key: keyof ClientLoginUser;
  label: string;
  format?: (user: ClientLoginUser) => string;
}> = [
  { key: "authenticated", label: "authenticated" },
  { key: "userId", label: "userId" },
  { key: "name", label: "name" },
  { key: "email", label: "email" },
  { key: "phone", label: "phone" },
  { key: "company", label: "company" },
  {
    key: "loggedInAt",
    label: "loggedInAt",
    format: (user) => formatAuditDate(user.loggedInAt),
  },
  {
    key: "updatedAt",
    label: "updatedAt",
    format: (user) => formatAuditDate(user.updatedAt),
  },
];

function ClientLoginAuditPanel() {
  const { user, loading, refresh } = useClientLoginUser();
  const [refreshing, setRefreshing] = useState(false);

  const rawJson = useMemo(() => JSON.stringify(user, null, 2), [user]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await refresh();
      toast.success("已刷新登录态");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "刷新失败");
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <aside className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#111827]">登录用户信息</h2>
          <p className="mt-1 text-sm leading-6 text-[#6B7280]">
            本机 client_login_user 单例记录，用于审计当前客户端登录态。
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={loading || refreshing}
          onClick={() => void handleRefresh()}
        >
          {loading || refreshing ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          )}
          刷新
        </Button>
      </div>

      <div className="mt-4 space-y-0 divide-y divide-[#F3F4F6] rounded-xl border border-[#F3F4F6] bg-[#FAFAF9]">
        {LOGIN_AUDIT_FIELDS.map((field) => {
          const raw = user?.[field.key];
          const display = field.format && user ? field.format(user) : formatAuditValue(raw);
          return (
            <div
              key={field.key}
              className="flex flex-col gap-0.5 px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
            >
              <span className="shrink-0 font-mono text-[11px] text-[#9CA3AF]">{field.label}</span>
              <span
                className="min-w-0 break-all text-right text-sm font-medium text-[#111827]"
                title={
                  typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean"
                    ? String(raw)
                    : undefined
                }
              >
                {display}
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-4">
        <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-[#9CA3AF]">Raw JSON</p>
        <pre className="max-h-[280px] overflow-auto rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] p-3 font-mono text-[11px] leading-5 text-[#374151]">
          {rawJson}
        </pre>
      </div>
    </aside>
  );
}

export default function TaskSettingsPage() {
  const { refresh: refreshLicense, status: licenseStatus, record: licenseRecord } = useLicense();
  const [unlocked, setUnlocked] = useState(false);
  const [gateReady, setGateReady] = useState(false);
  const [accessCode, setAccessCode] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [data, setData] = useState<TaskSettingsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingFlag, setSavingFlag] = useState<string | null>(null);
  const [purging, setPurging] = useState<string | null>(null);
  const [clearingLicense, setClearingLicense] = useState(false);
  const [quotaInput, setQuotaInput] = useState("");
  const [savingQuota, setSavingQuota] = useState(false);
  const [intervalInput, setIntervalInput] = useState("");
  const [savingInterval, setSavingInterval] = useState(false);
  const [savingProvider, setSavingProvider] = useState(false);
  const [confirm, setConfirm] = useState<
    | { type: "toggle"; group: TaskSettingsGroup; next: boolean }
    | { type: "purge"; group: TaskSettingsGroupKey | "all"; label: string }
    | { type: "clear-license" }
    | { type: "provider"; next: string; label: string }
    | null
  >(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await getTaskSettings();
      setData(payload);
      setQuotaInput(displayRemainingInput(payload));
      setIntervalInput(displayIntervalInput(payload));
      setUnlocked(true);
    } catch (error) {
      clearStoredUnlockToken();
      setUnlocked(false);
      setData(null);
      toast.error(error instanceof Error ? error.message : "加载任务设置失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = getStoredUnlockToken();
    if (token) {
      setUnlocked(true);
      void load().finally(() => setGateReady(true));
    } else {
      setUnlocked(false);
      setGateReady(true);
    }
  }, [load]);

  async function handleUnlock() {
    const code = accessCode.trim();
    if (!code) {
      toast.error("请输入访问验证码");
      return;
    }
    setUnlocking(true);
    try {
      await unlockTaskSettings(code);
      setAccessCode("");
      setUnlocked(true);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "验证失败");
    } finally {
      setUnlocking(false);
    }
  }

  async function applyToggle(group: TaskSettingsGroup, next: boolean) {
    const flag = FLAG_BY_GROUP[group.key];
    setSavingFlag(group.key);
    try {
      const payload = await patchTaskSettings({ [flag]: next });
      setData(payload);
      setQuotaInput(displayRemainingInput(payload));
      setIntervalInput(displayIntervalInput(payload));
      toast.success(next ? `已开启：${group.label}` : `已暂停：${group.label}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "更新失败");
    } finally {
      setSavingFlag(null);
      setConfirm(null);
    }
  }

  async function applyPurge(group: TaskSettingsGroupKey | "all", label: string) {
    setPurging(group);
    try {
      const result = await purgeTaskSettingsGroup(group);
      toast.success(`${label}已清除 ${result.removed} 条排队任务`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "清除失败");
    } finally {
      setPurging(null);
      setConfirm(null);
    }
  }

  async function applyClearLicense() {
    setClearingLicense(true);
    try {
      await clearClientLicense();
      await refreshLicense();
      toast.success("已清空本地授权信息，客户需重新订阅并应用授权码");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "清空授权失败");
    } finally {
      setClearingLicense(false);
      setConfirm(null);
    }
  }

  async function applyQuotaReset() {
    const trimmed = quotaInput.trim();
    if (trimmed !== "") {
      const num = Number(trimmed);
      if (!Number.isInteger(num)) {
        toast.error("本月获客余量须为整数");
        return;
      }
      if (num < 0) {
        toast.error("不可填写负数；不填表示不限制");
        return;
      }
    }

    setSavingQuota(true);
    try {
      const payload = await resetMonthlyLeadsRemaining(trimmed);
      setData(payload);
      setQuotaInput(displayRemainingInput(payload));
      setIntervalInput(displayIntervalInput(payload));
      const remaining = payload.monthly_leads_remaining;
      toast.success(
        typeof remaining === "number" && remaining !== -1
          ? `本月获客余量已重置为 ${remaining}`
          : "本月获客余量已重置为不限制",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "重置失败");
    } finally {
      setSavingQuota(false);
    }
  }

  async function applyIntervalSave() {
    const parsed = Number(intervalInput.trim());
    if (!Number.isInteger(parsed) || parsed < 1) {
      toast.error("发现间隔须为不少于 1 的整数分钟");
      return;
    }
    if (parsed > 1440) {
      toast.error("发现间隔不能超过 1440 分钟");
      return;
    }

    setSavingInterval(true);
    try {
      const payload = await updateDiscoveryIntervalMinutes(parsed);
      setData(payload);
      setQuotaInput(displayRemainingInput(payload));
      setIntervalInput(displayIntervalInput(payload) || String(parsed));
      toast.success(`发现间隔已设为 ${displayIntervalInput(payload) || parsed} 分钟`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存发现间隔失败");
    } finally {
      setSavingInterval(false);
    }
  }

  async function applyProviderSave(next: string, label: string) {
    setSavingProvider(true);
    try {
      const payload = await updateDiscoveryProvider(next);
      setData(payload);
      setQuotaInput(displayRemainingInput(payload));
      setIntervalInput(displayIntervalInput(payload));
      toast.success(`获客发现通道已切换为：${label}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "切换获客发现通道失败");
    } finally {
      setSavingProvider(false);
      setConfirm(null);
    }
  }

  const providerOptions = useMemo(() => {
    if (data?.discovery_providers?.length) return data.discovery_providers;
    return [
      {
        id: "local",
        label: "本地调用 AI",
        description: "本机并发 Exa/Tavily 等渠道检索，再用 LLM 抽取公司入候选池。",
      },
      {
        id: "online",
        label: "线上获客 API",
        description: "调用 aihuokeagent 公开扫描接口获取公司列表，规则映射后入候选池。",
      },
    ];
  }, [data?.discovery_providers]);

  const currentProvider = data?.discovery_provider || "local";
  const currentProviderMeta = providerOptions.find((item) => item.id === currentProvider);

  const showGate = gateReady && !unlocked;

  return (
    <div className="relative mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827]">任务设置</h1>
          <p className="mt-1 text-sm text-[#6B7280]">
            管理后台异步任务开关，并按类型清除队列中排队的任务。此页不在侧栏展示，仅知情管理员通过 URL
            （/admin/settings）访问。
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)] lg:items-start">
        <ClientLoginAuditPanel />

        <div className="min-w-0 space-y-6">
          {unlocked ? (
            <>
              {loading && !data ? (
                <div className="flex items-center gap-2 text-sm text-[#6B7280]">
                  <Loader2 className="h-4 w-4 animate-spin" /> 加载中...
                </div>
              ) : null}

              <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-[#111827]">本月获客余量重置</h2>
                    <p className="mt-1 text-sm leading-6 text-[#6B7280]">
                      手动覆盖雷达发现的本月剩余配额。重置后会按授权与模块状态重新打开「获客自动发现」（若条件满足）。
                    </p>
                  </div>
                  {data?.monthly_leads_period ? (
                    <span className="mt-1 shrink-0 rounded-md border border-[#E8E0D0] bg-[#FCFAF7] px-2 py-0.5 text-[11px] text-[#6B7280]">
                      账期 {data.monthly_leads_period}
                    </span>
                  ) : null}
                </div>

                <div className="mt-4 max-w-md space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <label className="text-sm font-medium text-[#374151]">本月获客余量重置</label>
                    <span className="text-xs text-[#6B7280]">
                      当前余量：
                      <span className="ml-1 font-medium text-[#111827]">{formatStoredRemaining(data)}</span>
                    </span>
                  </div>
                  <Input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={quotaInput}
                    placeholder="不填表示不限制"
                    onChange={(e) => setQuotaInput(e.target.value)}
                    disabled={savingQuota || loading}
                  />
                  <p className="text-xs text-[#6B7280]">不填表示不限制；可填 0；不可填写负数。</p>
                  {data && typeof data.monthly_leads_limit === "number" && data.monthly_leads_limit > 0 ? (
                    <p className="text-xs text-[#9CA3AF]">当前授权每月上限：{data.monthly_leads_limit}</p>
                  ) : null}
                </div>

                <div className="mt-4 flex justify-end border-t border-[#F3F4F6] pt-4">
                  <Button type="button" onClick={() => void applyQuotaReset()} disabled={savingQuota || loading}>
                    {savingQuota ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                    保存重置
                  </Button>
                </div>
              </section>

              <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
                <div>
                  <h2 className="text-base font-semibold text-[#111827]">发现间隔（分钟）</h2>
                  <p className="mt-1 text-sm leading-6 text-[#6B7280]">
                    超级管理员通道：可任意设置自动发现调度间隔。工作台对普通用户仍强制不少于 30 分钟。
                  </p>
                </div>

                <div className="mt-4 max-w-md space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <label className="text-sm font-medium text-[#374151]">发现间隔（分钟）</label>
                    <span className="text-xs text-[#6B7280]">
                      当前间隔：
                      <span className="ml-1 font-medium text-[#111827]">{formatStoredInterval(data)}</span>
                      <span className="ml-0.5">分钟</span>
                    </span>
                  </div>
                  <Input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={intervalInput}
                    placeholder="例如 5"
                    onChange={(e) => setIntervalInput(e.target.value)}
                    disabled={savingInterval || loading}
                  />
                  <p className="text-xs text-[#6B7280]">最少 1 分钟，最多 1440 分钟。</p>
                </div>

                <div className="mt-4 flex justify-end border-t border-[#F3F4F6] pt-4">
                  <Button type="button" onClick={() => void applyIntervalSave()} disabled={savingInterval || loading}>
                    {savingInterval ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                    保存间隔
                  </Button>
                </div>
              </section>

              <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
                <div>
                  <h2 className="text-base font-semibold text-[#111827]">获客发现通道</h2>
                  <p className="mt-1 text-sm leading-6 text-[#6B7280]">
                    控制第一步「取公司列表入候选池」走本地 AI，还是调用线上获客 API。后续可扩展更多通道。
                  </p>
                </div>

                <div className="mt-4 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {providerOptions.map((option) => {
                      const selected = currentProvider === option.id;
                      return (
                        <Button
                          key={option.id}
                          type="button"
                          variant={selected ? "default" : "outline"}
                          size="sm"
                          disabled={savingProvider || loading}
                          onClick={() => {
                            if (option.id === currentProvider) return;
                            setConfirm({
                              type: "provider",
                              next: option.id,
                              label: option.label,
                            });
                          }}
                        >
                          {option.label}
                        </Button>
                      );
                    })}
                  </div>
                  {currentProviderMeta ? (
                    <p className="text-sm leading-6 text-[#6B7280]">{currentProviderMeta.description}</p>
                  ) : null}
                  <p className="text-xs text-[#9CA3AF]">
                    线上 API 凭据：
                    {data?.leadgen_service_api_configured
                      ? "已配置 LEADGEN_SERVICE_API_URL / LEADGEN_SERVICE_API_KEY"
                      : "未配置（切换到线上后，执行发现会失败）"}
                  </p>
                </div>
              </section>

              <div className="space-y-4">
                {(data?.groups ?? []).map((group) => (
                  <section key={group.key} className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <h2 className="text-base font-semibold text-[#111827]">{group.label}</h2>
                        <p className="mt-1 text-sm leading-6 text-[#6B7280]">{group.description}</p>
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {(group.task_names ?? []).map((name) => (
                            <span
                              key={name}
                              className="rounded-md border border-[#E8E0D0] bg-[#FCFAF7] px-2 py-0.5 font-mono text-[11px] text-[#6B7280]"
                            >
                              {name}
                            </span>
                          ))}
                        </div>
                        <p className="mt-2 text-[11px] text-[#9CA3AF]">
                          队列：{(group.queues ?? []).join(", ") || "无"}
                          {group.key === "discovery" ? " · 关闭后仍可手动发现" : ""}
                        </p>
                      </div>
                      <Switch
                        checked={group.enabled}
                        disabled={savingFlag === group.key}
                        onCheckedChange={(next) => setConfirm({ type: "toggle", group, next })}
                      />
                    </div>
                    <div className="mt-4 flex justify-end border-t border-[#F3F4F6] pt-4">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={purging !== null}
                        onClick={() =>
                          setConfirm({
                            type: "purge",
                            group: group.key,
                            label: group.label,
                          })
                        }
                      >
                        {purging === group.key ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="mr-2 h-4 w-4" />
                        )}
                        清除该组排队任务
                      </Button>
                    </div>
                  </section>
                ))}
              </div>

              <section className="rounded-2xl border border-red-100 bg-red-50/40 p-5">
                <h2 className="text-base font-semibold text-[#111827]">全部队列</h2>
                <p className="mt-1 text-sm text-[#6B7280]">
                  清除 default / kb / discovery / high 中所有受管任务类型的排队消息。不影响正在执行中的任务。
                </p>
                <div className="mt-4 flex justify-end">
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={purging !== null}
                    onClick={() => setConfirm({ type: "purge", group: "all", label: "全部类型" })}
                  >
                    {purging === "all" ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="mr-2 h-4 w-4" />
                    )}
                    清除全部排队任务
                  </Button>
                </div>
              </section>

              <section className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5">
                <h2 className="text-base font-semibold text-[#111827]">清空授权信息</h2>
                <p className="mt-1 text-sm leading-6 text-[#6B7280]">
                  删除本机已应用的授权码记录，并关闭获客相关自动发现开关。打包出货前使用，交给客户后由其自行重新订阅并填入授权码。
                </p>
                <p className="mt-2 text-xs text-[#9CA3AF]">
                  当前状态：{licenseStatus}
                  {licenseRecord?.customer_name ? ` · ${licenseRecord.customer_name}` : ""}
                  {licenseRecord?.code ? ` · ${licenseRecord.code.slice(0, 12)}…` : ""}
                </p>
                <div className="mt-4 flex justify-end">
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={clearingLicense || licenseStatus === "none"}
                    onClick={() => setConfirm({ type: "clear-license" })}
                  >
                    {clearingLicense ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="mr-2 h-4 w-4" />
                    )}
                    清空授权信息
                  </Button>
                </div>
              </section>
            </>
          ) : null}
        </div>
      </div>

      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirm?.type === "toggle"
                ? confirm.next
                  ? `确认开启：${confirm.group.label}`
                  : `确认暂停：${confirm.group.label}`
                : confirm?.type === "clear-license"
                  ? "确认清空授权信息"
                  : confirm?.type === "provider"
                    ? `确认切换获客发现通道：${confirm.label}`
                    : `确认清除：${confirm?.label}`}
            </DialogTitle>
            <DialogDescription className="text-sm leading-6">
              {confirm?.type === "toggle"
                ? confirm.next
                  ? "开启后将恢复对应 APScheduler 调度（如有），并允许相关任务入队。"
                  : "关闭后将暂停对应定时任务，并尝试终止正在执行的同类任务，同时清除该组排队任务。"
                : confirm?.type === "clear-license"
                  ? "将删除本机 client_license 记录并关闭获客自动发现。此操作不可恢复，客户需重新购买/签发授权码后才能使用付费模块。"
                  : confirm?.type === "provider"
                    ? "切换后，下一次自动或手动发现将使用新的获客通道。正在执行中的发现任务不受影响。"
                    : "将按任务名过滤删除对应队列中的排队消息。已在 Worker 执行中的任务不会被此操作停止。"}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirm(null)}>
              取消
            </Button>
            <Button
              type="button"
              variant={
                confirm?.type === "purge" || confirm?.type === "clear-license"
                  ? "destructive"
                  : "default"
              }
              disabled={
                savingFlag !== null || purging !== null || clearingLicense || savingProvider
              }
              onClick={() => {
                if (!confirm) return;
                if (confirm.type === "toggle") {
                  void applyToggle(confirm.group, confirm.next);
                } else if (confirm.type === "clear-license") {
                  void applyClearLicense();
                } else if (confirm.type === "provider") {
                  void applyProviderSave(confirm.next, confirm.label);
                } else {
                  void applyPurge(confirm.group, confirm.label);
                }
              }}
            >
              确认
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showGate} onOpenChange={() => undefined}>
        <DialogContent
          className="sm:max-w-md"
          showCloseButton={false}
          onPointerDownOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>访问验证</DialogTitle>
            <DialogDescription className="text-sm leading-6">
              此页仅供管理员操作。请输入访问验证码后继续；关闭标签页后需重新验证。
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void handleUnlock();
            }}
          >
            <Input
              type="password"
              autoFocus
              autoComplete="off"
              placeholder="访问验证码"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value)}
              disabled={unlocking}
            />
            <DialogFooter>
              <Button type="submit" disabled={unlocking || !accessCode.trim()}>
                {unlocking ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                验证并进入
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {showGate ? (
        <div
          aria-hidden
          className="fixed inset-0 z-40 bg-[#F3F4F6]/90 backdrop-blur-[2px]"
        />
      ) : null}
    </div>
  );
}
