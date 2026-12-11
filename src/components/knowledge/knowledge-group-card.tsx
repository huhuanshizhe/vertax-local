"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ExternalLink, FolderOpen, Globe, Layers3, Trash2, TriangleAlert } from "lucide-react";

type GroupStatus = "pending" | "processing" | "ready" | "failed" | "partial_failed";

interface KnowledgeGroupCardProps {
  group: {
    id: string;
    groupType: string;
    title: string;
    status: GroupStatus;
    sourceCount: number;
    failedCount: number;
    readyCount: number;
    processingCount: number;
    duplicateCount?: number;
    rootSourceUri?: string | null;
    metadataJson?: Record<string, unknown> | null;
    representativeMimeType?: string | null;
    createdAt: Date;
  };
  desktopMode?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (groupId: string, nextSelected: boolean) => void;
  onOpenGroup: (groupId: string, failedOnly?: boolean) => void;
  onOpenGroupProgress?: (groupId: string, groupType: string, title: string, rootSourceUri?: string | null) => void;
  onOpenFolder?: (sourceFolderPath: string | null, title: string) => void;
  onDeleteGroup?: (groupId: string) => Promise<void> | void;
}

const STATUS_CONFIG: Record<GroupStatus, { label: string; bg: string; color: string; border: string }> = {
  pending: {
    label: "等待处理",
    bg: "rgba(100,116,139,0.08)",
    color: "#64748B",
    border: "rgba(100,116,139,0.18)",
  },
  processing: {
    label: "处理中",
    bg: "rgba(59,130,246,0.08)",
    color: "#2563EB",
    border: "rgba(59,130,246,0.18)",
  },
  ready: {
    label: "已就绪",
    bg: "rgba(212,175,55,0.08)",
    color: "#B8860B",
    border: "rgba(212,175,55,0.22)",
  },
  failed: {
    label: "失败",
    bg: "rgba(239,68,68,0.08)",
    color: "#DC2626",
    border: "rgba(239,68,68,0.18)",
  },
  partial_failed: {
    label: "部分失败",
    bg: "rgba(249,115,22,0.08)",
    color: "#EA580C",
    border: "rgba(249,115,22,0.2)",
  },
};

function getKindMeta(groupType: string, sourceCount: number) {
  if (groupType === "web_import") {
    return { label: "网站组", icon: Globe, countLabel: `${sourceCount} 网页`, accent: "#8B5CF6" };
  }
  if (groupType === "upload_selection" && sourceCount <= 1) {
    return { label: "单文件", icon: FolderOpen, countLabel: `${sourceCount} 文件`, accent: "#16A34A" };
  }
  if (groupType === "folder_upload") {
    return { label: "文件夹组", icon: Layers3, countLabel: `${sourceCount} 文件`, accent: "#0EA5E9" };
  }
  return { label: "文件组", icon: Layers3, countLabel: `${sourceCount} 文件`, accent: "#16A34A" };
}

export function KnowledgeGroupCard({
  group,
  desktopMode = false,
  selectable = false,
  selected = false,
  onToggleSelect,
  onOpenGroup,
  onOpenGroupProgress,
  onOpenFolder,
  onDeleteGroup,
}: KnowledgeGroupCardProps) {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const statusConfig = STATUS_CONFIG[group.status] ?? STATUS_CONFIG.processing;
  const kindMeta = getKindMeta(group.groupType, group.sourceCount);
  const KindIcon = kindMeta.icon;
  const isWebGroup = group.groupType === "web_import";
  const isFolderGroup = group.groupType === "folder_upload";
  const isFileGroup = group.groupType === "upload_selection";
  // 已就绪不展示；处理中用「实时进度」，失败等用「组内详情」
  const showGroupProgress = group.status !== "ready";
  const groupProgressLabel =
    group.status === "pending" || group.status === "processing" ? "实时进度" : "组内详情";
  const sourceFolderPath = typeof group.metadataJson?.root_source_path === "string" ? group.metadataJson.root_source_path : null;
  const selectionControl = selectable && onToggleSelect ? (
    <label
      className="mt-0.5 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border transition-all"
      style={{
        background: selected ? 'linear-gradient(135deg, #D4AF37 0%, #C89B1D 100%)' : '#FFFDF8',
        borderColor: selected ? '#D4AF37' : 'rgba(148,163,184,0.42)',
        boxShadow: selected ? '0 8px 18px -10px rgba(212,175,55,0.65)' : '0 4px 12px -10px rgba(15,23,42,0.35)',
      }}
      onClick={(event) => event.stopPropagation()}
      title={selected ? '取消选中' : '选中资料组'}
    >
      <input
        type="checkbox"
        className="sr-only"
        checked={selected}
        onChange={(event) => onToggleSelect(group.id, event.target.checked)}
      />
      {selected ? <Check size={15} strokeWidth={3} style={{ color: '#FFFDF8' }} /> : null}
    </label>
  ) : null;

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!isMounted || !showDeleteConfirm) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isMounted, showDeleteConfirm]);

  const handleDelete = async () => {
    if (!onDeleteGroup) return;
    setIsDeleting(true);
    try {
      await onDeleteGroup(group.id);
      setShowDeleteConfirm(false);
    } finally {
      setIsDeleting(false);
    }
  };

  const deleteConfirmModal = isMounted && showDeleteConfirm
    ? createPortal(
      <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" style={{ background: "rgba(11,18,32,0.62)" }}>
        <div className="w-full max-w-md rounded-2xl overflow-hidden" style={{ background: "#FFFCF7", border: "1px solid #E8E0D0", boxShadow: "0 20px 56px -14px rgba(0,0,0,0.45)" }}>
          <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: "1px solid #E8E0D0", background: "#FFF3F2" }}>
            <TriangleAlert size={16} style={{ color: "#EF4444" }} />
            <p className="text-sm font-bold" style={{ color: "#0B1220" }}>确认删除资料组</p>
          </div>
          <div className="px-5 py-4 space-y-2">
            <p className="text-sm" style={{ color: "#475569" }}>你将删除以下资料组：</p>
            <p className="text-sm font-medium break-all" style={{ color: "#0B1220" }}>{group.title}</p>
            <p className="text-xs" style={{ color: "#EF4444" }}>此操作不可恢复，组内所有下属资料也会一起删除。</p>
          </div>
          <div className="px-5 py-3 flex items-center justify-end gap-2" style={{ borderTop: "1px solid #E8E0D0" }}>
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(false)}
              disabled={isDeleting}
              className="px-3 py-1.5 text-xs rounded-lg border border-[#E8E0D0] text-slate-500 hover:bg-[#F7F3E8] transition-colors disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting}
              className="px-3 py-1.5 text-xs rounded-lg font-semibold text-white disabled:opacity-50"
              style={{ background: "linear-gradient(135deg, #EF4444 0%, #DC2626 100%)" }}
            >
              {isDeleting ? "删除中..." : "确认删除"}
            </button>
          </div>
        </div>
      </div>,
      document.body,
    )
    : null;

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenGroup(group.id, false)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onOpenGroup(group.id, false);
          }
        }}
        className="p-4 rounded-xl transition-all cursor-pointer relative flex flex-col"
        style={{ background: "#FFFCF6", border: "1px solid #E7E0D3" }}
        onMouseEnter={(event) => {
          event.currentTarget.style.borderColor = "rgba(212,175,55,0.4)";
          event.currentTarget.style.boxShadow = "0 4px 16px -4px rgba(212,175,55,0.15)";
          event.currentTarget.style.transform = "translateY(-1px)";
        }}
        onMouseLeave={(event) => {
          event.currentTarget.style.borderColor = "#E7E0D3";
          event.currentTarget.style.boxShadow = "";
          event.currentTarget.style.transform = "";
        }}
      >
        <div className="absolute right-3 top-3 z-10">
          <span
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
            style={{
              background: statusConfig.bg,
              color: statusConfig.color,
              border: `1px solid ${statusConfig.border}`,
            }}
          >
            {statusConfig.label}
          </span>
        </div>

        <div className="flex items-start gap-3 mb-3">
          {selectionControl}

          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
            style={{
              background: `${kindMeta.accent}14`,
              border: `1px solid ${kindMeta.accent}2D`,
            }}
          >
            <KindIcon size={20} style={{ color: kindMeta.accent }} />
          </div>

          <div className="flex-1 min-w-0">
            <div className="mb-1 pr-24 flex items-center gap-2 min-w-0">
              <p className="text-sm font-semibold truncate" style={{ color: "#0B1B2B" }} title={group.title}>
                {group.title}
              </p>
              <span
                className="inline-flex items-center shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                style={{ background: "rgba(212,175,55,0.1)", color: kindMeta.accent }}
              >
                {kindMeta.label}
              </span>
            </div>

            <div className="flex items-center gap-2 text-[10px]" style={{ color: "#94A3B8" }}>
              <span>{group.createdAt.toLocaleDateString("zh-CN")}</span>
              <span style={{ color: "#CBD5E1" }}>·</span>
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-medium whitespace-nowrap"
                style={{ background: "rgba(212,175,55,0.08)", color: "#D4AF37" }}
              >
                {kindMeta.countLabel}
              </span>
              {(group.duplicateCount || 0) > 0 ? (
                <>
                  <span style={{ color: "#CBD5E1" }}>·</span>
                  <span style={{ color: "#78716C" }}>{group.duplicateCount} 重复上传</span>
                </>
              ) : null}
              {group.failedCount > 0 ? (
                <>
                  <span style={{ color: "#CBD5E1" }}>·</span>
                  <span style={{ color: "#DC2626" }}>{group.failedCount} 失败</span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex items-center flex-nowrap gap-1.5 pt-3" style={{ borderTop: "1px solid #EDE8DF" }}>
          {isWebGroup && group.rootSourceUri ? (
            <>
              {showGroupProgress ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenGroupProgress?.(group.id, group.groupType, group.title, group.rootSourceUri);
                  }}
                  className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  style={{ background: "rgba(212,175,55,0.08)", color: "#B8860B", border: "1px solid rgba(212,175,55,0.2)" }}
                >
                  <Globe size={11} />
                  {groupProgressLabel}
                </button>
              ) : null}
              <a
                href={group.rootSourceUri}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => event.stopPropagation()}
                className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors whitespace-nowrap"
                style={{ background: "rgba(139,92,246,0.06)", color: "#8B5CF6", border: "1px solid rgba(139,92,246,0.15)" }}
              >
                <ExternalLink size={11} />
                源网站
              </a>
            </>
          ) : isFileGroup || isFolderGroup ? (
            <>
              {showGroupProgress ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenGroupProgress?.(group.id, group.groupType, group.title, group.rootSourceUri);
                  }}
                  className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  style={{ background: "rgba(212,175,55,0.08)", color: "#B8860B", border: "1px solid rgba(212,175,55,0.2)" }}
                >
                  <Globe size={11} />
                  {groupProgressLabel}
                </button>
              ) : null}

              {isFolderGroup && desktopMode ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenFolder?.(sourceFolderPath, group.title);
                  }}
                  className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  style={{ background: "rgba(14,165,233,0.06)", color: "#0EA5E9", border: "1px solid rgba(14,165,233,0.15)" }}
                >
                  <FolderOpen size={11} />
                  源文件夹
                </button>
              ) : null}
            </>
          ) : (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onOpenGroup(group.id, false);
              }}
              className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors whitespace-nowrap"
              style={{ background: "#F0EBD8", color: "#4A5568", border: "1px solid #E7E0D3" }}
            >
              <FolderOpen size={11} />
              查看详情
            </button>
          )}

          {group.failedCount > 0 && isWebGroup ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onOpenGroup(group.id, true);
              }}
              className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors whitespace-nowrap"
              style={{ background: "rgba(239,68,68,0.06)", color: "#EF4444", border: "1px solid rgba(239,68,68,0.15)" }}
            >
              <TriangleAlert size={11} />
              失败 {group.failedCount}
            </button>
          ) : null}

          {onDeleteGroup ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setShowDeleteConfirm(true);
              }}
              className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors ml-auto whitespace-nowrap"
              style={{ background: "rgba(239,68,68,0.06)", color: "#EF4444", border: "1px solid rgba(239,68,68,0.15)" }}
            >
              <Trash2 size={11} />
              删除
            </button>
          ) : null}
        </div>
      </div>
      {deleteConfirmModal}
    </>
  );
}