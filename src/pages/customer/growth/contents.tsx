"use client";

import { Link, useNavigate } from "react-router-dom";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Edit,
  Eye,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { AiLoadingOverlay } from "@/components/growth/ai-loading-overlay";
import { ContentCreateDialog } from "@/components/growth/content-create-dialog";
import { ContentPreviewDialog } from "@/components/growth/content-editor/content-preview-dialog";
import { GrowthPageHeader } from "@/components/growth/growth-page-header";
import { ContentSearchBar } from "@/components/knowledge/content-search-bar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { buildPageItems } from "@/lib/growth/pagination";
import {
  bulkDeleteGrowthContents,
  deleteGrowthContent,
  generateContentFromPlan,
  getGrowthContentStats,
  listContentPlans,
  listGrowthContents,
  type ContentPlan,
  type GrowthContent,
  type GrowthContentStatsPayload,
} from "@/lib/growth/python-client";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

const STATUS_OPTIONS = [
  { value: "all", label: "全部" },
  { value: "draft", label: "草稿" },
  { value: "ready", label: "就绪" },
  { value: "published", label: "已发布" },
] as const;

const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  draft: { label: "草稿", className: "bg-slate-100 text-slate-700" },
  ready: { label: "就绪", className: "bg-blue-100 text-blue-800" },
  published: { label: "已发布", className: "bg-emerald-100 text-emerald-800" },
};

export default function GrowthContentsPage() {
  const navigate = useNavigate();
  const [contents, setContents] = useState<GrowthContent[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<GrowthContentStatsPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_OPTIONS)[number]["value"]>("all");
  const [searchKeyword, setSearchKeyword] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [readyPlans, setReadyPlans] = useState<ContentPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);

  const [previewItem, setPreviewItem] = useState<GrowthContent | null>(null);

  const hasActiveFilters = Boolean(searchKeyword) || statusFilter !== "all";
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageItems = useMemo(() => buildPageItems(page, totalPages), [page, totalPages]);
  const allOnPageSelected = contents.length > 0 && contents.every((item) => selectedIds.includes(item.id));

  const loadStats = useCallback(async () => {
    try {
      const data = await getGrowthContentStats();
      setStats(data);
    } catch {
      setStats(null);
    }
  }, []);

  const loadContents = useCallback(
    async (refreshOnly = false) => {
      if (refreshOnly) setIsRefreshing(true);
      else setIsLoading(true);
      try {
        const data = await listGrowthContents({
          status: statusFilter === "all" ? undefined : statusFilter,
          search: searchKeyword.trim() || undefined,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
          sort: "created_at",
        });
        setContents(data.items);
        setTotal(data.total);
        setSelectedIds((current) => current.filter((id) => data.items.some((item) => item.id === id)));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "加载内容库失败");
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [page, searchKeyword, statusFilter]
  );

  const loadReadyPlans = useCallback(async () => {
    try {
      const data = await listContentPlans({ status: "ready" });
      setReadyPlans(data.items);
      if (data.items[0] && !selectedPlanId) {
        setSelectedPlanId(data.items[0].id);
      }
    } catch {
      setReadyPlans([]);
    }
  }, [selectedPlanId]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  useEffect(() => {
    void loadContents();
  }, [loadContents]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, searchKeyword]);

  function handleClearFilters() {
    setSearchKeyword("");
    setStatusFilter("all");
    setPage(1);
  }

  function handleToggleSelection(id: string, checked: boolean) {
    setSelectedIds((current) => {
      if (checked) return current.includes(id) ? current : [...current, id];
      return current.filter((item) => item !== id);
    });
  }

  function handleSelectAllOnPage(checked: boolean) {
    setSelectedIds((current) => {
      if (checked) {
        const next = new Set(current);
        contents.forEach((item) => next.add(item.id));
        return Array.from(next);
      }
      const pageIds = new Set(contents.map((item) => item.id));
      return current.filter((id) => !pageIds.has(id));
    });
  }

  function clearSelection() {
    setSelectedIds([]);
  }

  async function openCreateDialog() {
    await loadReadyPlans();
    setDialogOpen(true);
  }

  async function handleStartCreate() {
    if (!selectedPlanId) {
      toast.error("请选择一个内容规划");
      return;
    }
    setIsGenerating(true);
    try {
      const created = await generateContentFromPlan(selectedPlanId);
      toast.success("内容已生成");
      setDialogOpen(false);
      await loadStats();
      navigate(`/customer/growth/contents/${created.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "生成失败");
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleDelete() {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      await deleteGrowthContent(deleteTargetId);
      toast.success("已删除");
      setSelectedIds((current) => current.filter((id) => id !== deleteTargetId));
      setDeleteTargetId(null);
      await Promise.all([loadContents(true), loadStats()]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    } finally {
      setIsDeleting(false);
    }
  }

  const deleteTarget = deleteTargetId ? contents.find((item) => item.id === deleteTargetId) : null;

  async function handleBulkDelete() {
    if (selectedIds.length === 0) return;
    setIsBulkDeleting(true);
    try {
      await bulkDeleteGrowthContents(selectedIds);
      toast.success(`已删除 ${selectedIds.length} 条内容`);
      clearSelection();
      setBulkDeleteOpen(false);
      await Promise.all([loadContents(true), loadStats()]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "批量删除失败");
    } finally {
      setIsBulkDeleting(false);
    }
  }

  const statusCounts = useMemo(() => {
    if (!stats) return { all: total, draft: 0, ready: 0, published: 0 };
    return {
      all: stats.total,
      draft: stats.draft,
      ready: stats.ready,
      published: stats.published,
    };
  }, [stats, total]);

  return (
    <div className="space-y-5">
      {isGenerating ? <AiLoadingOverlay message="AI正在生成内容" /> : null}

      <GrowthPageHeader
        layer="执行层"
        title="内容库"
        description="沉淀可发布的成品资产：正文、SEO 元数据与 GEO摘要，一站完成润色。"
        icon={FileText}
        actions={
          <Button
            className="bg-[#0B1B2B] text-white hover:bg-[#132A40]"
            onClick={() => void openCreateDialog()}
            disabled={isGenerating}
          >
            <Plus className="mr-2 h-4 w-4" />
            新建内容
          </Button>
        }
      />

      <div className="rounded-[30px] border border-[#E8E0D0] bg-white/90 p-5 shadow-[0_20px_40px_-28px_rgba(11,27,43,0.35)]">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="w-full xl:w-[320px] xl:min-w-[320px]">
            <ContentSearchBar
              placeholder="搜索内容标题…"
              debounceMs={400}
              initialValue={searchKeyword}
              onSearch={setSearchKeyword}
            />
          </div>
          <div className="flex-1 overflow-x-auto pb-1 xl:pb-0">
            <div className="flex flex-wrap gap-2">
              {STATUS_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setStatusFilter(option.value)}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                    statusFilter === option.value
                      ? "border-[#0B1220] bg-[#0B1220] text-[#D4AF37]"
                      : "border-[#E8E0D0] bg-white text-slate-600 hover:bg-[#FFFCF7]"
                  )}
                >
                  {option.label}
                  <span className={statusFilter === option.value ? "text-[#F5E6B8]/80" : "text-slate-400"}>
                    {statusCounts[option.value]}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="ml-auto flex w-full flex-wrap items-center justify-end gap-2 xl:w-auto">
            {hasActiveFilters ? (
              <Button variant="ghost" size="sm" onClick={handleClearFilters}>
                清除筛选
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => handleSelectAllOnPage(!allOnPageSelected)}>
              {allOnPageSelected ? "取消全选" : "全选本页"}
            </Button>
            <span className="text-xs text-slate-500">
              已选 <strong className="text-[#0B1B2B]">{selectedIds.length}</strong> 项 · 共 {total} 条
            </span>
            <Button variant="outline" size="icon" onClick={() => void loadContents(true)} disabled={isRefreshing}>
              <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin")} />
            </Button>
          </div>
        </div>

        {selectedIds.length > 0 ? (
          <div className="mt-4 flex flex-col gap-3 rounded-[24px] border border-[#E8E0D0] bg-[#FCFAF7] px-4 py-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="text-sm text-slate-600">已选 {selectedIds.length} 项，可批量删除。</div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                className="border-red-200 text-red-700 hover:bg-red-50"
                onClick={() => setBulkDeleteOpen(true)}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                批量删除
              </Button>
              <Button variant="ghost" onClick={clearSelection}>
                取消
              </Button>
            </div>
          </div>
        ) : null}

        <div className="relative mt-5">
          {isRefreshing ? (
            <div className="absolute inset-0 z-10 flex items-start justify-center rounded-2xl bg-white/60 pt-16 backdrop-blur-[1px]">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#E8E0D0] bg-white px-4 py-2 text-sm text-slate-600 shadow-sm">
                <Loader2 className="h-4 w-4 animate-spin" />
                列表刷新中
              </span>
            </div>
          ) : null}

          {isLoading ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              加载中…
            </div>
          ) : contents.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#D4C4A8] bg-[#FFFCF7] p-12 text-center">
              <p className="text-base font-medium text-[#0B1B2B]">内容库还是空的</p>
              <p className="mt-2 text-sm text-slate-500">从「内容规划」选择就绪规划，一键 AI 生成全文。</p>
              <Button className="mt-4 bg-[#0B1B2B] text-white hover:bg-[#132A40]" onClick={() => void openCreateDialog()}>
                <Plus className="mr-2 h-4 w-4" />
                新建内容
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {contents.map((item) => {
                const statusConf = STATUS_CONFIG[item.status] || STATUS_CONFIG.draft;
                const isSelected = selectedIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "rounded-2xl border p-4 transition-colors",
                      isSelected ? "border-[#D4AF37]/30 bg-[#FFFDF8]" : "border-[#EDE4D4] bg-[#FFFCF7] hover:bg-white"
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 gap-3">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) => handleToggleSelection(item.id, checked === true)}
                          onClick={(event) => event.stopPropagation()}
                          className="mt-1"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/customer/growth/contents/${item.id}`}
                              className="font-medium text-[#0B1B2B] hover:text-[#9A7B2E]"
                            >
                              {item.title}
                            </Link>
                            <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium", statusConf.className)}>
                              {statusConf.label}
                            </span>
                            {item.generated_by === "ai" ? (
                              <span className="rounded-full bg-[#FBF6EC] px-2 py-0.5 text-[10px] font-medium text-[#9A7B2E]">
                                AI
                              </span>
                            ) : null}
                          </div>
                          {item.excerpt ? (
                            <p className="mt-1 line-clamp-2 text-sm text-slate-600">{item.excerpt}</p>
                          ) : null}
                          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                            {item.plan_title ? <span>规划：{item.plan_title}</span> : null}
                            {item.slug ? <span className="truncate">/{item.slug}</span> : null}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" asChild>
                          <Link to={`/customer/growth/contents/${item.id}`}>
                            <Edit className="mr-2 h-4 w-4" />
                            编辑
                          </Link>
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setPreviewItem(item)}>
                          <Eye className="mr-2 h-4 w-4" />
                          预览
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => setDeleteTargetId(item.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    <div className="mt-3 flex items-end justify-between gap-3 pl-7 text-xs text-muted-foreground">
                      <span>更新于 {new Date(item.updated_at).toLocaleString("zh-CN")}</span>
                      <span className="shrink-0 text-right">
                        创建于 {new Date(item.created_at).toLocaleString("zh-CN")}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {totalPages > 1 ? (
          <div className="mt-5 flex items-center justify-center gap-1">
            <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            {pageItems.map((item, index) =>
              item === "ellipsis" ? (
                <span key={`ellipsis-${index}`} className="px-2 text-sm text-slate-400">
                  …
                </span>
              ) : (
                <Button
                  key={item}
                  variant={page === item ? "default" : "outline"}
                  size="sm"
                  className={page === item ? "bg-[#0B1B2B] text-white hover:bg-[#132A40]" : ""}
                  onClick={() => setPage(item)}
                >
                  {item}
                </Button>
              )
            )}
            <Button variant="outline" size="icon" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        ) : null}
      </div>

      <ContentCreateDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        readyPlans={readyPlans}
        selectedPlanId={selectedPlanId}
        onPlanChange={setSelectedPlanId}
        isGenerating={isGenerating}
        onStart={() => void handleStartCreate()}
      />

      <ContentPreviewDialog
        open={Boolean(previewItem)}
        onOpenChange={(open) => {
          if (!open) setPreviewItem(null);
        }}
        title={previewItem?.title || ""}
        body={previewItem?.content || ""}
        metaTitle={previewItem?.meta_title}
        metaDescription={previewItem?.meta_description}
        excerpt={previewItem?.excerpt}
      />

      <Dialog open={Boolean(deleteTargetId)} onOpenChange={(open) => !open && setDeleteTargetId(null)}>
        <DialogContent className="text-[#0B1B2B]">
          <DialogHeader>
            <DialogTitle className="text-[#0B1B2B]">确认删除</DialogTitle>
            <DialogDescription>
              确定删除「{deleteTarget?.title || "此内容"}」？删除后不可恢复。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              className="border-[#E8E0D0] text-[#0B1B2B] hover:bg-[#FBF6EC] hover:text-[#0B1B2B]"
              onClick={() => setDeleteTargetId(null)}
            >
              取消
            </Button>
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={isDeleting}>
              {isDeleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <DialogContent className="text-[#0B1B2B]">
          <DialogHeader>
            <DialogTitle className="text-[#0B1B2B]">确认批量删除</DialogTitle>
            <DialogDescription>将软删除已选的 {selectedIds.length} 条内容，此操作不可撤销。</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              className="border-[#E8E0D0] text-[#0B1B2B] hover:bg-[#FBF6EC] hover:text-[#0B1B2B]"
              onClick={() => setBulkDeleteOpen(false)}
            >
              取消
            </Button>
            <Button variant="destructive" onClick={() => void handleBulkDelete()} disabled={isBulkDeleting}>
              {isBulkDeleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
