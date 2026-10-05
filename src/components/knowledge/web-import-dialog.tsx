"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import {
  Globe, X, ArrowRight, Loader2, CheckCircle2,
  AlertCircle, RefreshCcw,
} from "lucide-react";
import { fetchPythonApi } from '@/lib/knowledge/python-client';

interface PollStatus {
  id: string;
  batchId: string;
  groupId: string;
  status: "pending" | "processing" | "ready" | "failed" | "partial_failed";
  totalPages: number;
  processedPages: number;
  queuedPages: number;
  processingPages: number;
  readyPages: number;
  failedPages: number;
  duplicatePages: number;
  progress: number;
  createdAt: string;
  updatedAt: string;
  metadata?: Record<string, unknown> | null;
}

interface RawPollStatus {
  id: string;
  batch_id: string;
  group_id: string;
  status: "pending" | "processing" | "ready" | "failed" | "partial_failed";
  total_pages: number;
  processed_pages: number;
  queued_pages?: number;
  processing_pages?: number;
  ready_pages?: number;
  failed_pages?: number;
  duplicate_pages?: number;
  progress: number;
  created_at: string;
  updated_at: string;
  metadata?: Record<string, unknown> | null;
}

function normalizePollStatus(input: RawPollStatus): PollStatus {
  return {
    id: input.id,
    batchId: input.batch_id,
    groupId: input.group_id,
    status: input.status,
    totalPages: input.total_pages,
    processedPages: input.processed_pages,
    queuedPages: input.queued_pages || 0,
    processingPages: input.processing_pages || 0,
    readyPages: input.ready_pages || 0,
    failedPages: input.failed_pages || 0,
    duplicatePages: input.duplicate_pages || 0,
    progress: input.progress,
    createdAt: input.created_at,
    updatedAt: input.updated_at,
    metadata: input.metadata ?? null,
  };
}

async function fetchWebImportStatus(groupId: string, taskId?: string | null): Promise<PollStatus | null> {
  const query = groupId
    ? `/api/kb/web-import?groupId=${groupId}`
    : taskId
      ? `/api/kb/web-import?taskId=${taskId}`
      : null;

  if (!query) {
    return null;
  }

  const res = await fetchPythonApi(query, {
    headers: { "Content-Type": "application/json" },
  });

  if (!res.ok) {
    return null;
  }

  const data = await res.json() as RawPollStatus;
  return normalizePollStatus(data);
}

interface StartWebImportResponse {
  task_id?: string | null;
  group_id: string;
  batch_id?: string | null;
  discovered_pages?: number;
  duplicate?: boolean;
  error?: string;
}

interface WebImportDialogProps {
  open: boolean;
  onClose: () => void;
  onComplete?: () => void;
  initialGroupId?: string | null;
  initialUrl?: string | null;
  initialGroupType?: string | null;
  initialTitle?: string | null;
}

function getGroupCopy(groupType?: string | null) {
  if (groupType === "folder_upload") {
    return {
      title: "文件夹组进度",
      itemLabel: "文件",
      progressLabel: "处理进度",
      processingTitle: "后台处理中...",
      completeTitle: "处理完成",
      failedTitle: "处理失败",
      partialFailedTitle: "部分处理失败",
      duplicateNote: "该文件夹组已存在，本次打开的是已有组状态。",
      completeNote: (status: PollStatus) => `已处理 ${status.readyPages} 个文件。`,
      partialFailedNote: (status: PollStatus) => `共 ${status.totalPages} 个文件，成功 ${status.readyPages} 个，失败 ${status.failedPages} 个。`,
      failedNote: "文件夹组处理失败，请检查解析日志。",
    };
  }
  if (groupType === "upload_selection") {
    return {
      title: "文件组进度",
      itemLabel: "文件",
      progressLabel: "处理进度",
      processingTitle: "后台处理中...",
      completeTitle: "处理完成",
      failedTitle: "处理失败",
      partialFailedTitle: "部分处理失败",
      duplicateNote: "该文件组已存在，本次打开的是已有组状态。",
      completeNote: (status: PollStatus) => `已处理 ${status.readyPages} 个文件。`,
      partialFailedNote: (status: PollStatus) => `共 ${status.totalPages} 个文件，成功 ${status.readyPages} 个，失败 ${status.failedPages} 个。`,
      failedNote: "文件组处理失败，请检查解析日志。",
    };
  }
  return {
    title: "网站智采",
    itemLabel: "网页源",
    progressLabel: "Progress",
    processingTitle: "后台采集中...",
    completeTitle: "采集完成",
    failedTitle: "采集失败",
    partialFailedTitle: "部分采集失败",
    duplicateNote: "该网站已存在对应资料组，本次打开的是已有组状态。",
    completeNote: (status: PollStatus) => `已导入 ${status.readyPages} 个网页源到资料库。`,
    partialFailedNote: (status: PollStatus) => `共 ${status.totalPages} 个网页源，成功 ${status.readyPages} 个，失败 ${status.failedPages} 个。`,
    failedNote: "网站智采失败，请检查上游抓取或解析日志。",
  };
}

export function WebImportDialog({ open, onClose, initialGroupId = null, initialUrl = null, initialGroupType = null, initialTitle = null }: WebImportDialogProps) {
  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState("");
  const [maxPages, setMaxPages] = useState(500);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [groupType, setGroupType] = useState<string | null>(initialGroupType);
  const [status, setStatus] = useState<PollStatus | null>(null);
  const [error, setError] = useState("");
  const [isPolling, setIsPolling] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [wasDuplicate, setWasDuplicate] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const copy = getGroupCopy(groupType);

  const reset = useCallback(() => {
    setUrl("");
    setMaxPages(500);
    setTaskId(null);
    setGroupId(null);
    setGroupType(initialGroupType);
    setStatus(null);
    setError("");
    setIsPolling(false);
    setIsSubmitting(false);
    setWasDuplicate(false);
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, [initialGroupType]);

  useEffect(() => {
    if (!open) return;
    setGroupType(initialGroupType);
  }, [initialGroupType, open]);

  const handleClose = () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    reset();
    onClose();
  };

  const refreshCurrentStatus = useCallback(async () => {
    if (!groupId && !taskId) {
      return;
    }

    try {
      setIsManualRefreshing(true);
      const latestStatus = await fetchWebImportStatus(groupId || "", taskId);
      if (latestStatus) {
        setStatus(latestStatus);
      }
    } catch (err) {
      console.error("[manual refresh] Error:", err);
    } finally {
      window.setTimeout(() => setIsManualRefreshing(false), 450);
    }
  }, [groupId, taskId]);

  useEffect(() => {
    if (!open || !initialGroupId || groupId) {
      return;
    }

    let cancelled = false;

    const loadExistingGroupStatus = async () => {
      const latestStatus = await fetchWebImportStatus(initialGroupId, null);
      if (cancelled || !latestStatus) {
        return;
      }

      setGroupId(initialGroupId);
      setGroupType(initialGroupType || latestStatus.metadata?.source_mode?.toString() || null);
      setTaskId(latestStatus.id || null);
      setStatus(latestStatus);
      setUrl(initialUrl || "");
      setWasDuplicate(false);
      setIsPolling(latestStatus.status === "pending" || latestStatus.status === "processing");
    };

    void loadExistingGroupStatus();

    return () => {
      cancelled = true;
    };
  }, [groupId, initialGroupId, initialGroupType, initialUrl, open]);

  // Polling effect
  useEffect(() => {
    if ((!groupId && !taskId) || !isPolling) return;

    const pollInterval = setInterval(async () => {
      try {
        const query = groupId
          ? `/api/kb/web-import?groupId=${groupId}`
          : `/api/kb/web-import?taskId=${taskId}`;
        const res = await fetchPythonApi(query, {
          headers: { "Content-Type": "application/json" },
        });

        if (!res.ok) {
          throw new Error("Failed to fetch status");
        }

        const data = await res.json() as RawPollStatus;
        setStatus(normalizePollStatus(data));

        if (data.status === "ready" || data.status === "failed" || data.status === "partial_failed") {
          setIsPolling(false);
          clearInterval(pollInterval);
        }
      } catch (err) {
        console.error("[polling] Error:", err);
        setError("Failed to fetch progress");
        setIsPolling(false);
      }
    }, 3000); // Poll every 3 seconds

    return () => clearInterval(pollInterval);
  }, [groupId, isPolling, taskId]);

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setError("");

    // URL validation
    try {
      new URL(url.startsWith("http") ? url : `https://${url}`);
    } catch {
      setUrlError("Invalid URL format. Please enter a valid URL.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetchPythonApi("/api/kb/web-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, max_pages: maxPages }),
      });

      const data = await res.json() as StartWebImportResponse;

      if (!res.ok) {
        throw new Error(data.error || "Failed to start crawl task");
      }

      setWasDuplicate(Boolean(data.duplicate));
      setTaskId(data.task_id || null);
      setGroupId(data.group_id);
      setGroupType("web_import");

      const liveStatus = await fetchWebImportStatus(data.group_id, data.task_id || null);
      setStatus(liveStatus || {
        id: data.group_id,
        batchId: data.batch_id || "",
        groupId: data.group_id,
        status: "pending",
        totalPages: Math.max(1, data.discovered_pages || 0),
        processedPages: 0,
        queuedPages: 0,
        processingPages: 0,
        readyPages: 0,
        failedPages: 0,
        duplicatePages: 0,
        progress: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        metadata: null,
      });
      setIsPolling(true);
    } catch (err) {
      console.error("[web-import] Error:", err);
      setError(err instanceof Error ? err.message : "Failed to start crawl task");
    } finally {
      setIsSubmitting(false);
    }
  };

  const progress = status?.progress || 0;
  const isComplete = status?.status === "ready";
  const isPartialFailed = status?.status === "partial_failed";
  const isFailed = status?.status === "failed";
  const showInputPhase = !groupId && groupType !== "upload_selection" && groupType !== "folder_upload";

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div
        className="relative w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden"
        style={{
          background: "linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 100%)",
          border: "1px solid rgba(212, 175, 55, 0.2)",
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-white/10">
          <div className="flex items-center gap-3">
            <Globe className="w-6 h-6" style={{ color: "#D4AF37" }} />
            <h2 className="text-xl font-semibold" style={{ color: "#FFFFFF" }}>
              {copy.title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={handleClose}
            className="p-2 rounded-lg hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" style={{ color: "#FFFFFF" }} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-6">
          {/* === INPUT PHASE === */}
          {showInputPhase && (
            <>
              {/* URL Input */}
              <div>
                <label
                  className="block text-xs font-medium mb-2"
                  style={{ color: "rgba(255,255,255,0.5)" }}
                >
                  目标网站 URL
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={url}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      setUrlError("");
                    }}
                    placeholder="https://example.com"
                    className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder-white/30 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
                    onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
                  />
                  {urlError && (
                    <p className="text-xs mt-1" style={{ color: "#ef4444" }}>{urlError}</p>
                  )}
                </div>
              </div>

              {/* Max Pages Slider */}
              <div>
                <label
                  className="block text-xs font-medium mb-2"
                  style={{ color: "rgba(255,255,255,0.5)" }}
                >
                  最大采集页面数
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={5}
                    max={1000}
                    step={50}
                    value={maxPages}
                    onChange={(e) => setMaxPages(Number(e.target.value))}
                    className="flex-1 accent-[#D4AF37]"
                  />
                  <span
                    className="text-sm font-mono w-16 text-right"
                    style={{ color: "#D4AF37" }}
                  >
                    {maxPages}
                  </span>
                </div>
                <p className="text-xs mt-2" style={{ color: "rgba(255,255,255,0.4)" }}>
                  建议值：企业官网 200-500，大型网站 500-1000
                </p>
              </div>

              <p className="text-xs leading-relaxed" style={{ color: "rgba(255,255,255,0.3)" }}>
                系统将自动发现网站页面（优先通过 sitemap.xml，否则链接爬取），提取文本内容并导入知识库。
              </p>

              {/* Submit Button */}
              <button
                onClick={handleSubmit}
                disabled={!url.trim() || isSubmitting}
                className="w-full py-4 rounded-xl font-medium flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  background: "linear-gradient(135deg, #D4AF37 0%, #B8941F 100%)",
                  color: "#000000",
                }}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    正在启动采集…
                  </>
                ) : (
                  <>
                    开始采集
                    <ArrowRight className="w-5 h-5" />
                  </>
                )}
              </button>
            </>
          )}

          {/* === PROCESSING / POLLING PHASE === */}
          {groupId && status && (
            <div className="space-y-4">
              {/* Status Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {isComplete ? (
                    <CheckCircle2 className="w-8 h-8" style={{ color: "#22c55e" }} />
                  ) : isPartialFailed ? (
                    <AlertCircle className="w-8 h-8" style={{ color: "#f59e0b" }} />
                  ) : isFailed ? (
                    <AlertCircle className="w-8 h-8" style={{ color: "#ef4444" }} />
                  ) : (
                    <Loader2 className="w-8 h-8 animate-spin" style={{ color: "#D4AF37" }} />
                  )}
                  <div>
                    <h3 className="text-lg font-medium" style={{ color: "#FFFFFF" }}>
                      {isComplete
                        ? copy.completeTitle
                        : isPartialFailed
                        ? copy.partialFailedTitle
                        : isFailed
                        ? copy.failedTitle
                        : copy.processingTitle}
                    </h3>
                    <p className="text-sm" style={{ color: "rgba(255,255,255,0.5)" }}>
                      {initialTitle || `共 ${status.totalPages} 个${copy.itemLabel}`}
                    </p>
                  </div>
                </div>

                {/* Manual Refresh */}
                <button
                  type="button"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void refreshCurrentStatus();
                  }}
                  className="p-2 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                  title="Refresh status"
                >
                  <RefreshCcw className={`w-5 h-5 ${isManualRefreshing ? "animate-spin" : ""}`} style={{ color: "#D4AF37" }} />
                </button>
              </div>

              {/* Progress Bar */}
              <div className="space-y-2">
                <div className="flex justify-between text-xs" style={{ color: "rgba(255,255,255,0.5)" }}>
                  <span>{copy.progressLabel}</span>
                  <span>{Math.round(progress)}%</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span style={{ color: "rgba(255,255,255,0.5)" }}>排队中</span>
                  <span style={{ color: status.queuedPages > 0 ? "#9333EA" : "rgba(255,255,255,0.7)" }}>
                    {status.queuedPages}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span style={{ color: "rgba(255,255,255,0.5)" }}>处理中</span>
                  <span style={{ color: status.processingPages > 0 ? "#D4AF37" : "rgba(255,255,255,0.7)" }}>
                    {status.processingPages}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span style={{ color: "rgba(255,255,255,0.5)" }}>成功</span>
                  <span style={{ color: "#22c55e" }}>
                    {status.readyPages}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span style={{ color: "rgba(255,255,255,0.5)" }}>失败</span>
                  <span style={{ color: status.failedPages > 0 ? "#ef4444" : "rgba(255,255,255,0.7)" }}>
                    {status.failedPages}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span style={{ color: "rgba(255,255,255,0.5)" }}>重复上传</span>
                  <span style={{ color: status.duplicatePages > 0 ? "#A8A29E" : "rgba(255,255,255,0.7)" }}>
                    {status.duplicatePages}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span style={{ color: "rgba(255,255,255,0.5)" }}>开始时间</span>
                  <span style={{ color: "rgba(255,255,255,0.7)" }}>
                    {new Date(status.createdAt).toLocaleString()}
                  </span>
                </div>
                {wasDuplicate && (
                  <div className="text-xs rounded-lg px-3 py-2" style={{ background: 'rgba(212,175,55,0.12)', color: '#D4AF37' }}>
                    {copy.duplicateNote}
                  </div>
                )}
              </div>

              {/* Info Note */}
              {(isComplete || isFailed || isPartialFailed) && (
                <p className="text-xs text-center" style={{ color: "rgba(255,255,255,0.4)" }}>
                  {isComplete
                    ? copy.completeNote(status)
                    : isPartialFailed
                    ? copy.partialFailedNote(status)
                    : copy.failedNote}
                </p>
              )}
            </div>
          )}

          {/* Error Display */}
          {error && (
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: "#ef4444" }} />
              <div>
                <p className="text-sm font-medium" style={{ color: "#ef4444" }}>Error</p>
                <p className="text-sm mt-1" style={{ color: "rgba(239, 68, 68, 0.8)" }}>{error}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
