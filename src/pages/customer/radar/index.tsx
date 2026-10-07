"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Clock3,
  ExternalLink,
  FileText,
  Loader2,
  Pause,
  Play,
  Radar,
  RefreshCw,
  SearchCheck,
  Sparkles,
  Shield,
  Users,
  Zap,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  getRadarWorkspace,
  getRadarCandidate,
  runRadarDiscovery,
  type RadarDiscoveryRun,
  type RadarEnrichmentRun,
  type RadarWorkspaceRecentTask,
  updateRadarDiscoverySettings,
  type RadarWorkspacePayload,
} from "@/lib/radar/python-client";
import {
  fetchTargetRegionOptions,
  type TargetRegionOption,
} from "@/lib/knowledge/target-regions";
import { toast } from "sonner";

type RunDetailState =
  | { type: "discovery"; run: RadarDiscoveryRun }
  | { type: "enrichment"; run: RadarEnrichmentRun; candidateName?: string | null }
  | null;

function formatCandidateDisplayName(input: {
  companyName?: string | null;
  companyNameZh?: string | null;
  companyNameEn?: string | null;
}) {
  if (input.companyNameZh && input.companyNameEn) {
    return `${input.companyNameZh} (${input.companyNameEn})`;
  }
  return input.companyNameZh || input.companyNameEn || input.companyName || null;
}

function formatDateTime(value: string | null) {
  if (!value) return "暂无记录";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "暂无记录";
  return date.toLocaleString("zh-CN", { hour12: false });
}

function formatRunLabel(status: string) {
  switch (status) {
    case "queued":
      return "排队中";
    case "running":
      return "执行中";
    case "completed":
      return "已完成";
    case "failed":
      return "失败";
    default:
      return status;
  }
}

function formatRunTimeline(input: { createdAt: string | null; finishedAt?: string | null }) {
  const parts = [`创建 ${formatDateTime(input.createdAt)}`];
  if (input.finishedAt) {
    parts.push(`完成 ${formatDateTime(input.finishedAt)}`);
  }
  return parts.join(" · ");
}

function formatDiscoverySourceLabel(source: string) {
  switch (source) {
    case "exa":
      return "Exa 结果";
    case "tavily":
      return "Tavily 结果";
    default:
      return source
        .split("_")
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ");
  }
}

function getRecordValue(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "number" ? value : 0;
}

function getRecordStringArray(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

type DiscoveryRequestAudit = {
  index: number;
  keyword: string;
  country: string;
  query?: string;
  ok?: boolean;
  /** Online: qualified companies; local: raw search hits. */
  resultCount?: number;
  resultUnit?: "companies" | "hits";
  error?: string;
};

function readObjectArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => !!item && typeof item === "object" && !Array.isArray(item));
}

function sumSourceCounts(sources: unknown): number | undefined {
  if (!sources || typeof sources !== "object" || Array.isArray(sources)) return undefined;
  let total = 0;
  let hasAny = false;
  for (const value of Object.values(sources as Record<string, unknown>)) {
    if (value && typeof value === "object" && !Array.isArray(value) && typeof (value as { count?: unknown }).count === "number") {
      total += (value as { count: number }).count;
      hasAny = true;
      continue;
    }
    if (typeof value === "number") {
      total += value;
      hasAny = true;
    }
  }
  return hasAny ? total : undefined;
}

function extractDiscoveryRequestAudits(stats: Record<string, unknown>): DiscoveryRequestAudit[] {
  const onlineCalls = readObjectArray(stats.onlineCalls);
  if (onlineCalls.length) {
    return onlineCalls.map((item, index) => ({
      index: index + 1,
      keyword: typeof item.keyword === "string" ? item.keyword : "—",
      country: typeof item.country === "string" ? item.country : "—",
      ok: typeof item.ok === "boolean" ? item.ok : undefined,
      resultCount: typeof item.candidateCount === "number" ? item.candidateCount : undefined,
      resultUnit: "companies" as const,
      error: typeof item.error === "string" ? item.error : undefined,
    }));
  }

  // Prefer `queries` (local) over `selectedPairs` — pairs alone have no per-query hit counts.
  const queries = readObjectArray(stats.queries);
  const timingQueries = readObjectArray(
    stats.timings && typeof stats.timings === "object" && !Array.isArray(stats.timings)
      ? (stats.timings as Record<string, unknown>).queries
      : undefined,
  );
  if (queries.length) {
    return queries.map((item, index) => {
      const timing = timingQueries[index];
      const fromQuery =
        typeof item.resultCount === "number"
          ? item.resultCount
          : sumSourceCounts(item.sourceCounts);
      const fromTiming = timing
        ? typeof timing.resultCount === "number"
          ? timing.resultCount
          : sumSourceCounts(timing.sources)
        : undefined;
      const resultCount = fromQuery ?? fromTiming;
      const ok =
        typeof item.ok === "boolean"
          ? item.ok
          : timing && typeof timing.sources === "object" && timing.sources
            ? !Object.values(timing.sources as Record<string, unknown>).some(
                (source) =>
                  !!source &&
                  typeof source === "object" &&
                  !Array.isArray(source) &&
                  (source as { hasError?: unknown }).hasError === true,
              )
            : undefined;
      return {
        index: index + 1,
        keyword: typeof item.keyword === "string" ? item.keyword : "—",
        country:
          typeof item.region === "string"
            ? item.region
            : typeof item.country === "string"
              ? item.country
              : "—",
        query: typeof item.query === "string" ? item.query : undefined,
        ok,
        resultCount,
        resultUnit: "hits" as const,
      };
    });
  }

  const selectedPairs = readObjectArray(stats.selectedPairs);
  if (selectedPairs.length) {
    return selectedPairs.map((item, index) => ({
      index: index + 1,
      keyword: typeof item.keyword === "string" ? item.keyword : "—",
      country: typeof item.country === "string" ? item.country : "—",
      resultCount: typeof item.resultCount === "number" ? item.resultCount : undefined,
      resultUnit: "companies" as const,
    }));
  }

  const keywords = getRecordStringArray(stats, "selectedKeywords");
  const countries = getRecordStringArray(stats, "selectedCountries");
  const fallbackCountry =
    typeof stats.selectedCountry === "string" && stats.selectedCountry.trim()
      ? stats.selectedCountry.trim()
      : "—";
  if (keywords.length) {
    return keywords.map((keyword, index) => ({
      index: index + 1,
      keyword,
      country: countries[index] || fallbackCountry,
      resultUnit: "hits" as const,
    }));
  }

  return [];
}

type CountryLabelEntry = { zh?: string; en?: string };

function buildCountryLabelIndex(options: TargetRegionOption[]): Record<string, CountryLabelEntry> {
  const index: Record<string, CountryLabelEntry> = {};
  for (const option of options) {
    const entry: CountryLabelEntry = {
      zh: option.labelZh?.trim() || undefined,
      en: option.labelEn?.trim() || undefined,
    };
    index[option.key] = entry;
    index[option.key.toUpperCase()] = entry;
  }
  return index;
}

/** Prefer Chinese label from backend options, then English, else raw value. */
function formatDiscoveryCountryLabel(raw: string, labelIndex: Record<string, CountryLabelEntry>): string {
  const key = raw.trim();
  if (!key || key === "—") return key || "—";
  const entry = labelIndex[key] || labelIndex[key.toUpperCase()];
  if (entry?.zh) return entry.zh;
  if (entry?.en) return entry.en;
  return key;
}

function formatMonthlyLeadsRemaining(workspace: RadarWorkspacePayload | null) {
  if (!workspace) return "—";
  if (workspace.discovery.monthlyLeadsUnlimited) return "不限制";
  const remaining = workspace.discovery.monthlyLeadsRemaining;
  return typeof remaining === "number" ? String(remaining) : "—";
}

function getQuotaRemainingAfter(run: RadarDiscoveryRun): number | null {
  const value = run.stats?.quotaRemainingAfter;
  return typeof value === "number" ? value : null;
}

function formatDiscoveryRunSummary(run: RadarDiscoveryRun) {
  const inserted = getRecordValue(run.stats, "inserted");
  const duplicates = getRecordValue(run.stats, "duplicates");
  const extracted = getRecordValue(run.stats, "extractedCandidates");
  if (run.status === "queued") return "等待执行";
  if (run.status === "running") return "正在抓取搜索结果并提取候选公司";
  if (run.status === "failed") return run.errorMessage || "本次发现执行失败";
  return `提取 ${extracted} 个候选，新发现 ${inserted} 个，命中重复 ${duplicates} 个`;
}

function formatEnrichmentRunSummary(run: RadarEnrichmentRun) {
  const emailCount = getRecordValue(run.stats, "emailCount");
  const phoneCount = getRecordValue(run.stats, "phoneCount");
  const opportunityCount = getRecordValue(run.stats, "opportunityCount");
  const companyName = formatCandidateDisplayName({
    companyName: run.candidateName || (typeof run.stats.companyName === "string" ? run.stats.companyName : null),
    companyNameZh: run.candidateNameZh,
    companyNameEn: run.candidateNameEn,
  });
  const candidateDeleted = run.stats.candidateDeleted === true;
  if (candidateDeleted) return `${companyName || "该候选"} 已删除，保留本次获取情报日志`;
  if (run.status === "queued") return companyName ? `${companyName} 已进入获取情报队列` : "已进入获取情报队列，等待 worker 处理";
  if (run.status === "running") return companyName ? `正在获取 ${companyName} 的公司情报` : "正在获取公司情报";
  if (run.status === "failed") return run.errorMessage || "本次获取情报执行失败";
  return `${companyName || "该候选"} 已完成获取情报，补回 ${emailCount} 个邮箱、${phoneCount} 个电话，识别 ${opportunityCount} 条商业机会`;
}

function formatWorkspaceRecentTaskSummary(task: RadarWorkspaceRecentTask) {
  if (task.status === "queued") return `${task.companyName} 已进入${task.taskLabel}队列`;
  if (task.status === "running") return `正在为 ${task.companyName}${task.taskLabel}`;
  if (task.status === "failed") return task.errorMessage || `${task.taskLabel}失败`;
  return task.summary;
}

function renderKeyValueRows(rows: Array<{ label: string; value: string }>) {
  return rows.map((row) => (
    <div key={row.label} className="flex min-h-[52px] items-center justify-between gap-5 rounded-xl border border-[#EEE5D6] bg-[#FFFCF7] px-4 py-2 text-sm">
      <span className="text-slate-500">{row.label}</span>
      <span className="whitespace-nowrap text-right text-base font-semibold text-[#0B1B2B]">{row.value}</span>
    </div>
  ));
}

function renderCompanyNameList(names: string[], emptyHint: string) {
  if (!names.length) {
    return <p className="text-sm text-slate-500">{emptyHint}</p>;
  }
  return (
    <div className="max-h-[180px] overflow-y-auto">
      <div className="flex flex-wrap gap-1.5">
        {names.map((name) => (
          <span
            key={name}
            className="rounded-full border border-[#E8E0D0] px-2.5 py-0.5 text-xs text-slate-600"
          >
            {name}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function RadarPage() {
  const [workspace, setWorkspace] = useState<RadarWorkspacePayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isTogglingDiscovery, setIsTogglingDiscovery] = useState(false);
  const [isRunningDiscovery, setIsRunningDiscovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intervalInput, setIntervalInput] = useState("30");
  const [runDetail, setRunDetail] = useState<RunDetailState>(null);
  const [isDiscoveryErrorSheetOpen, setIsDiscoveryErrorSheetOpen] = useState(false);
  const [pendingIntervalMinutes, setPendingIntervalMinutes] = useState<number | null>(null);
  const [countryLabelIndex, setCountryLabelIndex] = useState<Record<string, CountryLabelEntry>>({});

  useEffect(() => {
    let cancelled = false;
    fetchTargetRegionOptions()
      .then((options) => {
        if (!cancelled) setCountryLabelIndex(buildCountryLabelIndex(options));
      })
      .catch(() => {
        if (!cancelled) setCountryLabelIndex({});
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const discoverySourceErrors = useMemo(() => {
    if (runDetail?.type !== "discovery") {
      return [] as Array<[string, string]>;
    }
    return Object.entries((runDetail.run.stats.sourceErrors as Record<string, string> | undefined) || {});
  }, [runDetail]);

  const discoverySourceCounts = useMemo(() => {
    if (runDetail?.type !== "discovery") {
      return [] as Array<{ key: string; label: string; value: number }>;
    }

    const rawCounts = (runDetail.run.stats.sourceCounts as Record<string, unknown> | undefined) || {};
    const defaultOrder = ["exa", "tavily"];
    const orderedKeys = [
      ...defaultOrder,
      ...Object.keys(rawCounts).filter((key) => !defaultOrder.includes(key)),
    ];

    return orderedKeys.map((key) => ({
      key,
      label: formatDiscoverySourceLabel(key),
      value: getRecordValue(rawCounts, key),
    }));
  }, [runDetail]);

  const discoveryRequestAudits = useMemo(() => {
    if (runDetail?.type !== "discovery") {
      return [] as DiscoveryRequestAudit[];
    }
    return extractDiscoveryRequestAudits(runDetail.run.stats || {});
  }, [runDetail]);

  useEffect(() => {
    if (runDetail?.type !== "discovery") {
      setIsDiscoveryErrorSheetOpen(false);
    }
  }, [runDetail]);

  const loadWorkspace = useCallback(async (options?: { showLoading?: boolean; showRefreshing?: boolean; syncIntervalInput?: boolean }) => {
    const { showLoading = false, showRefreshing = false, syncIntervalInput = true } = options ?? {};
    if (showRefreshing) setIsRefreshing(true);
    else if (showLoading) setIsLoading(true);
    setError(null);
    try {
      const data = await getRadarWorkspace();
      setWorkspace(data);
      if (syncIntervalInput) {
        setIntervalInput(String(data.discovery.intervalMinutes));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载 Radar Workspace 失败");
    } finally {
      if (showLoading) setIsLoading(false);
      if (showRefreshing) setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspace({ showLoading: true });
  }, [loadWorkspace]);

  const discoveryRuns = useMemo(() => workspace?.recentDiscoveryRuns.slice(0, 20) ?? [], [workspace?.recentDiscoveryRuns]);
  const enrichmentRuns = useMemo(() => workspace?.recentEnrichmentRuns.slice(0, 20) ?? [], [workspace?.recentEnrichmentRuns]);
  const recentTasks = useMemo(() => {
    const enrichmentItems = enrichmentRuns.map((run) => ({
      id: run.id,
      taskType: "enrichment" as const,
      sortAt: run.finishedAt || run.createdAt,
      run,
    }));
    const contactItems = (workspace?.recentContactSearchTasks ?? []).map((task) => ({
      id: task.id,
      taskType: "contact_search" as const,
      sortAt: task.finishedAt || task.createdAt || "",
      task,
    }));
    const dossierItems = (workspace?.recentDossierTasks ?? []).map((task) => ({
      id: task.id,
      taskType: "dossier" as const,
      sortAt: task.finishedAt || task.createdAt || "",
      task,
    }));

    return [...enrichmentItems, ...contactItems, ...dossierItems]
      .sort((left, right) => new Date(right.sortAt).getTime() - new Date(left.sortAt).getTime())
      .slice(0, 20);
  }, [enrichmentRuns, workspace?.recentContactSearchTasks, workspace?.recentDossierTasks]);

  const hasActiveRuns = useMemo(() => {
    if (!workspace) return false;
    const discoveryBusy = workspace.discovery.isRunning || workspace.recentDiscoveryRuns.some((run) => run.status === "queued" || run.status === "running");
    const taskBusy = recentTasks.some((item) => (item.taskType === "enrichment" ? item.run.status === "queued" || item.run.status === "running" : item.task.status === "queued" || item.task.status === "running"));
    return discoveryBusy || taskBusy || isRunningDiscovery;
  }, [workspace, isRunningDiscovery, recentTasks]);

  // 有任务在跑：约 5 秒刷新；空闲：30 秒轮询，保证余量/开关等状态也会更新
  useEffect(() => {
    const pollMs = hasActiveRuns ? 5000 : 30000;
    const timer = window.setInterval(() => {
      void loadWorkspace({ syncIntervalInput: false });
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [hasActiveRuns, loadWorkspace]);

  const counts = workspace?.counts;

  const metricCards = useMemo(
    () => [
      { label: "新发现", value: counts?.pending_enrichment ?? 0, tone: "from-[#FFF5D6] to-[#FFFDF3]" },
      { label: "待审查", value: counts?.pending_review ?? 0, tone: "from-[#F1F7FF] to-[#FCFEFF]" },
      { label: "已跟进", value: counts?.candidate ?? 0, tone: "from-[#EAF8F0] to-[#F7FFFA]" },
      { label: "已排除", value: counts?.excluded ?? 0, tone: "from-[#FFF0EF] to-[#FFFBFB]" },
    ],
    [counts]
  );

  async function openEnrichmentRunDetail(run: RadarEnrichmentRun) {
    const snapshotName = formatCandidateDisplayName({
      companyName: run.candidateName || (typeof run.stats.companyName === "string" ? run.stats.companyName : null),
      companyNameZh: run.candidateNameZh,
      companyNameEn: run.candidateNameEn,
    });
    if (snapshotName || run.stats.candidateDeleted === true) {
      setRunDetail({ type: "enrichment", run, candidateName: snapshotName });
      return;
    }

    try {
      const candidate = await getRadarCandidate(run.candidateId);
      setRunDetail({ type: "enrichment", run, candidateName: candidate.companyName });
    } catch {
      setRunDetail({ type: "enrichment", run, candidateName: null });
    }
  }

  async function confirmSaveInterval() {
    if (pendingIntervalMinutes === null) return;
    try {
      setIsSavingSettings(true);
      const data = await updateRadarDiscoverySettings({ intervalMinutes: pendingIntervalMinutes });
      setWorkspace(data);
      setIntervalInput(String(data.discovery.intervalMinutes));
      toast.success("发现间隔已更新");
      setPendingIntervalMinutes(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "更新发现间隔失败";
      setError(message);
      toast.error("更新发现间隔失败", { description: message });
    } finally {
      setIsSavingSettings(false);
    }
  }

  async function handleToggleDiscovery() {
    const nextEnabled = !workspace?.discovery.enabled;
    try {
      setIsTogglingDiscovery(true);
      const data = await updateRadarDiscoverySettings({ enabled: nextEnabled });
      setWorkspace(data);
      toast.success(nextEnabled ? "自动发现已继续" : "自动发现已暂停");
    } catch (err) {
      const message = err instanceof Error ? err.message : nextEnabled ? "继续自动发现失败" : "暂停自动发现失败";
      setError(message);
      toast.error(nextEnabled ? "继续自动发现失败" : "暂停自动发现失败", { description: message });
    } finally {
      setIsTogglingDiscovery(false);
    }
  }

  async function handleRunDiscovery() {
    try {
      setIsRunningDiscovery(true);
      const result = await runRadarDiscovery();
      toast.success(result.queued ? "已提交候选发现任务" : "发现任务已在运行");
      await loadWorkspace({ showRefreshing: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "手动执行发现失败";
      setError(message);
      toast.error("手动执行发现失败", { description: message });
    } finally {
      setIsRunningDiscovery(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex min-h-[360px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#D4AF37]" />
      </div>
    );
  }

  return (
    <div className="space-y-6 [&_[data-slot=switch]:not([disabled])]:cursor-pointer [&_button:not(:disabled)]:cursor-pointer">
      <div className="rounded-[30px] border border-[#E8E0D0] bg-white/90 p-5 shadow-[0_20px_40px_-28px_rgba(11,27,43,0.45)] backdrop-blur-md sm:p-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F0EBD8] text-[#D4AF37] ring-1 ring-[#D4AF37]/15">
                <Radar size={18} />
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9A7A1C]">Radar Workspace</div>
                <h1 className="text-[22px] font-bold tracking-tight text-[#0B1B2B]">获客雷达工作台</h1>
              </div>
            </div>

            <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-500">
              这里集中管理获客雷达的发现与获取情报节奏，方便你查看候选沉淀情况、安排自动扫描频率，并在需要时手动推进新一轮公司发现和公司情报获取。
            </p>

            <div className="mt-4 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1.5 text-xs text-slate-600">
                <Zap size={12} className="text-[#D4AF37]" />
                本月获客余量: {formatMonthlyLeadsRemaining(workspace)}
              </span>
              {workspace?.discovery.enabled ? (
                workspace.discovery.isRunning ? (
                  <span className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-700">
                    <Loader2 size={12} className="animate-spin" /> 发现任务运行中
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1.5 text-xs text-slate-600">
                    <Clock3 size={12} /> 下次自动发现: {formatDateTime(workspace.discovery.nextRunAt ?? null)}
                  </span>
                )
              ) : (
                <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-500">
                  自动发现已暂停
                </span>
              )}
              <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1.5 text-xs text-slate-600">
                <Clock3 size={12} /> 最近发现: {formatDateTime(workspace?.discovery.lastFinishedAt ?? null)}
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1.5 text-xs text-slate-600">
                <Sparkles size={12} /> 情报扫描: 每 {workspace?.enrichment.intervalMinutes ?? 1} 分钟
                {workspace?.enrichment.nextScanAt
                  ? ` · 下次 ${formatDateTime(workspace.enrichment.nextScanAt)}`
                  : ""}
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1.5 text-xs text-slate-600">
                <Users size={12} /> 联系人扫描: 每 {workspace?.jobs?.contactSearchIntervalMinutes ?? 1} 分钟
                {workspace?.jobs?.contactSearchNextScanAt
                  ? ` · 下次 ${formatDateTime(workspace.jobs.contactSearchNextScanAt)}`
                  : ""}
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1.5 text-xs text-slate-600">
                <Shield size={12} /> 背调扫描: 每 {workspace?.jobs?.dossierIntervalMinutes ?? 1} 分钟
                {workspace?.jobs?.dossierNextScanAt
                  ? ` · 下次 ${formatDateTime(workspace.jobs.dossierNextScanAt)}`
                  : ""}
              </span>
            </div>
          </div>

          <div className="grid gap-3 rounded-[26px] border border-[#EEE5D6] bg-[#FCFAF7] p-4 xl:w-[460px]">
            <div className="rounded-2xl border border-[#E8E0D0] bg-white px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0B1B2B]">自动发现任务</div>
                  <div className="mt-1 text-xs text-slate-500">
                    授权有效时可在此暂停或继续；手动发现不受暂停影响
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                      workspace?.discovery.enabled
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 bg-slate-50 text-slate-500"
                    }`}
                  >
                    {workspace?.discovery.enabled ? "开启中" : "已暂停"}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 px-2.5"
                    disabled={isTogglingDiscovery || isSavingSettings}
                    onClick={() => void handleToggleDiscovery()}
                  >
                    {isTogglingDiscovery ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : workspace?.discovery.enabled ? (
                      <Pause size={14} />
                    ) : (
                      <Play size={14} />
                    )}
                    {workspace?.discovery.enabled ? "暂停" : "继续"}
                  </Button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#F0E8D8] pt-3 text-xs text-slate-600">
                <span className="font-medium text-[#0B1B2B]">本月获客余量</span>
                <span
                  className={`rounded-md border px-2 py-0.5 font-semibold ${
                    workspace?.discovery.monthlyLeadsUnlimited
                      ? "border-[#E8E0D0] bg-[#FCFAF7] text-slate-600"
                      : "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]"
                  }`}
                >
                  {formatMonthlyLeadsRemaining(workspace)}
                </span>
                {!workspace?.discovery.monthlyLeadsUnlimited &&
                typeof workspace?.discovery.monthlyLeadsLimit === "number" &&
                workspace.discovery.monthlyLeadsLimit > 0 ? (
                  <span className="text-slate-400">上限 {workspace.discovery.monthlyLeadsLimit}</span>
                ) : null}
              </div>
            </div>

            <div className="rounded-2xl border border-[#E8E0D0] bg-white p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <label className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                      发现间隔（分钟）
                    </label>
                    <span className="text-[11px] text-slate-400">最少 30 分钟</span>
                  </div>
                  <Input
                    value={intervalInput}
                    onChange={(event) => setIntervalInput(event.target.value)}
                    inputMode="numeric"
                    className="h-10"
                  />
                </div>
                <div className="flex shrink-0 flex-wrap gap-2 sm:pb-0">
                  <Button
                    className="h-10"
                    variant="outline"
                    onClick={() => {
                      const parsed = Number(intervalInput);
                      if (!Number.isFinite(parsed) || parsed < 30) {
                        toast.error("发现间隔不能少于 30 分钟");
                        return;
                      }
                      setPendingIntervalMinutes(parsed);
                    }}
                    disabled={isSavingSettings}
                  >
                    {isSavingSettings ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clock3 className="h-4 w-4" />}
                    保存间隔
                  </Button>
                  <Button
                    className="h-10"
                    variant="default"
                    onClick={handleRunDiscovery}
                    disabled={isRunningDiscovery || workspace?.discovery.isRunning}
                  >
                    {isRunningDiscovery ? <Loader2 className="h-4 w-4 animate-spin" /> : <SearchCheck className="h-4 w-4" />}
                    手动发现
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <Button variant="ghost" onClick={() => loadWorkspace({ showRefreshing: true })} disabled={isRefreshing}>
                {isRefreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                刷新状态
              </Button>
            </div>
          </div>
        </div>
      </div>

      {error ? (
        <div className="flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertTriangle size={16} className="shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {metricCards.map((item) => (
          <div key={item.label} className={`rounded-[26px] border border-[#E8E0D0] bg-gradient-to-br ${item.tone} p-5 shadow-[0_14px_28px_-22px_rgba(11,27,43,0.28)]`}>
            <div className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{item.label}</div>
            <div className="mt-3 text-3xl font-bold tracking-tight text-[#0B1B2B]">{item.value}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <div className="rounded-[30px] border border-[#E8E0D0] bg-white/90 p-5 shadow-[0_20px_40px_-28px_rgba(11,27,43,0.38)]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Zap size={16} className="text-[#D4AF37]" />
              <h2 className="text-base font-semibold text-[#0B1B2B]">最近发现</h2>
            </div>
            <div className="text-xs text-slate-400">最近 20 条</div>
          </div>
          <div className="mt-4 max-h-[560px] space-y-3 overflow-y-auto pr-1">
            {discoveryRuns.length ? (
              discoveryRuns.map((run) => (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => setRunDetail({ type: "discovery", run })}
                  className="block w-full rounded-2xl border border-[#E8E0D0] bg-[#FCFAF7] p-4 text-left transition-colors hover:border-[#D4AF37]/35 hover:bg-[#FFF9ED]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#0B1B2B]">{formatRunLabel(run.status)}</div>
                    </div>
                    <div className="text-right text-xs text-slate-400">
                      <div>创建 {formatDateTime(run.createdAt)}</div>
                      {run.finishedAt ? <div className="mt-1">完成 {formatDateTime(run.finishedAt)}</div> : null}
                    </div>
                  </div>
                  <div className="mt-3 text-sm leading-6 text-slate-600">{formatDiscoveryRunSummary(run)}</div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="inline-flex items-center rounded-full border border-[#E8E0D0] bg-white px-2.5 py-1">新发现 {getRecordValue(run.stats, "inserted")}</span>
                    <span className="inline-flex items-center rounded-full border border-[#E8E0D0] bg-white px-2.5 py-1">重复 {getRecordValue(run.stats, "duplicates")}</span>
                    <span className="inline-flex items-center rounded-full border border-[#E8E0D0] bg-white px-2.5 py-1">提取 {getRecordValue(run.stats, "extractedCandidates")}</span>
                    {getQuotaRemainingAfter(run) !== null ? (
                      <span className="inline-flex items-center rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1 font-medium text-[#1D4ED8]">
                        余量 {getQuotaRemainingAfter(run)}
                      </span>
                    ) : null}
                    <span className="inline-flex items-center gap-1 text-[#9A7A1C]">
                      <FileText className="h-3.5 w-3.5" /> 查看日志
                    </span>
                  </div>
                </button>
              ))
            ) : (
              <div className="rounded-2xl border border-dashed border-[#E8E0D0] bg-[#FCFAF7] px-4 py-10 text-center text-sm text-slate-500">
                还没有发现任务记录。可以先手动执行一次候选发现。
              </div>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-[30px] border border-[#E8E0D0] bg-white/90 p-5 shadow-[0_20px_40px_-28px_rgba(11,27,43,0.38)]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles size={16} className="text-[#D4AF37]" />
                <h2 className="text-base font-semibold text-[#0B1B2B]">最近任务</h2>
              </div>
              <div className="text-xs text-slate-400">最近 20 条</div>
            </div>
            <div className="mt-4 max-h-[560px] space-y-3 overflow-y-auto pr-1">
              {recentTasks.length ? (
                recentTasks.map((item) =>
                  item.taskType === "enrichment" ? (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void openEnrichmentRunDetail(item.run)}
                      className="block w-full rounded-2xl border border-[#E8E0D0] bg-[#FCFAF7] p-4 text-left transition-colors hover:border-[#D4AF37]/35 hover:bg-[#FFF9ED]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-[#0B1B2B]">{formatRunLabel(item.run.status)}</div>
                          <div className="mt-1 text-xs text-slate-400">获取情报</div>
                        </div>
                        <div className="text-right text-xs text-slate-400">
                          <div>创建 {formatDateTime(item.run.createdAt)}</div>
                          {item.run.finishedAt ? <div className="mt-1">完成 {formatDateTime(item.run.finishedAt)}</div> : null}
                        </div>
                      </div>
                      <div className="mt-3 text-sm leading-6 text-slate-600">{formatEnrichmentRunSummary(item.run)}</div>
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="inline-flex items-center rounded-full border border-[#E8E0D0] bg-white px-2.5 py-1">邮箱 {getRecordValue(item.run.stats, "emailCount")}</span>
                        <span className="inline-flex items-center rounded-full border border-[#E8E0D0] bg-white px-2.5 py-1">电话 {getRecordValue(item.run.stats, "phoneCount")}</span>
                        <span className="inline-flex items-center gap-1 text-[#9A7A1C]">
                          <FileText className="h-3.5 w-3.5" /> 查看日志
                        </span>
                      </div>
                    </button>
                  ) : (
                    <div key={item.id} className="rounded-2xl border border-[#E8E0D0] bg-[#FCFAF7] p-4 text-left">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-[#0B1B2B]">{formatRunLabel(item.task.status)}</div>
                          <div className="mt-1 text-xs text-slate-400">{item.task.taskLabel}</div>
                        </div>
                        <div className="text-right text-xs text-slate-400">
                          <div>创建 {formatDateTime(item.task.createdAt)}</div>
                          {item.task.finishedAt ? <div className="mt-1">完成 {formatDateTime(item.task.finishedAt)}</div> : null}
                        </div>
                      </div>
                      <div className="mt-3 text-sm leading-6 text-slate-600">{formatWorkspaceRecentTaskSummary(item.task)}</div>
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        {item.task.taskLabel === "寻找联系人" ? (
                          <>
                            <span className="inline-flex items-center rounded-full border border-[#E8E0D0] bg-white px-2.5 py-1">识别 {getRecordValue(item.task.stats, "personCount")}</span>
                            <span className="inline-flex items-center rounded-full border border-[#E8E0D0] bg-white px-2.5 py-1">新增 {getRecordValue(item.task.stats, "createdCount")}</span>
                            <span className="inline-flex items-center rounded-full border border-[#E8E0D0] bg-white px-2.5 py-1">更新 {getRecordValue(item.task.stats, "updatedCount")}</span>
                          </>
                        ) : null}
                      </div>
                    </div>
                  )
                )
              ) : (
                <div className="rounded-2xl border border-dashed border-[#E8E0D0] bg-[#FCFAF7] px-4 py-10 text-center text-sm text-slate-500">
                  还没有任务记录。
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <Dialog
        open={runDetail !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRunDetail(null);
            setIsDiscoveryErrorSheetOpen(false);
          }
        }}
      >
        <DialogContent className="flex max-h-[calc(100vh-1rem)] flex-col gap-0 overflow-hidden sm:!max-w-[780px] rounded-[28px] border border-[#E7E0D3] bg-[#FFFDF8] p-0 shadow-2xl">
            {runDetail?.type === "discovery" ? (
              <>
                <div className="shrink-0 space-y-4 border-b border-[#EFE7D9] px-6 pb-4 pt-5">
                  <DialogHeader className="gap-2 text-left">
                    <DialogTitle className="text-base text-[#0B1B2B]">发现任务详情</DialogTitle>
                    <DialogDescription className="text-sm leading-6 text-slate-500">
                      {formatRunLabel(runDetail.run.status)} · {formatRunTimeline(runDetail.run)}
                    </DialogDescription>
                  </DialogHeader>
                  {runDetail.run.status !== "running" && runDetail.run.status !== "queued" ? (
                    <div className="grid grid-cols-3 gap-3">
                      {renderKeyValueRows([
                        { label: "新发现公司", value: String(getRecordValue(runDetail.run.stats, "inserted")) },
                        { label: "重复公司", value: String(getRecordValue(runDetail.run.stats, "duplicates")) },
                        { label: "提取候选", value: String(getRecordValue(runDetail.run.stats, "extractedCandidates")) },
                      ])}
                    </div>
                  ) : null}
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-7 pt-4">
                  {runDetail.run.status === "running" || runDetail.run.status === "queued" ? (
                    <div className="flex items-start gap-3 text-[#9A7A1C]">
                      <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin" />
                      <div>
                        <div className="text-sm font-semibold text-[#0B1B2B]">
                          {runDetail.run.status === "queued" ? "等待执行发现任务" : "正在执行发现任务"}
                        </div>
                        <div className="mt-1 text-sm text-slate-500">
                          {runDetail.run.status === "queued"
                            ? "任务已进入队列，等待 worker 开始抓取搜索结果并提取候选公司。"
                            : "正在抓取搜索结果并提取候选公司，结果完成后会自动写入统计。"}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-5">
                      <section>
                        <div className="mb-2 flex items-baseline gap-2">
                          <h3 className="text-sm font-semibold text-[#0B1B2B]">本次请求</h3>
                          <span className="text-xs text-slate-400">{discoveryRequestAudits.length || "—"}</span>
                        </div>
                        {discoveryRequestAudits.length ? (
                          <div className="overflow-hidden rounded-xl border border-[#E8E0D0]">
                            <table className="w-full text-left text-sm">
                              <thead className="bg-[#FCFAF7] text-xs text-slate-500">
                                <tr>
                                  <th className="w-10 px-3 py-2 font-medium">#</th>
                                  <th className="px-3 py-2 font-medium">关键词</th>
                                  <th className="whitespace-nowrap px-3 py-2 font-medium">国家</th>
                                  <th className="w-24 whitespace-nowrap px-3 py-2 font-medium">结果</th>
                                </tr>
                              </thead>
                              <tbody>
                                {discoveryRequestAudits.map((item) => (
                                  <tr key={`${item.index}-${item.keyword}-${item.country}`} className="border-t border-[#EFE7D9]">
                                    <td className="px-3 py-2.5 tabular-nums text-slate-400">{item.index}</td>
                                    <td className="px-3 py-2.5 text-[#0B1B2B]">
                                      <div className="font-medium leading-5">{item.keyword}</div>
                                      {item.query ? (
                                        <div className="mt-0.5 text-xs leading-4 text-slate-400">{item.query}</div>
                                      ) : null}
                                      {item.error ? (
                                        <div className="mt-0.5 text-xs leading-4 text-rose-600">{item.error}</div>
                                      ) : null}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-[#0B1B2B]">
                                      {formatDiscoveryCountryLabel(item.country, countryLabelIndex)}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-500">
                                      {typeof item.resultCount === "number"
                                        ? `${item.resultCount} ${item.resultUnit === "companies" ? "家" : "条"}`
                                        : item.ok === false
                                          ? "失败"
                                          : "—"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <p className="text-sm text-slate-500">
                            这条历史任务写入时还没有记录关键词/国家明细。后续新任务会展示每次请求。
                          </p>
                        )}
                      </section>
                      <section>
                        <div className="mb-2 flex items-baseline gap-2">
                          <h3 className="text-sm font-semibold text-[#0B1B2B]">本次新发现公司</h3>
                          <span className="text-xs text-slate-400">{getRecordValue(runDetail.run.stats, "inserted")}</span>
                        </div>
                        {renderCompanyNameList(
                          getRecordStringArray(runDetail.run.stats, "insertedCompanies"),
                          getRecordValue(runDetail.run.stats, "inserted") > 0
                            ? "这条历史任务创建时还没有记录新增公司明细。后续新任务会展示具体公司名单。"
                            : "本次没有新增公司。",
                        )}
                      </section>
                      <section>
                        <div className="mb-2 flex items-baseline gap-2">
                          <h3 className="text-sm font-semibold text-[#0B1B2B]">命中重复公司</h3>
                          <span className="text-xs text-slate-400">{getRecordValue(runDetail.run.stats, "duplicates")}</span>
                        </div>
                        {renderCompanyNameList(
                          getRecordStringArray(runDetail.run.stats, "duplicateCompanies"),
                          getRecordValue(runDetail.run.stats, "duplicates") > 0
                            ? "这条历史任务创建时还没有记录重复公司明细。后续新任务会展示具体重复名单。"
                            : "本次没有命中重复公司。",
                        )}
                      </section>
                      <div className="grid grid-cols-1 gap-5 border-t border-[#EFE7D9] pt-4 sm:grid-cols-2">
                        <section>
                          <h3 className="mb-2 text-sm font-semibold text-[#0B1B2B]">来源统计</h3>
                          {discoverySourceCounts.length ? (
                            <ul className="space-y-1.5">
                              {discoverySourceCounts.map((row) => (
                                <li key={row.key} className="flex items-baseline justify-between gap-3 text-sm">
                                  <span className="truncate text-slate-500">{row.label}</span>
                                  <span className="shrink-0 font-semibold tabular-nums text-[#0B1B2B]">{row.value}</span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-sm text-slate-500">暂无来源统计。</p>
                          )}
                        </section>
                        <section>
                          <h3 className="mb-2 text-sm font-semibold text-[#0B1B2B]">异常日志</h3>
                          <p className="text-sm text-slate-500">
                            {discoverySourceErrors.length
                              ? `本次记录了 ${discoverySourceErrors.length} 条来源异常。`
                              : "本次没有异常日志。"}
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            className="mt-3 h-9 rounded-xl border-[#D8C8A8] bg-transparent text-sm font-medium text-[#9A7A1C] hover:bg-[#FFF6E4] disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
                            onClick={() => setIsDiscoveryErrorSheetOpen(true)}
                            disabled={!discoverySourceErrors.length}
                          >
                            <FileText className="mr-2 h-4 w-4" />
                            查看异常日志
                          </Button>
                        </section>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : runDetail?.type === "enrichment" ? (
              <>
                <div className="shrink-0 border-b border-[#EFE7D9] px-6 pb-4 pt-5">
                  <DialogHeader className="gap-2 text-left">
                    <DialogTitle className="text-base text-[#0B1B2B]">获取情报任务详情</DialogTitle>
                    <DialogDescription className="text-sm leading-6 text-slate-500">
                      {(runDetail.candidateName || "候选线索") + " · " + formatRunLabel(runDetail.run.status) + " · " + formatRunTimeline(runDetail.run)}
                    </DialogDescription>
                  </DialogHeader>
                  <div className="mt-4 grid grid-cols-3 gap-3">
                    {renderKeyValueRows([
                      { label: "邮箱", value: String(getRecordValue(runDetail.run.stats, "emailCount")) },
                      { label: "电话", value: String(getRecordValue(runDetail.run.stats, "phoneCount")) },
                      { label: "商业机会", value: String(getRecordValue(runDetail.run.stats, "opportunityCount")) },
                    ])}
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-7 pt-4">
                  <div className="grid grid-cols-2 items-start gap-4">
                    <section>
                      <div className="text-sm font-semibold text-[#0B1B2B]">获取结果</div>
                      <div className="mt-2.5 rounded-2xl border border-[#E8E0D0] bg-white p-3.5">
                        {runDetail.run.stats.candidateDeleted === true ? (
                          <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                            关联候选已删除，当前保留的是本次获取情报日志快照。
                          </div>
                        ) : null}
                        <div className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">邮箱</div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {getRecordStringArray(runDetail.run.stats, "emails").length ? getRecordStringArray(runDetail.run.stats, "emails").map((item) => (
                            <span key={item} className="rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1 text-xs text-slate-600">{item}</span>
                          )) : <span className="text-sm text-slate-500">本次没有补回邮箱。</span>}
                        </div>
                        <div className="mt-4 text-xs font-medium uppercase tracking-[0.14em] text-slate-400">电话</div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {getRecordStringArray(runDetail.run.stats, "phones").length ? getRecordStringArray(runDetail.run.stats, "phones").map((item) => (
                            <span key={item} className="rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1 text-xs text-slate-600">{item}</span>
                          )) : <span className="text-sm text-slate-500">本次没有补回电话。</span>}
                        </div>
                      </div>
                    </section>
                    <section>
                      <div className="text-sm font-semibold text-[#0B1B2B]">抓取日志</div>
                      <div className="mt-2.5 rounded-2xl border border-[#E8E0D0] bg-white p-3.5">
                        <div className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">已抓取页面</div>
                        <div className="mt-2 max-h-[220px] overflow-x-hidden overflow-y-auto pr-1 text-xs leading-5 text-slate-600">
                          {getRecordStringArray(runDetail.run.stats, "urlsFetched").length ? getRecordStringArray(runDetail.run.stats, "urlsFetched").map((url) => (
                            <div key={url} className="flex items-start gap-2 rounded-xl border border-[#EEE5D6] bg-[#FFFCF7] px-3 py-2">
                              <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9A7A1C]" />
                              <span className="break-all">{url}</span>
                            </div>
                          )) : <div className="text-sm text-slate-500">本次没有抓到有效页面。</div>}
                        </div>
                        {runDetail.run.errorMessage ? (
                          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">{runDetail.run.errorMessage}</div>
                        ) : null}
                      </div>
                    </section>
                  </div>
                </div>
              </>
            ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={pendingIntervalMinutes !== null} onOpenChange={(open) => !open && setPendingIntervalMinutes(null)}>
        <DialogContent className="sm:!max-w-[440px] rounded-[28px] border border-[#E7E0D3] bg-[#FFFDF8] p-0 shadow-2xl">
          <div className="px-6 pb-6 pt-5">
            <DialogHeader className="gap-2 text-left">
              <DialogTitle className="text-base text-[#0B1B2B]">确认保存发现间隔</DialogTitle>
              <DialogDescription className="text-sm leading-6 text-slate-500">
                保存后，系统会按新的自动发现频率执行后续调度任务。
              </DialogDescription>
            </DialogHeader>
            <div className="mt-5 rounded-2xl border border-[#E8E0D0] bg-white px-4 py-3 text-sm leading-6 text-slate-600">
              新的发现间隔为 {pendingIntervalMinutes ?? Number(intervalInput)} 分钟。确认后将用于后续自动发现调度。
            </div>
            <div className="mt-5 flex justify-end gap-3">
              <Button variant="outline" onClick={() => setPendingIntervalMinutes(null)} disabled={isSavingSettings}>
                取消
              </Button>
              <Button variant="default" onClick={confirmSaveInterval} disabled={isSavingSettings}>
                {isSavingSettings ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                确认保存
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Sheet open={isDiscoveryErrorSheetOpen} onOpenChange={setIsDiscoveryErrorSheetOpen}>
        <SheetContent side="right" className="w-full border-l border-[#E7E0D3] bg-[#FFFDF8] p-0 sm:max-w-[620px]">
          <SheetHeader className="border-b border-[#EFE7D9] px-6 py-5 text-left">
            <SheetTitle className="text-base text-[#0B1B2B]">异常日志</SheetTitle>
            <SheetDescription className="text-sm leading-6 text-slate-500">
              {runDetail?.type === "discovery"
                ? `${formatRunLabel(runDetail.run.status)} · ${formatRunTimeline(runDetail.run)}`
                : "查看本次发现任务的来源异常详情"}
            </SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 pb-6 pt-5">
            {discoverySourceErrors.length ? (
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
                {discoverySourceErrors.map(([key, value]) => (
                  <div key={key} className="rounded-2xl border border-[#E8E0D0] bg-white p-4 shadow-sm">
                    <div className="break-words text-sm font-semibold leading-6 text-[#0B1B2B]">{key}</div>
                    <div className="mt-2 break-all text-sm leading-6 text-slate-500">{value}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-[#E8E0D0] bg-white/70 px-6 text-sm text-slate-500">
                本次没有异常日志。
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}