"use client";

import { useState } from "react";
import { ExternalLink, Grid3X3, List, RefreshCw, X } from "lucide-react";
import { KnowledgeAssetCard } from "./knowledge-asset-card";
import { ContentSearchBar } from "./content-search-bar";
import type { AssetWithProcessingStatus } from "@/types/assets";
import type { AssetProcessingMeta } from "@/types/knowledge";

type DialogStatusFilter = "all" | "unprocessed" | "queued" | "processing" | "ready" | "failed" | "duplicate";

const STATUS_TABS: Array<{ value: DialogStatusFilter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "unprocessed", label: "等待处理" },
  { value: "queued", label: "排队中" },
  { value: "processing", label: "处理中" },
  { value: "ready", label: "已就绪" },
  { value: "failed", label: "失败" },
  { value: "duplicate", label: "重复上传" },
];

const PAGE_SIZE = 12;

function matchesStatus(asset: AssetWithProcessingStatus, filter: DialogStatusFilter) {
  if (filter === "all") return true;
  return asset.processingMeta.processingStatus === filter;
}

function buildAssetSearchText(asset: AssetWithProcessingStatus) {
  return [
    asset.originalName,
    asset.title || "",
    String(asset.metadata?.sourceUrl || ""),
    String(asset.processingMeta.processingError || ""),
  ].join(" ").toLowerCase();
}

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

interface KnowledgeGroupItemsDialogProps {
  open: boolean;
  loading: boolean;
  desktopMode?: boolean;
  title: string;
  subtitle?: string;
  sourceCount: number;
  failedCount: number;
  rootSourceUri?: string | null;
  assets: AssetWithProcessingStatus[];
  failedOnly?: boolean;
  onClose: () => void;
  onRefresh?: () => void;
  onViewChunks: (assetId: string, assetName: string) => void;
  onViewEvidences?: (assetId: string, assetName: string) => void;
  onProcessingUpdate?: () => void;
  onProcessAsset?: (assetId: string) => Promise<AssetProcessingMeta>;
  onViewSummary?: (assetId: string, assetName: string) => void;
  onViewSourceFile?: (assetId: string) => void;
  onViewSourceFolder?: (assetId: string) => void;
  onDeleteAsset?: (assetId: string) => Promise<void> | void;
  selectedAssetIds?: string[];
  onToggleAssetSelect?: (assetId: string, nextSelected: boolean) => void;
  onSelectAllFiltered?: (assetIds: string[], nextSelected: boolean) => void;
  onBatchDeleteSelected?: (assetIds: string[]) => Promise<void> | void;
  isBatchDeleting?: boolean;
}

export function KnowledgeGroupItemsDialog({
  open,
  loading,
  desktopMode = false,
  title,
  subtitle,
  sourceCount,
  failedCount,
  rootSourceUri,
  assets,
  failedOnly = false,
  onClose,
  onRefresh,
  onViewChunks,
  onViewEvidences,
  onProcessingUpdate,
  onProcessAsset,
  onViewSummary,
  onViewSourceFile,
  onViewSourceFolder,
  onDeleteAsset,
  selectedAssetIds = [],
  onToggleAssetSelect,
  onSelectAllFiltered,
  onBatchDeleteSelected,
  isBatchDeleting = false,
}: KnowledgeGroupItemsDialogProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<DialogStatusFilter>(failedOnly ? "failed" : "all");
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const baseAssets = failedOnly
    ? assets.filter((asset) => asset.processingMeta.processingStatus === "failed")
    : assets;
  const searchedAssets = search
    ? baseAssets.filter((asset) => buildAssetSearchText(asset).includes(search.toLowerCase()))
    : baseAssets;
  const filteredAssets = searchedAssets.filter((asset) => matchesStatus(asset, statusFilter));
  const totalPages = Math.max(1, Math.ceil(filteredAssets.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedAssets = filteredAssets.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pageItems = buildPageItems(safePage, totalPages);
  const hasPagination = totalPages > 1;
  const selectedAssetIdSet = new Set(selectedAssetIds);
  const selectableFilteredIds = filteredAssets.map((asset) => asset.id);
  const selectedFilteredCount = selectableFilteredIds.filter((assetId) => selectedAssetIdSet.has(assetId)).length;
  const allFilteredSelected = selectableFilteredIds.length > 0 && selectedFilteredCount === selectableFilteredIds.length;

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(11,18,32,0.6)" }}>
      <div className="w-full max-w-6xl h-[85vh] rounded-2xl overflow-hidden flex flex-col" style={{ background: "#FFFCF6", border: "1px solid #E7E0D3" }}>
        <div className="px-5 py-4 flex items-start justify-between gap-4" style={{ borderBottom: "1px solid #E7E0D3" }}>
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h3 className="text-sm font-semibold truncate" style={{ color: "#0B1B2B" }}>{title}</h3>
              <span className="text-[10px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap" style={{ background: "rgba(212,175,55,0.08)", color: "#B8860B" }}>
                全部 {sourceCount} 个源
              </span>
              {failedCount > 0 ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap" style={{ background: "rgba(239,68,68,0.08)", color: "#DC2626" }}>
                  {failedCount} 个失败
                </span>
              ) : null}
            </div>
            {subtitle ? <p className="text-xs" style={{ color: "#64748B" }}>{subtitle}</p> : null}
            {rootSourceUri ? (
              <a
                href={rootSourceUri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium"
                style={{ color: "#8B5CF6" }}
              >
                <ExternalLink size={12} />
                源网站
              </a>
            ) : null}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button type="button" aria-label="关闭" className="text-xs" onClick={onClose} style={{ color: "#718096" }}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="px-5 py-3 flex flex-wrap items-center gap-3" style={{ borderBottom: "1px solid #E8E0D0", background: "#F7F3E8" }}>
          <div className="w-full sm:w-64 sm:max-w-full">
            <ContentSearchBar onSearch={(query) => { setSearch(query); setPage(1); }} placeholder="搜索文件名..." debounceMs={300} />
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-0.5 rounded-xl p-1" style={{ background: "#E8E0D0" }}>
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value}
                onClick={() => {
                  setStatusFilter(tab.value);
                  setPage(1);
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap"
                style={
                  statusFilter === tab.value
                    ? {
                        background: "#0B1220",
                        color: "#D4AF37",
                        boxShadow: "0 1px 4px rgba(0,0,0,0.2)",
                      }
                    : { color: "#4A5568" }
                }
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="ml-auto flex w-full items-center justify-end gap-1 sm:w-auto sm:max-w-full">
            {onSelectAllFiltered ? (
              <button
                type="button"
                onClick={() => onSelectAllFiltered(selectableFilteredIds, !allFilteredSelected)}
                className="px-3 py-1.5 text-xs rounded-lg transition-colors"
                style={{ border: '1px solid #E8E0D0', color: '#4A5568', background: '#FFFCF7' }}
              >
                {allFilteredSelected ? '取消全选' : '全选'}
              </button>
            ) : null}
            {onBatchDeleteSelected ? (
              <button
                type="button"
                onClick={() => onBatchDeleteSelected(selectedAssetIds)}
                disabled={selectedAssetIds.length === 0 || isBatchDeleting}
                className="px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-50"
                style={{ border: '1px solid rgba(239,68,68,0.2)', color: '#EF4444', background: 'rgba(239,68,68,0.06)' }}
              >
                {isBatchDeleting ? '删除中...' : `批量删除${selectedAssetIds.length > 0 ? ` (${selectedAssetIds.length})` : ''}`}
              </button>
            ) : null}
            <span className="text-xs mr-2 whitespace-nowrap" style={{ color: "#718096" }}>全部 {sourceCount} 个源</span>
            <button
              onClick={() => setViewMode("grid")}
              className="p-1.5 rounded-lg transition-colors"
              style={viewMode === "grid"
                ? { background: "#0B1220", color: "#D4AF37" }
                : { color: "#718096" }}
              title="宫格"
            >
              <Grid3X3 size={15} />
            </button>
            <button
              onClick={() => setViewMode("list")}
              className="p-1.5 rounded-lg transition-colors"
              style={viewMode === "list"
                ? { background: "#0B1220", color: "#D4AF37" }
                : { color: "#718096" }}
              title="列表"
            >
              <List size={15} />
            </button>
            <button
              type="button"
              onClick={onRefresh}
              className="p-1.5 rounded-lg transition-colors"
              style={{ color: "#718096" }}
              title="刷新"
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </div>

        <div className="p-5 flex-1 min-h-0 overflow-y-auto" style={{ minHeight: 0 }}>
          {loading ? (
            <div className="py-16 text-center text-sm" style={{ color: "#718096" }}>加载中...</div>
          ) : filteredAssets.length === 0 ? (
            <div className="h-full min-h-[260px] flex items-center justify-center text-sm" style={{ color: "#718096" }}>
              {failedOnly && statusFilter === "failed" && !search ? "暂无失败的下属资料" : "没有找到匹配的下属资料"}
            </div>
          ) : (
            <div className={viewMode === "grid" ? "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" : "space-y-2"}>
              {pagedAssets.map((asset) => (
                <KnowledgeAssetCard
                  key={asset.id}
                  asset={asset}
                  desktopMode={desktopMode}
                  selectable={Boolean(onToggleAssetSelect)}
                  selected={selectedAssetIdSet.has(asset.id)}
                  onToggleSelect={onToggleAssetSelect}
                  onViewChunks={onViewChunks}
                  onViewEvidences={onViewEvidences}
                  onProcessingUpdate={onProcessingUpdate}
                  onProcessAsset={onProcessAsset}
                  onViewSummary={onViewSummary}
                  onViewSourceFile={onViewSourceFile}
                  onViewSourceFolder={onViewSourceFolder}
                  onDeleteAsset={onDeleteAsset}
                />
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 min-h-[72px]" style={{ borderTop: "1px solid #E8E0D0", background: "#FFF9EF" }}>
          <div className="text-xs" style={{ color: "#718096" }}>
            共 {filteredAssets.length} 条，当前第 {safePage} / {totalPages} 页
          </div>

          {hasPagination ? (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={() => setPage(1)}
                disabled={safePage <= 1}
                className="px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-30"
                style={{ border: "1px solid #E8E0D0", color: "#4A5568", background: "#FFFCF7" }}
              >
                首页
              </button>
              <button
                onClick={() => setPage((currentPage) => Math.max(1, currentPage - 1))}
                disabled={safePage <= 1}
                className="px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-30"
                style={{ border: "1px solid #E8E0D0", color: "#4A5568", background: "#FFFCF7" }}
              >
                上一页
              </button>

              {pageItems.map((item, index) => (
                item === "ellipsis" ? (
                  <span key={`ellipsis-${index}`} className="px-2 py-1 text-xs" style={{ color: "#A0AEC0" }}>
                    ...
                  </span>
                ) : (
                  <button
                    key={item}
                    onClick={() => setPage(item)}
                    className="min-w-9 px-3 py-1.5 text-xs rounded-lg transition-colors"
                    style={item === safePage
                      ? { background: "#0B1220", color: "#D4AF37", boxShadow: "0 2px 8px rgba(11,18,32,0.15)" }
                      : { border: "1px solid #E8E0D0", color: "#4A5568", background: "#FFFCF7" }}
                  >
                    {item}
                  </button>
                )
              ))}

              <button
                onClick={() => setPage((currentPage) => Math.min(totalPages, currentPage + 1))}
                disabled={safePage >= totalPages}
                className="px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-30"
                style={{ border: "1px solid #E8E0D0", color: "#4A5568", background: "#FFFCF7" }}
              >
                下一页
              </button>
              <button
                onClick={() => setPage(totalPages)}
                disabled={safePage >= totalPages}
                className="px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-30"
                style={{ border: "1px solid #E8E0D0", color: "#4A5568", background: "#FFFCF7" }}
              >
                末页
              </button>
            </div>
          ) : (
            <div className="h-8" />
          )}
        </div>
      </div>
    </div>
  );
}