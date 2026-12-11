"use client";
import { Link } from "react-router-dom";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Sparkles,
  Trash2,
  Wrench,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { ContentSearchBar } from "@/components/knowledge/content-search-bar";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  deleteRadarCandidates,
  enrichRadarCandidate,
  getRadarCandidate,
  getRadarCandidateIntelligenceStatus,
  getRadarWorkspace,
  listRadarCandidates,
  RadarApiError,
  reviewRadarCandidate,
  type RadarCandidate,
  type RadarCandidateIntelligenceStatus,
  type RadarWorkspacePayload,
  type RadarWorkspaceCounts,
  updateRadarCandidate,
} from "@/lib/radar/python-client";
import { isDesktopShell } from "@/lib/runtime-mode";
import { toast } from "sonner";

const PAGE_SIZE = 20;

const STATUS_OPTIONS: Array<{ value: "all" | RadarCandidate["status"]; label: string }> = [
  { value: "all", label: "全部候选" },
  { value: "pending_enrichment", label: "新发现" },
  { value: "pending_review", label: "待审查" },
  { value: "candidate", label: "已跟进" },
  { value: "excluded", label: "已排除" },
];

const TIER_FILTER_OPTIONS = [
  { value: "all", label: "全部Tier" },
  { value: "A", label: "Tier A" },
  { value: "B", label: "Tier B" },
  { value: "C", label: "Tier C" },
] as const;

const TIER_FILTER_STYLES = {
  all: { dotClassName: "bg-[#D4AF37]", countClassName: "text-[#9A7A1C]" },
  A: { dotClassName: "bg-emerald-400", countClassName: "text-emerald-700" },
  B: { dotClassName: "bg-amber-400", countClassName: "text-amber-700" },
  C: { dotClassName: "bg-slate-400", countClassName: "text-slate-600" },
} as const;

const TIER_OPTIONS = ["A", "B", "C"] as const;

const TIER_MEANINGS: Record<(typeof TIER_OPTIONS)[number], string> = {
  A: "优先推进",
  B: "继续验证",
  C: "保留观察",
};

function buildPageItems(currentPage: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const items: Array<number | "ellipsis"> = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (windowStart > 2) {
    items.push("ellipsis");
  }

  for (let pageNumber = windowStart; pageNumber <= windowEnd; pageNumber += 1) {
    items.push(pageNumber);
  }

  if (windowEnd < totalPages - 1) {
    items.push("ellipsis");
  }

  items.push(totalPages);
  return items;
}

function createEmptyCounts(): RadarWorkspaceCounts {
  return {
    pending_enrichment: 0,
    pending_review: 0,
    candidate: 0,
    excluded: 0,
    total: 0,
  };
}

function formatDateTime(value: string | null) {
  if (!value) return "暂无";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "暂无";
  return date.toLocaleString("zh-CN", { hour12: false });
}

function formatStatus(status: RadarCandidate["status"]) {
  switch (status) {
    case "pending_enrichment":
      return "新发现";
    case "pending_review":
      return "待审查";
    case "candidate":
      return "已跟进";
    case "excluded":
      return "已排除";
    default:
      return status;
  }
}

function getStatusCount(counts: RadarWorkspaceCounts, value: "all" | RadarCandidate["status"]) {
  if (value === "all") return counts.total;
  return counts[value] ?? 0;
}

function getStatusBadgeClasses(status: RadarCandidate["status"], emphasis: "default" | "strong" = "default") {
  switch (status) {
    case "candidate":
      return emphasis === "strong"
        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
        : "border-emerald-100 bg-emerald-50/80 text-emerald-700";
    case "excluded":
      return emphasis === "strong"
        ? "border-rose-200 bg-rose-50 text-rose-700"
        : "border-rose-100 bg-rose-50/80 text-rose-700";
    case "pending_review":
      return emphasis === "strong"
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : "border-amber-100 bg-amber-50/80 text-amber-700";
    case "pending_enrichment":
    default:
      return emphasis === "strong"
        ? "border-sky-200 bg-sky-50 text-sky-700"
        : "border-sky-100 bg-sky-50/80 text-sky-700";
  }
}

function getTierBadgeClasses(tier: string | null) {
  switch (tier) {
    case "A":
      return "border-emerald-200 bg-emerald-50 text-emerald-700 shadow-none hover:border-emerald-300 hover:bg-emerald-100 hover:text-emerald-800";
    case "B":
      return "border-orange-200 bg-orange-50 text-orange-700 shadow-none hover:border-orange-300 hover:bg-orange-100 hover:text-orange-800";
    case "C":
    default:
      return "border-slate-200 bg-slate-100 text-slate-700 shadow-none hover:border-slate-300 hover:bg-slate-200 hover:text-slate-800";
  }
}

function getTierActionButtonClasses(tier: string | null) {
  switch (tier) {
    case "A":
      return "border-emerald-200 bg-emerald-50/65 text-emerald-700 hover:border-emerald-300 hover:bg-emerald-100 hover:text-emerald-800";
    case "B":
      return "border-orange-200 bg-orange-50/65 text-orange-700 hover:border-orange-300 hover:bg-orange-100 hover:text-orange-800";
    case "C":
    default:
      return "border-slate-200 bg-slate-100/80 text-slate-700 hover:border-slate-300 hover:bg-slate-200 hover:text-slate-800";
  }
}

function getTierPanelClasses(tier: string | null) {
  switch (tier) {
    case "A":
      return "border-emerald-200 bg-gradient-to-br from-emerald-50 to-white text-emerald-900";
    case "B":
      return "border-orange-200 bg-gradient-to-br from-orange-50 to-white text-orange-900";
    case "C":
    default:
      return "border-slate-200 bg-gradient-to-br from-slate-100 to-white text-slate-800";
  }
}

function formatConfidence(confidence: number | null) {
  if (typeof confidence !== "number" || Number.isNaN(confidence)) return "待获取";
  return `${Math.round(confidence * 100)}%`;
}

function getEffectiveTier(tier: string | null) {
  if (tier === "A" || tier === "B" || tier === "C") return tier;
  return "C";
}

function formatTier(tier: string | null, _confidence: number | null) {
  return `Tier ${getEffectiveTier(tier)}`;
}

function getConfidenceHint(confidence: number | null) {
  if (typeof confidence !== "number" || Number.isNaN(confidence)) return "待获取情报后判断当前活跃度";
  const percent = Math.round(confidence * 100);
  if (percent >= 85) return "近期公开信号较强，公司活跃度高";
  if (percent >= 70) return "公开信号稳定，公司处于较活跃状态";
  if (percent >= 50) return "已有部分活跃信号，建议继续补充情报";
  return "活跃信号偏少，建议继续观察";
}

function getPriorityCopy(candidate: RadarCandidate) {
  const tier = getEffectiveTier(candidate.tier);
  if (tier === "A") return "优先推进";
  if (tier === "B") return "继续验证";
  if (tier === "C") return "保留观察";
  return "待进一步判断";
}

function getTierCurrentSummary(candidate: RadarCandidate) {
  const tier = getEffectiveTier(candidate.tier);
  if (tier === "A") return "这家公司与我们的目标客户画像高度匹配，适合优先推进。";
  if (tier === "B") return "这家公司与我们的目标客户画像部分匹配，建议继续验证。";
  return "这家公司当前与我们的目标客户画像匹配度较弱，适合保留观察。";
}

function getTierSystemSummary(candidate: RadarCandidate) {
  const tier = getEffectiveTier(candidate.tier);
  if (tier === "A") return "系统判断这家公司高度适合我们，可优先推进。";
  if (tier === "B") return "系统判断这家公司具备一定适配度，建议继续验证。";
  return "系统判断这家公司暂不适合优先投入。";
}

function getTierManualSubtitle() {
  return "按业务判断直接改档：A 高度适合，B 继续验证，C 保留观察。";
}

function formatDiscoveryEnabled(workspace: RadarWorkspacePayload | null) {
  if (!workspace) return "状态加载中";
  return workspace.discovery.enabled ? "自动发现已开启" : "自动发现已暂停";
}

function formatDiscoveryInterval(workspace: RadarWorkspacePayload | null) {
  if (!workspace) return "间隔加载中";
  return `发现间隔 ${workspace.discovery.intervalMinutes} 分钟`;
}

function formatCandidateDisplayName(candidate: Pick<RadarCandidate, "companyName" | "companyNameZh" | "companyNameEn">) {
  if (candidate.companyNameZh && candidate.companyNameEn) {
    return `${candidate.companyNameZh} (${candidate.companyNameEn})`;
  }
  return candidate.companyNameZh || candidate.companyNameEn || candidate.companyName || "未命名候选";
}

function getCandidateLocationParts(candidate: Pick<RadarCandidate, "countryDisplayName" | "country" | "cityNormalized" | "city">) {
  return [candidate.countryDisplayName || candidate.country, candidate.cityNormalized || candidate.city].filter(Boolean);
}

function normalizeIntelligenceText(value: string | null | undefined) {
  const normalized = String(value || "").trim();
  if (!normalized || normalized === "数据待补充") return null;
  return normalized;
}

function getCandidateOpportunityItems(candidate: RadarCandidate | null) {
  if (!candidate || !Array.isArray(candidate.opportunities)) return [];
  return candidate.opportunities.filter((item) => item && String(item.title || "").trim());
}

function renderCandidateIntelEmptyState() {
  return <div className="mt-2 leading-6 text-slate-500">暂无数据</div>;
}

export default function RadarCandidatesPage() {
  const [items, setItems] = useState<RadarCandidate[]>([]);
  const [workspace, setWorkspace] = useState<RadarWorkspacePayload | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<RadarCandidate | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | RadarCandidate["status"]>("all");
  const [tierFilter, setTierFilter] = useState<(typeof TIER_FILTER_OPTIONS)[number]["value"]>("all");
  const [searchKeyword, setSearchKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [counts, setCounts] = useState<RadarWorkspaceCounts>(createEmptyCounts);
  const [tierCounts, setTierCounts] = useState<Record<"A" | "B" | "C", number>>({ A: 0, B: 0, C: 0 });
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markCandidateDialogOpen, setMarkCandidateDialogOpen] = useState(false);
  const [excludeDialogOpen, setExcludeDialogOpen] = useState(false);
  const [excludeReason, setExcludeReason] = useState("");
  const [batchExcludeDialogOpen, setBatchExcludeDialogOpen] = useState(false);
  const [batchExcludeReason, setBatchExcludeReason] = useState("");
  const [batchDeleteDialogOpen, setBatchDeleteDialogOpen] = useState(false);
  const [enrichDialogOpen, setEnrichDialogOpen] = useState(false);
  const [isManualEnrichSubmitting, setIsManualEnrichSubmitting] = useState(false);
  const [intelligenceStatus, setIntelligenceStatus] = useState<RadarCandidateIntelligenceStatus | null>(null);
  const [desktopMode, setDesktopMode] = useState<boolean | null>(null);
  const browserDebugDeleteEnabled = desktopMode === false;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageItems = useMemo(() => buildPageItems(page, totalPages), [page, totalPages]);
  const selectedOnPageCount = items.filter((item) => selectedIds.includes(item.id)).length;
  const allOnPageSelected = items.length > 0 && selectedOnPageCount === items.length;
  const hasActiveFilters = Boolean(searchKeyword) || statusFilter !== "all" || tierFilter !== "all";

  const loadCandidates = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);

    setError(null);
    try {
      const [result, workspaceResult, tierAResult, tierBResult, tierCResult] = await Promise.all([
        listRadarCandidates({
          status: statusFilter === "all" ? undefined : statusFilter,
          search: searchKeyword || undefined,
          tier: tierFilter === "all" ? undefined : tierFilter,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        }),
        getRadarWorkspace().catch(() => null),
        listRadarCandidates({
          status: statusFilter === "all" ? undefined : statusFilter,
          search: searchKeyword || undefined,
          tier: "A",
          limit: 1,
          offset: 0,
        }),
        listRadarCandidates({
          status: statusFilter === "all" ? undefined : statusFilter,
          search: searchKeyword || undefined,
          tier: "B",
          limit: 1,
          offset: 0,
        }),
        listRadarCandidates({
          status: statusFilter === "all" ? undefined : statusFilter,
          search: searchKeyword || undefined,
          tier: "C",
          limit: 1,
          offset: 0,
        }),
      ]);
      setItems(result.candidates);
      setCounts(result.counts);
      setTierCounts({
        A: tierAResult.total,
        B: tierBResult.total,
        C: tierCResult.total,
      });
      setTotal(result.total);
      if (workspaceResult) {
        setWorkspace(workspaceResult);
      }
      setSelectedIds((current) => current.filter((id) => result.candidates.some((candidate) => candidate.id === id)));
      setSelectedId((current) => {
        if (current && result.candidates.some((candidate) => candidate.id === current)) {
          return current;
        }
        return current;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载候选池失败");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [page, searchKeyword, statusFilter, tierFilter]);

  const loadCandidateDetail = useCallback(async (candidateId: string) => {
    setIsDetailLoading(true);
    setError(null);
    try {
      const [detail, status] = await Promise.all([
        getRadarCandidate(candidateId),
        getRadarCandidateIntelligenceStatus(candidateId).catch(() => null),
      ]);
      setSelectedCandidate(detail);
      setIntelligenceStatus(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载候选详情失败");
    } finally {
      setIsDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCandidates();
  }, [loadCandidates]);

  useEffect(() => {
    setDesktopMode(isDesktopShell());
  }, []);

  useEffect(() => {
    if (desktopMode) {
      setBatchDeleteDialogOpen(false);
    }
  }, [desktopMode]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  useEffect(() => {
    if (!detailOpen || !selectedCandidate?.id || !intelligenceStatus?.isRunning) {
      return;
    }

    const timer = window.setInterval(async () => {
      try {
        const status = await getRadarCandidateIntelligenceStatus(selectedCandidate.id);
        setIntelligenceStatus(status);
        if (!status.isRunning) {
          await loadCandidateDetail(selectedCandidate.id);
        }
      } catch {
        // ignore transient polling errors
      }
    }, 2500);

    return () => window.clearInterval(timer);
  }, [detailOpen, intelligenceStatus?.isRunning, loadCandidateDetail, selectedCandidate?.id]);

  useEffect(() => {
    setPage(1);
  }, [searchKeyword, statusFilter, tierFilter]);

  const handleSearch = useCallback((query: string) => {
    setSearchKeyword(query.trim());
    setPage(1);
  }, []);

  const handleClearFilters = useCallback(() => {
    setSearchKeyword("");
    setStatusFilter("all");
    setTierFilter("all");
    setPage(1);
  }, []);

  const openCandidateDetail = useCallback(async (candidateId: string) => {
    setSelectedId(candidateId);
    setDetailOpen(true);
    await loadCandidateDetail(candidateId);
  }, [loadCandidateDetail]);

  const handleToggleSelection = useCallback((candidateId: string, checked: boolean) => {
    setSelectedIds((current) => {
      if (checked) {
        if (current.includes(candidateId)) return current;
        return [...current, candidateId];
      }
      return current.filter((id) => id !== candidateId);
    });
  }, []);

  const handleSelectAllOnPage = useCallback((checked: boolean) => {
    setSelectedIds((current) => {
      if (checked) {
        const next = new Set(current);
        items.forEach((item) => next.add(item.id));
        return Array.from(next);
      }
      const pageIds = new Set(items.map((item) => item.id));
      return current.filter((id) => !pageIds.has(id));
    });
  }, [items]);

  const clearSelection = useCallback(() => {
    setSelectedIds([]);
  }, []);

  async function refreshAfterMutation(nextStatus?: RadarCandidate["status"]) {
    const candidateId = selectedCandidate?.id ?? null;
    const shouldCloseDetail = Boolean(candidateId && statusFilter !== "all" && nextStatus && nextStatus !== statusFilter);

    await loadCandidates(true);

    if (candidateId && !shouldCloseDetail) {
      await loadCandidateDetail(candidateId);
    }

    if (shouldCloseDetail) {
      setDetailOpen(false);
      setSelectedId(null);
      setSelectedCandidate(null);
    }
  }

  async function handleReview(status: RadarCandidate["status"], reason?: string) {
    if (!selectedCandidate) return;

    try {
      setIsUpdating(true);
      const updated = await reviewRadarCandidate(selectedCandidate.id, { status, reason });
      setSelectedCandidate(updated);
      setMarkCandidateDialogOpen(false);
      setExcludeDialogOpen(false);
      setExcludeReason("");
      toast.success(
        status === "candidate" && updated.importedToId
          ? "已跟进，已进入外联库跟进列表"
          : `已更新为“${formatStatus(status)}”`
      );
      await refreshAfterMutation(status);
    } catch (err) {
      const message = err instanceof Error ? err.message : "更新审查状态失败";
      setError(message);
      toast.error("更新审查状态失败", { description: message });
    } finally {
      setIsUpdating(false);
    }
  }

  async function handleBatchTier(tier: (typeof TIER_OPTIONS)[number]) {
    if (!selectedIds.length) return;

    const affectedIds = [...selectedIds];
    const activeCandidateId = selectedCandidate?.id ?? null;
    try {
      setIsUpdating(true);
      await Promise.all(affectedIds.map((candidateId) => updateRadarCandidate(candidateId, { tier })));
      clearSelection();
      toast.success(`已将 ${affectedIds.length} 个候选标记为 Tier ${tier}`);
      await loadCandidates(true);
      if (activeCandidateId && affectedIds.includes(activeCandidateId)) {
        await loadCandidateDetail(activeCandidateId);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "批量更新 Tier 失败";
      setError(message);
      toast.error("批量更新 Tier 失败", { description: message });
    } finally {
      setIsUpdating(false);
    }
  }

  async function handleSingleTier(tier: (typeof TIER_OPTIONS)[number]) {
    if (!selectedCandidate) return;

    try {
      setIsUpdating(true);
      const updated = await updateRadarCandidate(selectedCandidate.id, { tier });
      setSelectedCandidate(updated);
      toast.success(`已将该候选标记为 Tier ${tier}`);
      await loadCandidates(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : "更新 Tier 失败";
      setError(message);
      toast.error("更新 Tier 失败", { description: message });
    } finally {
      setIsUpdating(false);
    }
  }

  async function handleBatchStatus(status: Extract<RadarCandidate["status"], "candidate" | "excluded">, reason?: string) {
    if (!selectedIds.length) return;

    const affectedIds = [...selectedIds];
    const activeCandidateId = selectedCandidate?.id ?? null;
    const shouldCloseDetail = Boolean(activeCandidateId && affectedIds.includes(activeCandidateId) && statusFilter !== "all" && status !== statusFilter);

    try {
      setIsUpdating(true);
      await Promise.all(affectedIds.map((candidateId) => reviewRadarCandidate(candidateId, { status, reason })));
      clearSelection();
      setBatchExcludeDialogOpen(false);
      setBatchExcludeReason("");
      toast.success(`已批量更新 ${affectedIds.length} 个候选为“${formatStatus(status)}”`);
      await loadCandidates(true);
      if (shouldCloseDetail) {
        setDetailOpen(false);
        setSelectedId(null);
        setSelectedCandidate(null);
      } else if (activeCandidateId && affectedIds.includes(activeCandidateId)) {
        await loadCandidateDetail(activeCandidateId);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "批量更新审查状态失败";
      setError(message);
      toast.error("批量更新审查状态失败", { description: message });
    } finally {
      setIsUpdating(false);
    }
  }

  async function handleBatchExclude() {
    await handleBatchStatus("excluded", batchExcludeReason);
  }

  async function handleBatchDelete() {
    if (!selectedIds.length) return;

    const affectedIds = [...selectedIds];
    const activeCandidateId = selectedCandidate?.id ?? null;
    const shouldCloseDetail = Boolean(activeCandidateId && affectedIds.includes(activeCandidateId));

    try {
      setIsUpdating(true);
      const result = await deleteRadarCandidates(affectedIds);
      clearSelection();
      setBatchDeleteDialogOpen(false);
      toast.success(`已删除 ${result.deletedCount} 个候选`, {
        description: result.missingIds.length ? `${result.missingIds.length} 个候选在删除前已不存在` : undefined,
      });
      await loadCandidates(true);
      if (shouldCloseDetail) {
        setDetailOpen(false);
        setSelectedId(null);
        setSelectedCandidate(null);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "批量删除候选失败";
      setError(message);
      toast.error("批量删除候选失败", { description: message });
    } finally {
      setIsUpdating(false);
    }
  }

  async function handleManualEnrich() {
    if (!selectedCandidate) return;

    const candidateId = selectedCandidate.id;
    const previousStatus = intelligenceStatus;

    try {
      setEnrichDialogOpen(false);
      setIsUpdating(true);
      setIsManualEnrichSubmitting(true);
      setIntelligenceStatus({
        candidateId,
        isRunning: true,
        startedAt: previousStatus?.startedAt ?? null,
        expiresAt: previousStatus?.expiresAt ?? null,
        finishedAt: null,
        error: null,
        errorCode: null,
        requestId: previousStatus?.requestId ?? null,
        taskId: previousStatus?.taskId ?? null,
        completedAt: null,
      });

      const result = await enrichRadarCandidate(candidateId);
      setIntelligenceStatus(result.status);
      if (result.accepted) {
        toast.success("已完成获取情报");
      } else if (result.alreadyRunning) {
        toast.info("情报获取进行中", {
          description: "当前公司已有任务在运行，本次不会重复提交。",
        });
      }
      await refreshAfterMutation();
    } catch (err) {
      const message = err instanceof Error ? err.message : "获取情报失败";
      setIntelligenceStatus(previousStatus);
      if (err instanceof RadarApiError && err.code === "RADAR_INTELLIGENCE_RUNNING") {
        toast.info("情报获取进行中", { description: message });
      } else {
        toast.error("获取情报失败", { description: message });
      }
      setError(message);
    } finally {
      setIsManualEnrichSubmitting(false);
      setIsUpdating(false);
    }
  }

  const candidateOpportunityItems = getCandidateOpportunityItems(selectedCandidate);
  const candidateFundingSummary = normalizeIntelligenceText(selectedCandidate?.intelligence?.fundingSummary);
  const candidateNewsSummary = normalizeIntelligenceText(selectedCandidate?.intelligence?.newsSummary);
  const candidateCompetitorsSummary = normalizeIntelligenceText(selectedCandidate?.intelligence?.competitorsSummary);
  const isIntelligenceRunning = Boolean(intelligenceStatus?.isRunning || isManualEnrichSubmitting);

  return (
    <div className="space-y-5">
      <div className="rounded-[28px] border border-[#E8E0D0] bg-white/90 px-5 py-4 shadow-[0_20px_40px_-28px_rgba(11,27,43,0.45)]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9A7A1C]">Radar Workspace</div>
            <h1 className="mt-1 text-[20px] font-bold tracking-tight text-[#0B1B2B]">候选池</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">集中查看新发现公司，把线索转成可执行的审查清单，优先跟进高 Tier 且活跃度高的目标。</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1.5 text-xs text-slate-600">
                <Clock3 size={12} /> {formatDiscoveryEnabled(workspace)}
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1.5 text-xs text-slate-600">
                <RefreshCw size={12} /> {formatDiscoveryInterval(workspace)}
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1.5 text-xs text-slate-600">
                <Sparkles size={12} /> 最近发现 {formatDateTime(workspace?.discovery.lastFinishedAt ?? null)}
              </span>
              {workspace?.discovery.isRunning ? (
                <span className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-700">
                  <Loader2 size={12} className="animate-spin" /> 发现任务运行中
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/customer/radar">
              <Button variant="outline">返回工作台</Button>
            </Link>
          </div>
        </div>
      </div>

      {error ? (
        <div className="flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertTriangle size={16} className="shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      ) : null}

      <div className="rounded-[30px] border border-[#E8E0D0] bg-white/90 p-5 shadow-[0_20px_40px_-28px_rgba(11,27,43,0.35)]">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="w-full xl:w-[320px] xl:min-w-[320px]">
            <ContentSearchBar
              onSearch={handleSearch}
              placeholder="搜索公司名、网址或行业"
              debounceMs={400}
              initialValue={searchKeyword}
            />
          </div>

          <div className="flex-1 space-y-2 overflow-x-auto pb-1 xl:pb-0">
            <div className="flex gap-2">
              {STATUS_OPTIONS.map((option) => {
                const isActive = statusFilter === option.value;
                const showStatusCount = option.value !== "all";
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setStatusFilter(option.value)}
                    className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? "border-[#D4AF37]/35 bg-[#0B1220] text-[#D4AF37] shadow-[0_1px_4px_rgba(0,0,0,0.18)]"
                        : "border-transparent bg-transparent text-[#4A5568] hover:border-[#E8E0D0] hover:bg-[#FCFAF7]"
                    }`}
                  >
                    <span>{option.label}</span>
                    {showStatusCount ? (
                      <span className={`text-[11px] font-semibold ${isActive ? "text-[#D4AF37]" : "text-slate-500"}`}>
                        {getStatusCount(counts, option.value)}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {TIER_FILTER_OPTIONS.map((option) => {
                const isActive = tierFilter === option.value;
                const tierStyle = TIER_FILTER_STYLES[option.value];
                const showTierMeta = option.value !== "all";
                const count = showTierMeta ? tierCounts[option.value] : null;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setTierFilter(option.value)}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? "border-[#D4AF37]/35 bg-[#FFF7E0] text-[#9A7A1C] shadow-[0_1px_4px_rgba(0,0,0,0.08)]"
                        : "border-[#E8E0D0] bg-[#FFFCF7] text-[#718096] hover:border-[#D4AF37]/25 hover:bg-[#FFF8E8]"
                    }`}
                  >
                    {showTierMeta ? <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${tierStyle.dotClassName}`} /> : null}
                    <span className="inline-flex h-4 items-center leading-none">{option.label}</span>
                    {count !== null ? (
                      <span className={`inline-flex h-4 min-w-[1rem] items-center justify-center text-xs font-semibold tabular-nums leading-none ${isActive ? "text-[#9A7A1C]" : tierStyle.countClassName}`}>
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ml-auto flex w-full items-center justify-end gap-2 xl:w-auto">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={handleClearFilters}
                className="rounded-lg px-3 py-1.5 text-xs transition-colors"
                style={{ border: "1px solid #E8E0D0", color: "#718096", background: "#FFFCF7" }}
              >
                清除筛选
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => handleSelectAllOnPage(!allOnPageSelected)}
              className="rounded-lg px-3 py-1.5 text-xs transition-colors"
              style={{ border: "1px solid #E8E0D0", color: "#4A5568", background: "#FFFCF7" }}
            >
              {allOnPageSelected ? "取消全选" : "全选"}
            </button>
            {selectedIds.length > 0 ? (
              <span className="text-xs whitespace-nowrap" style={{ color: "#718096" }}>
                已选 <strong style={{ color: "#0B1B2B" }}>{selectedIds.length}</strong> 项
              </span>
            ) : null}
            <span className="text-xs whitespace-nowrap mr-1" style={{ color: "#718096" }}>
              全部 <strong style={{ color: "#0B1B2B" }}>{total}</strong> 个结果
            </span>
            <button
              type="button"
              onClick={() => loadCandidates(true)}
              disabled={isRefreshing}
              className="rounded-lg p-2 transition-colors disabled:opacity-40"
              style={{ color: isRefreshing ? "#D4AF37" : "#718096", border: "1px solid #E8E0D0", background: "#FFFCF7" }}
              title="刷新列表"
            >
              <RefreshCw size={15} className={isRefreshing ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {selectedIds.length > 0 ? (
          <div className="mt-4 flex flex-col gap-3 rounded-[24px] border border-[#E8E0D0] bg-[#FCFAF7] px-4 py-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="text-sm text-slate-600">
              已选 <span className="font-semibold text-[#0B1B2B]">{selectedIds.length}</span> 项，可手工设定 Tier、批量完成审查。
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {TIER_OPTIONS.map((tier) => (
                <Button
                  key={tier}
                  variant="outline"
                  onClick={() => handleBatchTier(tier)}
                  disabled={isUpdating}
                  className={`transition-colors ${getTierActionButtonClasses(tier)}`}
                >
                  标记{tier}级
                </Button>
              ))}
              <Button variant="outline" onClick={() => handleBatchStatus("candidate")} disabled={isUpdating} className="border-[#D7EEDB] bg-emerald-50/55 text-[#166534] transition-colors hover:border-[#BFE3C8] hover:bg-emerald-100 hover:text-[#14532D]">
                <Sparkles className="h-4 w-4" /> 跟进
              </Button>
              <Button variant="outline" onClick={() => setBatchExcludeDialogOpen(true)} disabled={isUpdating} className="border-[#F2D8DD] bg-rose-50/55 text-[#BE123C] transition-colors hover:border-[#EAB8C4] hover:bg-rose-100 hover:text-[#9F1239]">
                <XCircle className="h-4 w-4" /> 排除
              </Button>
              {browserDebugDeleteEnabled ? (
                <Button variant="outline" onClick={() => setBatchDeleteDialogOpen(true)} disabled={isUpdating} className="border-[#F3D7C9] bg-orange-50/60 text-[#C2410C] transition-colors hover:border-[#EAB8A0] hover:bg-orange-100 hover:text-[#9A3412]">
                  <Trash2 className="h-4 w-4" /> 批量删除
                </Button>
              ) : null}
              <Button variant="ghost" onClick={clearSelection} disabled={isUpdating}>取消</Button>
            </div>
          </div>
        ) : null}

        <div className="relative mt-5">
          {isRefreshing && items.length ? (
            <div className="absolute inset-0 z-10 flex items-start justify-center rounded-[24px] bg-white/65 pt-5 backdrop-blur-[1px]">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-white px-3 py-1.5 text-xs text-slate-600 shadow-sm">
                <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
                列表刷新中
              </div>
            </div>
          ) : null}

          <div className="space-y-3">
          {isLoading ? (
            <div className="flex min-h-[320px] items-center justify-center rounded-[24px] border border-dashed border-[#E8E0D0] bg-[#FCFAF7]">
              <Loader2 className="h-6 w-6 animate-spin text-[#D4AF37]" />
            </div>
          ) : items.length ? (
            items.map((item) => (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => openCandidateDetail(item.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    void openCandidateDetail(item.id);
                  }
                }}
                className={`block w-full cursor-pointer rounded-[24px] border px-5 py-4 text-left transition-colors ${
                  selectedId === item.id && detailOpen
                    ? "border-[#D4AF37]/40 bg-[#FFF8E6]"
                    : selectedIds.includes(item.id)
                      ? "border-[#D4AF37]/30 bg-[#FFFDF8]"
                      : "border-[#E8E0D0] bg-[#FCFAF7] hover:border-[#D4AF37]/25 hover:bg-[#FFFDF8]"
                }`}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="flex min-w-0 flex-1 gap-3">
                    <div className="pt-0.5" onClick={(event) => event.stopPropagation()}>
                      <Checkbox
                        checked={selectedIds.includes(item.id)}
                        onCheckedChange={(checked) => handleToggleSelection(item.id, checked === true)}
                        aria-label={`勾选 ${formatCandidateDisplayName(item)}`}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-[15px] font-semibold text-[#0B1B2B]">{formatCandidateDisplayName(item)}</div>
                          <div className="mt-1 text-sm text-slate-500">{[...getCandidateLocationParts(item), item.industry].filter(Boolean).join(" / ") || "地区与行业待补全"}</div>
                        </div>
                        <div className="flex w-full shrink-0 items-start justify-start lg:w-[172px] lg:justify-end">
                          <span className={`inline-flex min-w-[76px] justify-center rounded-full border px-2.5 py-1 text-[11px] font-medium ${getStatusBadgeClasses(item.status, item.status === "pending_review" ? "default" : "strong")}`}>
                            {formatStatus(item.status)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${getTierBadgeClasses(getEffectiveTier(item.tier))}`}>
                          {formatTier(item.tier, item.confidence)}
                        </span>
                        <span className="rounded-full border border-[#E8E0D0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0B1B2B]">
                          活跃度 {formatConfidence(item.confidence)}
                        </span>
                        <span className="rounded-full border border-dashed border-[#E8E0D0] bg-[#FFFDF8] px-2.5 py-1 text-[11px] text-slate-500">
                          {getConfidenceHint(item.confidence)}
                        </span>
                        {item.website ? (
                          <span className="max-w-[220px] truncate rounded-full border border-[#E8E0D0] bg-white px-2.5 py-1 text-[11px] text-slate-500">
                            {item.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-3 line-clamp-2 text-sm leading-6 text-slate-500">{item.description || "暂无描述"}</div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        {item.matchReasons.length ? item.matchReasons.slice(0, 3).map((reason) => (
                          <span key={reason} className="rounded-full border border-[#E8E0D0] bg-white px-3 py-1 text-xs text-slate-600">
                            {reason}
                          </span>
                        )) : (
                          <span className="text-xs text-slate-400">暂无匹配理由，建议先获取情报再审查</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col gap-3 lg:w-[210px]">
                    <div className="rounded-2xl border border-[#E8E0D0] bg-white px-4 py-3 shadow-[0_12px_24px_-24px_rgba(11,27,43,0.5)]">
                      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">适配判断</div>
                      <div className="mt-2 text-sm font-semibold text-[#0B1B2B]">{getPriorityCopy(item)}</div>
                      <div className="mt-1 text-xs leading-5 text-slate-500">{item.approachAngle || getConfidenceHint(item.confidence)}</div>
                    </div>
                    <div className="grid gap-1 text-xs text-slate-400">
                      <div className="grid grid-cols-[56px_1fr] items-center gap-2 lg:grid-cols-[56px_130px]">
                        <span className="text-slate-400">最近发现</span>
                        <span className="text-slate-500 lg:text-right">{formatDateTime(item.lastDiscoveredAt)}</span>
                      </div>
                      <div className="grid grid-cols-[56px_1fr] items-center gap-2 lg:grid-cols-[56px_130px]">
                        <span className="text-slate-400">最近获取</span>
                        <span className="text-slate-500 lg:text-right">{formatDateTime(item.lastEnrichedAt)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-[24px] border border-dashed border-[#E8E0D0] bg-[#FCFAF7] px-4 py-12 text-center text-sm text-slate-500">
              当前筛选下没有候选。可以回到工作台手动执行一次发现。
            </div>
          )}
          </div>
        </div>

        {totalPages > 1 ? (
          <div className="flex items-center justify-center gap-1 pt-5">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page === 1}
              className="rounded-lg p-2 transition-all disabled:opacity-30"
              style={{ color: "#94A3B8" }}
            >
              <ChevronLeft size={16} />
            </button>

            {pageItems.map((item, index) => {
              if (item === "ellipsis") {
                return (
                  <span key={`ellipsis-${index}`} className="px-1.5 text-[10px]" style={{ color: "#CBD5E1" }}>
                    ···
                  </span>
                );
              }

              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => setPage(item)}
                  className="h-8 w-8 rounded-lg text-xs font-medium transition-all"
                  style={
                    item === page
                      ? { background: "rgba(212,175,55,0.12)", color: "#D4AF37", border: "1px solid rgba(212,175,55,0.3)", fontWeight: 700 }
                      : { color: "#94A3B8", border: "1px solid transparent" }
                  }
                >
                  {item}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              disabled={page === totalPages}
              className="rounded-lg p-2 transition-all disabled:opacity-30"
              style={{ color: "#94A3B8" }}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        ) : null}
      </div>

      <Sheet open={detailOpen} onOpenChange={setDetailOpen}>
        <SheetContent className="w-full overflow-y-auto border-l border-[#E8E0D0] bg-[#FFFDF8] px-0 sm:max-w-[560px]" showCloseButton>
          <SheetHeader className="sr-only">
            <SheetTitle>{selectedCandidate?.companyName || "候选详情"}</SheetTitle>
            <SheetDescription>{selectedCandidate ? "候选公司详情侧边面板" : "候选详情加载中"}</SheetDescription>
          </SheetHeader>
          {selectedCandidate ? (
            <div className="pb-6">
              <SheetHeader className="border-b border-[#E8E0D0] px-6 pb-5 pr-14 pt-6 text-left">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9A7A1C]">候选详情</div>
                  <SheetTitle className="mt-1 text-[24px] font-bold tracking-tight text-[#0B1B2B]">{formatCandidateDisplayName(selectedCandidate)}</SheetTitle>
                  <SheetDescription className="mt-2 text-sm text-slate-500">
                    {[...getCandidateLocationParts(selectedCandidate), selectedCandidate.address].filter(Boolean).join(" / ") || "地址信息待补全"}
                  </SheetDescription>
                </div>
              </SheetHeader>

              <div className="space-y-6 px-6 pt-6">
                <section className={`rounded-[24px] border p-5 shadow-[0_18px_36px_-28px_rgba(11,27,43,0.45)] ${getTierPanelClasses(getEffectiveTier(selectedCandidate.tier))}`}>
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-current/55">Tier 判断</div>
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        <span className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${getTierBadgeClasses(getEffectiveTier(selectedCandidate.tier))}`}>
                          {formatTier(selectedCandidate.tier, selectedCandidate.confidence)}
                        </span>
                        <span className="rounded-full border border-current/10 bg-white/80 px-3 py-1.5 text-sm font-semibold text-[#0B1B2B]">
                          活跃度 {formatConfidence(selectedCandidate.confidence)}
                        </span>
                      </div>
                      <div className="mt-3 text-base font-semibold text-[#0B1B2B]">{TIER_MEANINGS[getEffectiveTier(selectedCandidate.tier)]}</div>
                      <div className="mt-1 text-sm leading-6 text-slate-700">{getTierCurrentSummary(selectedCandidate)}</div>
                    </div>
                    <div className="grid gap-2.5 sm:w-[220px] sm:flex-none">
                      <div className="rounded-2xl border border-white/70 bg-white/75 px-3.5 py-3">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">系统判断</div>
                        <div className="mt-1 text-xs leading-5 text-slate-600">{getTierSystemSummary(selectedCandidate)}</div>
                      </div>
                      <div className="rounded-2xl border border-white/70 bg-white/75 px-3.5 py-3">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">手动标记</div>
                        <div className="mt-1 text-xs leading-5 text-slate-600">{getTierManualSubtitle()}</div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {TIER_OPTIONS.filter((tier) => tier !== getEffectiveTier(selectedCandidate.tier)).map((tier) => (
                            <Button
                              key={tier}
                              type="button"
                              variant="outline"
                              onClick={() => handleSingleTier(tier)}
                              disabled={isUpdating}
                              className={`h-8 px-3 text-xs transition-colors ${getTierActionButtonClasses(tier)}`}
                            >
                                改为 Tier {tier}
                            </Button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                <section className="rounded-[24px] border border-[#E8E0D0] bg-[#FFFCF7] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#0B1B2B]">审查操作</div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>当前状态</span>
                        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${getStatusBadgeClasses(selectedCandidate.status, "strong")}`}>
                          {formatStatus(selectedCandidate.status)}
                        </span>
                      </div>
                    </div>
                    <div className="text-xs text-slate-500">审查完成后状态会立即同步到列表与详情。</div>
                  </div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <Button variant="outline" onClick={() => setMarkCandidateDialogOpen(true)} disabled={isUpdating} className="border-[#D7EEDB] bg-white text-[#166534] hover:bg-emerald-50 hover:text-[#166534]">
                      <Sparkles className="h-4 w-4" /> 跟进
                    </Button>
                    <Button variant="outline" onClick={() => setExcludeDialogOpen(true)} disabled={isUpdating} className="border-[#F5D5D8] bg-white text-[#BE123C] hover:bg-rose-50 hover:text-[#BE123C]">
                      <XCircle className="h-4 w-4" /> 排除
                    </Button>
                  </div>
                  <div className="mt-3 text-xs text-slate-500">“待审查”仅表示当前审查状态，人工审查动作只保留跟进和排除。</div>
                </section>

                <section className="rounded-[24px] border border-[#E8E0D0] bg-white p-5">
                  <div className="text-sm font-semibold text-[#0B1B2B]">公司信息</div>
                  <div className="mt-4 space-y-3 text-sm text-slate-600">
                    <div>
                      <div className="text-xs uppercase tracking-[0.14em] text-slate-400">行业</div>
                      <div className="mt-1">{selectedCandidate.industry || "待补全"}</div>
                    </div>
                    <div>
                      <div className="text-xs uppercase tracking-[0.14em] text-slate-400">简介</div>
                      <div className="mt-1 leading-6">{selectedCandidate.description || "暂无描述"}</div>
                    </div>
                    <div>
                      <div className="text-xs uppercase tracking-[0.14em] text-slate-400">切入角度</div>
                      <div className="mt-1 leading-6">{selectedCandidate.approachAngle || "暂无建议"}</div>
                    </div>
                    <div>
                      <div className="text-xs uppercase tracking-[0.14em] text-slate-400">匹配原因</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {selectedCandidate.matchReasons.length ? selectedCandidate.matchReasons.map((reason) => (
                          <span key={reason} className="rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1 text-xs text-slate-600">{reason}</span>
                        )) : <span className="text-slate-500">暂无匹配原因</span>}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs uppercase tracking-[0.14em] text-slate-400">待确认信息</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {selectedCandidate.dataGaps.length ? selectedCandidate.dataGaps.map((item) => (
                          <span key={item} className="rounded-full border border-dashed border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1 text-xs text-slate-500">{item}</span>
                        )) : <span className="text-slate-500">暂无缺口信息</span>}
                      </div>
                    </div>
                  </div>
                </section>

                <section className="rounded-[24px] border border-[#E8E0D0] bg-white p-5 shadow-[0_14px_32px_-30px_rgba(11,27,43,0.24)]">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-sm font-semibold text-[#0B1B2B]">公司情报</div>
                    <Button variant="outline" className="h-9 cursor-pointer px-3.5 disabled:cursor-not-allowed" onClick={() => setEnrichDialogOpen(true)} disabled={isUpdating || isIntelligenceRunning}>
                      {isIntelligenceRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
                      {isIntelligenceRunning ? "获取情报中" : "获取情报"}
                    </Button>
                  </div>

                  <div className="mt-3 grid gap-2 border-b border-[#EEE5D6] pb-3 sm:grid-cols-2 sm:gap-5">
                    {[
                      ["最近发现", formatDateTime(selectedCandidate.lastDiscoveredAt)],
                      ["最近获取", formatDateTime(selectedCandidate.lastEnrichedAt)],
                    ].map(([label, value]) => (
                      <div key={String(label)} className="min-w-0">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">{label}</div>
                        <div className="mt-1 text-sm font-medium leading-5 text-slate-500">{value}</div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FFFDF9] px-3.5 py-1.5 text-[13px] text-slate-600">
                      <span className="text-slate-400">来源渠道</span>
                      <span className="font-semibold text-[#0B1B2B]">{selectedCandidate.source || "discovery"}</span>
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FFFDF9] px-3.5 py-1.5 text-[13px] text-slate-600">
                      <span className="text-slate-400">活跃度</span>
                      <span className="font-semibold text-[#0B1B2B]">{formatConfidence(selectedCandidate.confidence)}</span>
                    </span>
                    {selectedCandidate.sourceUrl ? (
                      <a href={selectedCandidate.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FFFDF9] px-4 py-1.5 text-[13px] font-medium text-[#9A7A1C] hover:text-[#7D6217]">
                        <span>查看源链接</span>
                        <ExternalLink size={14} />
                      </a>
                    ) : (
                      <span className="inline-flex items-center rounded-full border border-dashed border-[#E8E0D0] bg-[#FFFDF9] px-4 py-1.5 text-[13px] text-slate-500">暂无源链接</span>
                    )}
                    {selectedCandidate.website ? (
                      <a href={selectedCandidate.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-[#FFFDF9] px-4 py-1.5 text-[13px] font-medium text-[#9A7A1C] hover:text-[#7D6217]">
                        <span>公司官网</span>
                        <ExternalLink size={14} />
                      </a>
                    ) : null}
                  </div>

                  {selectedCandidate.enrichmentError ? (
                    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-700">
                      获取情报异常：{selectedCandidate.enrichmentError}
                    </div>
                  ) : null}

                  <div className="mt-5 space-y-4 border-t border-[#EEE5D6] pt-4 text-sm text-slate-600">
                    <div>
                      <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-slate-400">
                        <Mail size={12} /> 邮箱
                      </div>
                      <div className="mt-2 space-y-2">
                        {selectedCandidate.emails.length ? selectedCandidate.emails.map((email) => (
                          <div key={email} className="rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-2">{email}</div>
                        )) : renderCandidateIntelEmptyState()}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-slate-400">
                        <Phone size={12} /> 电话
                      </div>
                      <div className="mt-2 space-y-2">
                        {selectedCandidate.phones.length ? selectedCandidate.phones.map((phone) => (
                          <div key={phone} className="rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-2">{phone}</div>
                        )) : renderCandidateIntelEmptyState()}
                      </div>
                    </div>

                    <>
                      <div>
                        <div className="text-xs uppercase tracking-[0.14em] text-slate-400">商业机会</div>
                        {candidateOpportunityItems.length ? (
                          <div className="mt-2 space-y-2">
                            {candidateOpportunityItems.map((opp, index) => (
                              <div key={`${opp.title || 'opportunity'}-${index}`} className="rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] p-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-medium text-[#0B1B2B]">{opp.title}</span>
                                  {opp.stage ? <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-600">{opp.stage}</span> : null}
                                </div>
                                {(opp.value || opp.deadline) ? (
                                  <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-slate-500">
                                    {opp.value ? <span>价值: {opp.value}</span> : null}
                                    {opp.deadline ? <span>截止: {opp.deadline}</span> : null}
                                  </div>
                                ) : null}
                                {opp.relevance ? <p className="mt-1 text-xs text-slate-600 leading-relaxed">{opp.relevance}</p> : null}
                                {opp.sourceUrl ? (
                                  <div className="mt-2">
                                    <a href={opp.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A7A1C] hover:text-[#7D6217]">
                                      <span>来源链接</span>
                                      <ExternalLink size={12} />
                                    </a>
                                  </div>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        ) : renderCandidateIntelEmptyState()}
                      </div>

                      <div>
                        <div className="text-xs uppercase tracking-[0.14em] text-slate-400">融资动态</div>
                        {candidateFundingSummary ? (
                          <div className="mt-2 rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-3 leading-6 text-slate-600">{candidateFundingSummary}</div>
                        ) : renderCandidateIntelEmptyState()}
                      </div>

                      <div>
                        <div className="text-xs uppercase tracking-[0.14em] text-slate-400">新闻舆情</div>
                        {candidateNewsSummary ? (
                          <div className="mt-2 rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-3 leading-6 text-slate-600">{candidateNewsSummary}</div>
                        ) : renderCandidateIntelEmptyState()}
                      </div>

                      <div>
                        <div className="text-xs uppercase tracking-[0.14em] text-slate-400">竞品态势</div>
                        {candidateCompetitorsSummary ? (
                          <div className="mt-2 rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-3 leading-6 text-slate-600">{candidateCompetitorsSummary}</div>
                        ) : renderCandidateIntelEmptyState()}
                      </div>
                    </>
                  </div>
                </section>

                {selectedCandidate.excludedReason ? (
                  <section className="rounded-[24px] border border-[#E8E0D0] bg-white p-5">
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-red-700">
                      排除原因：{selectedCandidate.excludedReason}
                    </div>
                  </section>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="flex min-h-[280px] items-center justify-center px-6 text-sm text-slate-500">
              {isDetailLoading ? <Loader2 className="h-6 w-6 animate-spin text-[#D4AF37]" /> : "请选择候选查看详情。"}
            </div>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={markCandidateDialogOpen} onOpenChange={setMarkCandidateDialogOpen}>
        <DialogContent className="max-w-md rounded-[28px] border border-[#E7E0D3] bg-[#FFFDF8] p-0 shadow-2xl" showCloseButton={false}>
          <div className="p-6">
            <DialogHeader className="gap-2 text-left">
              <DialogTitle className="text-base text-[#0B1B2B]">确认跟进该公司？</DialogTitle>
              <DialogDescription className="text-sm leading-6 text-slate-500">
                该操作会把当前公司标记为“已跟进”，并自动进入外联库的跟进列表。后续仍然可以重新排除或继续补全联系方式。
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-6 flex-row justify-end gap-3">
              <Button variant="outline" onClick={() => setMarkCandidateDialogOpen(false)}>取消</Button>
              <Button onClick={() => handleReview("candidate")} disabled={isUpdating}>
                {isUpdating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                确认跟进
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={excludeDialogOpen} onOpenChange={setExcludeDialogOpen}>
        <DialogContent className="max-w-md rounded-[28px] border border-[#E7E0D3] bg-[#FFFDF8] p-0 shadow-2xl" showCloseButton={false}>
          <div className="p-6">
            <DialogHeader className="gap-2 text-left">
              <DialogTitle className="text-base text-[#0B1B2B]">确认排除该候选？</DialogTitle>
              <DialogDescription className="text-sm leading-6 text-slate-500">
                排除也是一种可编辑的审查结果。后续仍然可以重新改回候选或继续补全联系方式。
              </DialogDescription>
            </DialogHeader>
            <div className="mt-5 space-y-2">
              <label className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">排除原因</label>
              <Input value={excludeReason} onChange={(event) => setExcludeReason(event.target.value)} placeholder="例如：行业不匹配、非目标地区、联系方式无效" />
            </div>
            <DialogFooter className="mt-6 flex-row justify-end gap-3">
              <Button variant="outline" onClick={() => setExcludeDialogOpen(false)}>取消</Button>
              <Button variant="destructive" onClick={() => handleReview("excluded", excludeReason)} disabled={isUpdating}>
                {isUpdating ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                确认排除
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={batchExcludeDialogOpen} onOpenChange={setBatchExcludeDialogOpen}>
        <DialogContent className="max-w-md rounded-[28px] border border-[#E7E0D3] bg-[#FFFDF8] p-0 shadow-2xl" showCloseButton={false}>
          <div className="p-6">
            <DialogHeader className="gap-2 text-left">
              <DialogTitle className="text-base text-[#0B1B2B]">确认批量排除？</DialogTitle>
              <DialogDescription className="text-sm leading-6 text-slate-500">
                这会把当前选中的 {selectedIds.length} 个候选统一标记为“已排除”。建议补充一个原因，便于后续回看筛选逻辑。
              </DialogDescription>
            </DialogHeader>
            <div className="mt-5 space-y-2">
              <label className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">批量排除原因</label>
              <Input value={batchExcludeReason} onChange={(event) => setBatchExcludeReason(event.target.value)} placeholder="例如：行业不匹配、区域不符、联系方式质量差" />
            </div>
            <DialogFooter className="mt-6 flex-row justify-end gap-3">
              <Button variant="outline" onClick={() => setBatchExcludeDialogOpen(false)}>取消</Button>
              <Button variant="destructive" onClick={handleBatchExclude} disabled={isUpdating}>
                {isUpdating ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                确认批量排除
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={batchDeleteDialogOpen} onOpenChange={setBatchDeleteDialogOpen}>
        <DialogContent className="max-w-md rounded-[28px] border border-[#E7E0D3] bg-[#FFFDF8] p-0 shadow-2xl" showCloseButton={false}>
          <div className="p-6">
            <DialogHeader className="gap-2 text-left">
              <DialogTitle className="text-base text-[#0B1B2B]">确认批量删除？</DialogTitle>
              <DialogDescription className="text-sm leading-6 text-slate-500">
                这会直接删除当前选中的 {selectedIds.length} 个候选及其补全结果。该入口只在浏览器里作为调试操作显示，不会删除补全日志。
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-6 flex-row justify-end gap-3">
              <Button variant="outline" onClick={() => setBatchDeleteDialogOpen(false)}>取消</Button>
              <Button variant="destructive" onClick={handleBatchDelete} disabled={isUpdating}>
                {isUpdating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                确认删除
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={enrichDialogOpen} onOpenChange={setEnrichDialogOpen}>
        <DialogContent className="max-w-md rounded-[28px] border border-[#E7E0D3] bg-[#FFFDF8] p-0 shadow-2xl" showCloseButton={false}>
          <div className="p-6">
            <DialogHeader className="gap-2 text-left">
              <DialogTitle className="text-base text-[#0B1B2B]">确认获取情报？</DialogTitle>
              <DialogDescription className="text-sm leading-6 text-slate-500">
                该操作会立即为当前候选获取公司情报，并覆盖更新现有的情报结果与活跃度判断。
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-6 flex-row justify-end gap-3">
              <Button variant="outline" onClick={() => setEnrichDialogOpen(false)} disabled={isManualEnrichSubmitting}>取消</Button>
              <Button onClick={handleManualEnrich} disabled={isUpdating || isManualEnrichSubmitting}>
                {isManualEnrichSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
                确认获取
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}