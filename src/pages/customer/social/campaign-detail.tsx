"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  Globe,
  Image,
  Link2,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Sparkles,
  SquarePen,
  Target,
  Trash2,
  Undo2,
  Upload,
  Users,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { isAutoPublishExpired } from "@/lib/timezone";
import {
  getCampaign,
  getCampaignResources,
  deleteCampaignResource,
  addCampaignResource,
  fetchWebpageContent,
  parseUploadedFile,
  updateCampaign,
  deleteCampaign,
  getStrategy,
  getResourceFilePath,
  getResourceFileUrl,
  getContentPrompts,
  createContentPrompt,
  regenerateContentPrompt,
  retryContentPrompt,
  deleteContentPrompt,
  updateContentPrompt,
  getGeneratedContents,
  generateNowForPrompt,
  regenerateContentForPrompt,
  retryGeneratedContent,
  updateGeneratedContentPlatforms,
  updateGeneratedContentScheduledAt,
  type SocialCampaign,
  type CampaignResourceItem,
  type WebpageFetchResult,
  type FileParseResult,
  type MarketingStrategy,
  type ContentPrompt,
  type GeneratedContent,
  type PublishResult,
  CONTENT_TYPE_LABELS,
} from "@/lib/social/python-client";
import {
  listAccountGroups,
  type SocialAccountGroup,
} from "@/lib/social/browser-integration-client";
import { CoverImagePicker } from "@/components/social/cover-image-picker";
import { ResourceContentViewer, ViewContentButton, SourceFileButton, ViewSourceFileButton } from "@/components/social/resource-content-viewer";
import { PlatformIcon, PlatformIconRow } from "@/components/social/platform-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DateTimePicker } from "@/components/ui/datetime-picker";
import { GeneratedContentPreviewModal } from "@/components/social/generated-content-preview";

// ── Platform display constants ────────────────────────────
const PLATFORM_COLORS: Record<string, string> = {
  linkedin: "bg-[#0A66C2]",
  x: "bg-[#1F2937]",
  facebook: "bg-[#1877F2]",
  instagram: "bg-[#D62976]",
  youtube: "bg-[#DC2626]",
  tiktok: "bg-neutral-950",
};

const PLATFORM_NAMES: Record<string, string> = {
  linkedin: "LinkedIn",
  x: "X (Twitter)",
  facebook: "Facebook",
  instagram: "Instagram",
  youtube: "YouTube",
  tiktok: "TikTok",
};

const PLATFORM_GROUPS = {
  video: { label: "视频类", platforms: ["youtube", "tiktok"] },
  imageText: { label: "图文类", platforms: ["linkedin", "x", "facebook", "instagram"] },
};

// ─── Helpers ─────────────────────────────────────────────
function formatDateTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("zh-CN", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
}

function formatDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("zh-CN", { weekday: "short", month: "short", day: "numeric" });
}

function getStatusBadge(status: string | null | undefined) {
  if (!status) return null;
  const map: Record<string, { label: string; bg: string; text: string }> = {
    active: { label: "进行中", bg: "bg-blue-50 text-blue-700 border-blue-200", text: "text-blue-700" },
    posting: { label: "发布中", bg: "bg-blue-50 text-blue-700 border-blue-200", text: "text-blue-700" },
    pending: { label: "未开始", bg: "bg-amber-50 text-amber-700 border-amber-200", text: "text-amber-700" },
    upcoming: { label: "即将开始", bg: "bg-violet-50 text-violet-700 border-violet-200", text: "text-violet-700" },
    draft: { label: "未排期", bg: "bg-slate-50 text-slate-500 border-slate-200", text: "text-slate-500" },
    ended: { label: "已结束", bg: "bg-slate-50 text-slate-400 border-slate-200", text: "text-slate-400" },
  };
  return map[status] || null;
}

function isCampaignActive(campaign: SocialCampaign): boolean {
  const now = new Date();
  if (campaign.startDate && campaign.endDate) {
    return new Date(campaign.startDate) <= now && now <= new Date(campaign.endDate);
  }
  return campaign.status === "active" || campaign.status === "posting";
}

function formatDateInput2(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** 活动时间最长跨度（含起止日） */
const MAX_CAMPAIGN_SPAN_DAYS = 14;

function calendarDaysBetween(start: string, end: string): number {
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ey, em, ed] = end.split("-").map(Number);
  return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
}

function isCampaignDateSpanTooLong(start: string, end: string): boolean {
  return calendarDaysBetween(start, end) > MAX_CAMPAIGN_SPAN_DAYS - 1;
}

function getStartDateFieldError(start: string, end: string): string | undefined {
  if (!start && end) return "请选择开始日期";
  if (start && end && end < start) return "开始日期不能晚于结束日期";
  if (start && end && isCampaignDateSpanTooLong(start, end)) return "活动时间跨度最多两周";
  return undefined;
}

function getEndDateFieldError(start: string, end: string): string | undefined {
  if (start && !end) return "请选择结束日期";
  if (start && end && end < start) return "结束日期不能早于开始日期";
  if (start && end && isCampaignDateSpanTooLong(start, end)) return "活动时间跨度最多两周";
  return undefined;
}

// ─── Components ──────────────────────────────────────────

// Prompt Card (for non-active campaigns)
function platformsEqual(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((p, i) => p === sb[i]);
}

function PromptCard({
  prompt,
  campaign,
  onRegenerate,
  onRetry,
  onDelete,
  onUpdate,
  onGenerateNow,
  onRegenerateContent,
  isOperating,
  /** 关联帖子正在 worker 生成中 */
  isLinkedContentRunning,
  /** 活动已结束：只读 */
  readOnly,
  generated,
  onScrollToContent,
}: {
  prompt: ContentPrompt;
  campaign: SocialCampaign;
  onRegenerate: (id: string) => void;
  onRetry: (id: string) => void;
  onDelete: (id: string) => void;
  onUpdate: (
    id: string,
    updates: {
      scheduledAt?: string | null;
      platforms?: string[];
      textPrompt?: string;
      imagePrompt?: string;
      videoPrompt?: string;
      durationSec?: number;
    },
  ) => void | Promise<void>;
  onGenerateNow: (id: string) => void;
  onRegenerateContent: (id: string) => void;
  isOperating: boolean;
  isLinkedContentRunning?: boolean;
  readOnly?: boolean;
  generated?: boolean;
  onScrollToContent?: (promptId: string) => void;
}) {
  const typeLabel = CONTENT_TYPE_LABELS[prompt.contentType] || prompt.contentType;
  const isGenerating = prompt.status === "generating" || prompt.status === "processing";
  const isFailed = prompt.status === "failed";
  const contentStatus =
    prompt.contentStatus ||
    (generated || prompt.generated ? "completed" : "pending");
  const isContentGenerating =
    contentStatus === "generating" || Boolean(isLinkedContentRunning);
  const contentDone = contentStatus === "completed" || Boolean(generated);
  const contentFailed = contentStatus === "failed";
  // 按计划发布时间完整时分秒：一到点即「已过期」（无 24h 宽限，与自动生成一致）
  const { showUpcomingGenerate, showExpiredGenerate } = (() => {
    if (contentStatus !== "pending" || !prompt.scheduledAt) {
      return { showUpcomingGenerate: false, showExpiredGenerate: false };
    }
    const scheduledMs = new Date(prompt.scheduledAt).getTime();
    if (!Number.isFinite(scheduledMs)) {
      return { showUpcomingGenerate: false, showExpiredGenerate: false };
    }
    const nowMs = Date.now();
    if (nowMs >= scheduledMs) {
      return { showUpcomingGenerate: false, showExpiredGenerate: true };
    }
    if (nowMs >= scheduledMs - 3 * 24 * 60 * 60 * 1000) {
      return { showUpcomingGenerate: true, showExpiredGenerate: false };
    }
    return { showUpcomingGenerate: false, showExpiredGenerate: false };
  })();
  const locked = Boolean(readOnly);
  const canEditBody = !locked && !isGenerating && !isFailed;
  const canGenerateNow =
    !locked &&
    !isGenerating &&
    !isFailed &&
    !isContentGenerating &&
    prompt.status === "completed" &&
    (contentStatus === "pending" || contentStatus === "failed");
  const canRegenerateContent =
    !locked && contentDone && !isGenerating && !isFailed && !isContentGenerating;
  const canRegeneratePrompt = !locked && !isGenerating && !isFailed && !isContentGenerating;
  const isVideoPost = prompt.contentType === "video_post" || prompt.videoPrompt != null;

  // Inline edit for prompt body
  const [isEditing, setIsEditing] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [draftImage, setDraftImage] = useState("");
  const [draftVideo, setDraftVideo] = useState("");
  const [draftDurationSec, setDraftDurationSec] = useState(5);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isSavingMeta, setIsSavingMeta] = useState(false);

  // Available platforms from campaign's platformType
  const campaignPlatformType = campaign.platformType as "video" | "imageText" | null;
  const availablePlatforms = campaignPlatformType && PLATFORM_GROUPS[campaignPlatformType]
    ? PLATFORM_GROUPS[campaignPlatformType].platforms
    : [];

  const committedPlatforms =
    (prompt.platforms || []).length > 0 ? [...(prompt.platforms || [])] : [...availablePlatforms];

  // Schedule / platforms draft (save/restore, not immediate API)
  const [draftScheduledAt, setDraftScheduledAt] = useState<string | null>(prompt.scheduledAt ?? null);
  const [draftPlatforms, setDraftPlatforms] = useState<string[]>(committedPlatforms);

  useEffect(() => {
    setDraftScheduledAt(prompt.scheduledAt ?? null);
    const next =
      (prompt.platforms || []).length > 0 ? [...(prompt.platforms || [])] : [...availablePlatforms];
    setDraftPlatforms(next);
  }, [prompt.id, prompt.scheduledAt, prompt.platforms, availablePlatforms.join("|")]);

  const promptMetaDirty =
    (draftScheduledAt || null) !== (prompt.scheduledAt || null) ||
    !platformsEqual(draftPlatforms, committedPlatforms);

  // 发布到：点击即写入 draft（与发布时间 onChange 一致），无需等失焦
  const [showPlatformDropdown, setShowPlatformDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showPlatformDropdown) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowPlatformDropdown(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowPlatformDropdown(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [showPlatformDropdown]);

  const toggleDraftPlatform = (platform: string) => {
    setDraftPlatforms((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform],
    );
  };

  const handleSaveMeta = async () => {
    if (isSavingMeta || isOperating || !promptMetaDirty) return;
    setIsSavingMeta(true);
    try {
      await Promise.resolve(
        onUpdate(prompt.id, {
          scheduledAt: draftScheduledAt,
          platforms: draftPlatforms,
        }),
      );
    } catch {
      // toast 已在父级处理
    } finally {
      setIsSavingMeta(false);
    }
  };

  const handleRevertMeta = () => {
    setDraftScheduledAt(prompt.scheduledAt ?? null);
    setDraftPlatforms([...committedPlatforms]);
    setShowPlatformDropdown(false);
  };

  const startEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDraftText(prompt.textPrompt || "");
    setDraftImage(prompt.imagePrompt || "");
    setDraftVideo(prompt.videoPrompt || "");
    const sec = prompt.durationSec ?? 5;
    setDraftDurationSec(Math.min(15, Math.max(1, sec)));
    setIsEditing(true);
  };

  const cancelEdit = () => {
    setIsEditing(false);
    setDraftText("");
    setDraftImage("");
    setDraftVideo("");
    setDraftDurationSec(5);
  };

  const saveEdit = async () => {
    if (isSavingEdit || isOperating) return;
    setIsSavingEdit(true);
    try {
      const updates: {
        textPrompt?: string;
        imagePrompt?: string;
        videoPrompt?: string;
        durationSec?: number;
      } = { textPrompt: draftText };
      if (prompt.contentType === "image_post" || prompt.imagePrompt != null) {
        updates.imagePrompt = draftImage;
      }
      if (isVideoPost) {
        updates.videoPrompt = draftVideo;
        updates.durationSec = Math.min(15, Math.max(1, Math.round(Number(draftDurationSec)) || 1));
      }
      await Promise.resolve(onUpdate(prompt.id, updates));
      setIsEditing(false);
    } catch {
      // toast 已在父级处理
    } finally {
      setIsSavingEdit(false);
    }
  };

  const selectedPlatformCount = draftPlatforms.length;

  return (
    <div className="rounded-xl border border-[#E8E0D0] bg-white p-4">
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 flex-wrap min-w-0 flex-1">
          <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
            {typeLabel}
          </span>
          {isGenerating && (
            <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-600">
              <Loader2 size={10} className="animate-spin" /> 提示词生成中
            </span>
          )}
          {isFailed && (
            <span className="inline-flex items-center rounded-md bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
              失败
            </span>
          )}
          {!isGenerating && !isFailed && isContentGenerating && (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
              <Loader2 size={10} className="animate-spin" /> 内容生成中
            </span>
          )}
          {!isGenerating && !isFailed && !isContentGenerating && contentFailed && (
            <span className="inline-flex items-center rounded-md bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
              内容生成失败
            </span>
          )}
          {!isGenerating && !isFailed && !isContentGenerating && showExpiredGenerate && (
            <span className="inline-flex items-center rounded-md bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
              已过期
            </span>
          )}
          {!isGenerating && !isFailed && !isContentGenerating && showUpcomingGenerate && (
            <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
              即将生成
            </span>
          )}
          {!isGenerating && !isFailed && (
            <>
              <span className="text-xs text-slate-400">计划发布</span>
              <DateTimePicker
                value={draftScheduledAt ?? undefined}
                onChange={(v) => setDraftScheduledAt(v || null)}
                mode="datetime"
                placeholder="未设置"
                className="w-56"
                disabled={locked || isOperating}
              />
              <span className="text-xs text-slate-400">发布到</span>
              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => {
                    if (locked || isOperating) return;
                    setShowPlatformDropdown((v) => !v);
                  }}
                  disabled={locked || isOperating}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E8E0D0] bg-white px-2 py-0.5 text-xs text-slate-600 hover:bg-[#FCFAF7] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {selectedPlatformCount} 个平台
                  <ChevronDown size={10} />
                </button>
                {showPlatformDropdown && !locked && (
                  <div className="absolute left-0 top-full mt-1 z-40 w-56 rounded-xl border border-[#E8E0D0] bg-white py-1.5 shadow-lg">
                    {availablePlatforms.map((p) => {
                      const isSelected = draftPlatforms.includes(p);
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => toggleDraftPlatform(p)}
                          className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-[#FCFAF7] transition-colors"
                        >
                          <PlatformIcon platform={p} size={20} />
                          <span className="flex-1 text-sm text-[#0B1B2B]">{PLATFORM_NAMES[p] || p}</span>
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-full border-2 transition-colors ${
                              isSelected
                                ? "bg-[#0B1B2B] border-[#0B1B2B]"
                                : "border-slate-300 bg-white"
                            }`}
                          >
                            {isSelected && <Check size={12} className="text-white" strokeWidth={3} />}
                          </span>
                        </button>
                      );
                    })}
                    {availablePlatforms.length === 0 && (
                      <div className="px-3.5 py-2 text-xs text-slate-400">暂无可用平台</div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {!isGenerating && !isEditing && !locked && (
          <div className="flex items-center gap-1 shrink-0">
            {promptMetaDirty && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleSaveMeta();
                  }}
                  disabled={isSavingMeta || isOperating}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0B1B2B] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#10263B] disabled:opacity-40 disabled:cursor-not-allowed mr-1"
                >
                  {isSavingMeta ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                  保存
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRevertMeta();
                  }}
                  disabled={isSavingMeta}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E8E0D0] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-[#FCFAF7] disabled:opacity-40 disabled:cursor-not-allowed mr-1"
                >
                  <Undo2 size={12} />
                  恢复
                </button>
              </>
            )}
            {canGenerateNow && (
              <button
                onClick={(e) => { e.stopPropagation(); onGenerateNow(prompt.id); }}
                disabled={isOperating}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0B1B2B] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#10263B] disabled:opacity-40 disabled:cursor-not-allowed mr-1"
                title="仅生成本条提示词对应的内容"
              >
                <Sparkles size={12} />
                立即生成
              </button>
            )}
            {contentDone && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onScrollToContent?.(prompt.id);
                }}
                className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 hover:bg-amber-100 transition-colors mr-1"
                title="跳转到关联帖子"
              >
                <Check size={10} /> 已生成
              </button>
            )}
            {canRegenerateContent && (
              <button
                onClick={(e) => { e.stopPropagation(); onRegenerateContent(prompt.id); }}
                disabled={isOperating || isContentGenerating}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0B1B2B] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#10263B] disabled:opacity-40 disabled:cursor-not-allowed mr-1"
                title={
                  isContentGenerating
                    ? "关联帖子正在生成中"
                    : "重新生成关联帖子（覆盖原内容）"
                }
              >
                <RefreshCw size={12} className={isContentGenerating ? "animate-spin" : undefined} />
                重新生成
              </button>
            )}
            {canEditBody && (
              <button
                onClick={startEdit}
                disabled={isOperating}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                title="编辑"
              >
                <SquarePen size={14} />
              </button>
            )}
            {canRegeneratePrompt && (
              <button
                onClick={(e) => { e.stopPropagation(); onRegenerate(prompt.id); }}
                disabled={isOperating}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                title="重新生成提示词"
              >
                <RefreshCw size={14} />
              </button>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); onDelete(prompt.id); }}
              disabled={isOperating}
              className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed"
              title="删除"
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
        {contentDone && locked && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onScrollToContent?.(prompt.id);
            }}
            className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700"
            title="跳转到关联帖子"
          >
            <Check size={10} /> 已生成
          </button>
        )}
      </div>

      {isGenerating ? (
        <div className="space-y-2">
          <div className="h-4 w-full rounded bg-slate-100 animate-pulse" />
          <div className="h-4 w-3/4 rounded bg-slate-100 animate-pulse" />
          <div className="h-4 w-1/2 rounded bg-slate-100 animate-pulse" />
        </div>
      ) : isFailed ? (
        <div className="space-y-2">
          <p className="text-sm text-red-500">{prompt.error || "生成失败"}</p>
          {!locked && (
          <button
            onClick={() => onRetry(prompt.id)}
            disabled={isOperating}
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1 text-xs font-medium text-red-600 hover:bg-red-100 disabled:opacity-50"
          >
            <RefreshCw size={12} /> 重试
          </button>
          )}
        </div>
      ) : isEditing ? (
        <div className="space-y-3" onClick={(e) => e.stopPropagation()}>
          {isVideoPost && (
            <div>
              <p className="text-xs text-slate-400 mb-1">时长（秒）</p>
              <input
                type="number"
                min={1}
                max={15}
                step={1}
                value={draftDurationSec}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (!Number.isFinite(n)) {
                    setDraftDurationSec(1);
                    return;
                  }
                  setDraftDurationSec(Math.min(15, Math.max(1, Math.round(n))));
                }}
                className="w-28 rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm text-[#0B1B2B] outline-none focus:border-[#D4AF37]"
              />
              <p className="mt-1 text-[11px] text-slate-400">1–15 秒，默认取系统 VIDEO_DURATION</p>
            </div>
          )}
          {isVideoPost && (
            <div>
              <p className="text-xs text-slate-400 mb-1">视频提示词</p>
              <textarea
                value={draftVideo}
                onChange={(e) => setDraftVideo(e.target.value)}
                rows={4}
                className="w-full rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm text-[#0B1B2B] outline-none focus:border-[#D4AF37]"
              />
            </div>
          )}
          {(prompt.contentType === "image_post" || prompt.imagePrompt != null) && (
            <div>
              <p className="text-xs text-slate-400 mb-1">图片提示词</p>
              <textarea
                value={draftImage}
                onChange={(e) => setDraftImage(e.target.value)}
                rows={4}
                className="w-full rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm text-[#0B1B2B] outline-none focus:border-[#D4AF37]"
              />
            </div>
          )}
          <div>
            <p className="text-xs text-slate-400 mb-1">文案提示词</p>
            <textarea
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              rows={5}
              className="w-full rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm text-[#0B1B2B] outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void saveEdit()}
              disabled={isSavingEdit || isOperating}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1B2B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#10263B] disabled:opacity-50"
            >
              {isSavingEdit ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
              保存
            </button>
            <button
              type="button"
              onClick={cancelEdit}
              disabled={isSavingEdit}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E0D0] bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-[#FCFAF7] disabled:opacity-50"
            >
              取消
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3 w-full">
          {isVideoPost && prompt.durationSec != null && (
            <div>
              <p className="text-xs text-slate-400 mb-1">时长（秒）</p>
              <p className="text-sm text-[#0B1B2B]">{prompt.durationSec}</p>
            </div>
          )}
          {prompt.videoPrompt && (
            <div>
              <p className="text-xs text-slate-400 mb-1">视频提示词</p>
              <p className="text-sm text-[#0B1B2B] leading-relaxed line-clamp-2">{prompt.videoPrompt}</p>
            </div>
          )}
          {prompt.imagePrompt && (
            <div>
              <p className="text-xs text-slate-400 mb-1">图片提示词</p>
              <p className="text-sm text-[#0B1B2B] leading-relaxed line-clamp-2">{prompt.imagePrompt}</p>
            </div>
          )}
          {prompt.textPrompt && (
            <div>
              <p className="text-xs text-slate-400 mb-1">文案提示词</p>
              <p className="text-sm text-[#0B1B2B] leading-relaxed line-clamp-3">{prompt.textPrompt}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}



// ─── Main Page ───────────────────────────────────────────
export default function CampaignDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [campaign, setCampaign] = useState<SocialCampaign | null>(null);
  const [highlightPromptId, setHighlightPromptId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showAddPromptModal, setShowAddPromptModal] = useState(false);
  const [prompts, setPrompts] = useState<ContentPrompt[]>([]);
  const [isPolling, setIsPolling] = useState(false);
  const [isOperating, setIsOperating] = useState(false);
  const [deletePromptId, setDeletePromptId] = useState<string | null>(null);
  const [regeneratePromptId, setRegeneratePromptId] = useState<string | null>(null);
  const [regenerateContentPromptId, setRegenerateContentPromptId] = useState<string | null>(null);
  const [showAddPromptDropdown, setShowAddPromptDropdown] = useState(false);
  const addPromptBtnRef = useRef<HTMLButtonElement | null>(null);

  // Generated contents
  const [generatedContents, setGeneratedContents] = useState<GeneratedContent[]>([]);
  const [isGeneratingContent, setIsGeneratingContent] = useState(false);
  const [isPollingContent, setIsPollingContent] = useState(false);
  const [highlightContentId, setHighlightContentId] = useState<string | null>(null);

  // Preview modal
  const [previewContent, setPreviewContent] = useState<GeneratedContent | null>(null);

  // Inline editing state
  const [editingField, setEditingField] = useState<"name" | "theme" | "audience" | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const savedValuesRef = useRef({ name: "", theme: "", audience: "" });
  const editInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  // Cover image picker
  const [showCoverPicker, setShowCoverPicker] = useState(false);

  // Delete confirm
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Resources (素材)
  const [resources, setResources] = useState<CampaignResourceItem[]>([]);

  // Strategy
  const [strategy, setStrategy] = useState<MarketingStrategy | null>(null);

  // View resource content
  const [viewingResource, setViewingResource] = useState<CampaignResourceItem | null>(null);

  // Add resource modals
  const [showAddWebpageModal, setShowAddWebpageModal] = useState(false);
  const [webpageUrl, setWebpageUrl] = useState("");
  const [webpageUrlError, setWebpageUrlError] = useState("");
  const [webpageLoading, setWebpageLoading] = useState(false);
  const [fileParsing, setFileParsing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Delete confirmation
  const [deleteResourceId, setDeleteResourceId] = useState<string | null>(null);

  // Schedule editing
  const [editStartDate, setEditStartDate] = useState("");
  const [editEndDate, setEditEndDate] = useState("");
  const [originalStartDate, setOriginalStartDate] = useState("");
  const [originalEndDate, setOriginalEndDate] = useState("");
  const [scheduleErrors, setScheduleErrors] = useState<{ startDate?: string; endDate?: string }>({});
  const editStartDateRef = useRef(editStartDate);
  const editEndDateRef = useRef(editEndDate);
  useEffect(() => { editStartDateRef.current = editStartDate; }, [editStartDate]);
  useEffect(() => { editEndDateRef.current = editEndDate; }, [editEndDate]);

  // Platform type (locked from creation)
  const [platformType, setPlatformType] = useState<"video" | "imageText" | null>(null);

  const [accountGroups, setAccountGroups] = useState<SocialAccountGroup[]>([]);
  const [editAccountGroupId, setEditAccountGroupId] = useState("");
  const [originalAccountGroupId, setOriginalAccountGroupId] = useState("");

  // Brand kit toggles
  const [useSourceFiles, setUseSourceFiles] = useState(false);
  const [useMediaFiles, setUseMediaFiles] = useState(false);
  const [useBrandProfile, setUseBrandProfile] = useState(false);
  const [originalUseSourceFiles, setOriginalUseSourceFiles] = useState(false);
  const [originalUseMediaFiles, setOriginalUseMediaFiles] = useState(false);
  const [originalUseBrandProfile, setOriginalUseBrandProfile] = useState(false);

  const active = campaign ? isCampaignActive(campaign) : false;
  /** 已结束：详情页只读（仅更换头图、删除活动可用） */
  const isEnded = campaign?.status === "ended";
  const canEditScheduleDates =
    !isEnded &&
    (!campaign?.status || campaign.status === "draft" || campaign.status === "pending");
  const canEditAccountGroup = !isEnded;

  // Check if schedule has unsaved changes
  const scheduleDirty =
    (canEditScheduleDates &&
      (editStartDate !== originalStartDate || editEndDate !== originalEndDate)) ||
    (canEditAccountGroup && editAccountGroupId !== originalAccountGroupId);

  const loadData = useCallback(async () => {
    if (!id) return;
    setIsLoading(true);
    try {
      const [camp, resourcesData] = await Promise.all([
        getCampaign(id),
        id ? getCampaignResources(id) : Promise.resolve([]),
      ]);
      setCampaign(camp);
      setResources(resourcesData || []);
      if (camp) {
        const sd = formatDateInput2(camp.startDate);
        const ed = formatDateInput2(camp.endDate);
        setEditStartDate(sd);
        setEditEndDate(ed);
        setOriginalStartDate(sd);
        setOriginalEndDate(ed);
        // Use platformType from campaign data
        setPlatformType((camp.platformType as "video" | "imageText" | null) || null);
        const agId = camp.accountGroupId || "";
        setEditAccountGroupId(agId);
        setOriginalAccountGroupId(agId);
        // Brand kit toggles
        setUseSourceFiles(camp.useSourceFiles || false);
        setUseMediaFiles(camp.useMediaFiles || false);
        setUseBrandProfile(camp.useBrandProfile || false);
        setOriginalUseSourceFiles(camp.useSourceFiles || false);
        setOriginalUseMediaFiles(camp.useMediaFiles || false);
        setOriginalUseBrandProfile(camp.useBrandProfile || false);
        savedValuesRef.current = {
          name: camp.name,
          theme: camp.description || "",
          audience: camp.goal || "",
        };
      }
    } catch (err) {
      toast.error("加载活动详情失败");
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    void listAccountGroups()
      .then(setAccountGroups)
      .catch(() => setAccountGroups([]));
  }, []);

  // Load content prompts
  const loadContentPrompts = useCallback(async () => {
    if (!id) return;
    try {
      const data = await getContentPrompts(id);
      setPrompts(data || []);
      // 提示词文案生成中，或帖子内容生成中，继续轮询
      const hasGenerating = (data || []).some(
        (p) =>
          p.status === "generating" ||
          p.status === "processing" ||
          p.contentStatus === "generating",
      );
      if (!hasGenerating) {
        setIsPolling(false);
      }
    } catch {
      // Silent fail for polling
    }
  }, [id]);

  // Load content prompts after campaign loads（进行中也要展示，否则改排期到今天后会空白）
  useEffect(() => {
    if (campaign) {
      void loadContentPrompts();
    }
  }, [campaign, loadContentPrompts]);

  // Polling: refresh prompts every 5 seconds while generating
  useEffect(() => {
    if (!isPolling || !campaign) return;
    const interval = setInterval(() => {
      void loadContentPrompts();
    }, 5000);
    return () => clearInterval(interval);
  }, [isPolling, campaign, loadContentPrompts]);

  // Start polling if prompt text or content generation is in flight
  useEffect(() => {
    const hasGenerating = prompts.some(
      (p) =>
        p.status === "generating" ||
        p.status === "processing" ||
        p.contentStatus === "generating",
    );
    if (hasGenerating) {
      setIsPolling(true);
      if (prompts.some((p) => p.contentStatus === "generating")) {
        setIsPollingContent(true);
        setIsGeneratingContent(true);
      }
    }
  }, [prompts]);

  // 日历未成稿项深链：?promptId= → 有成稿则打开预览，否则滚到提示词卡片
  useEffect(() => {
    const promptId = String(searchParams.get("promptId") || "").trim();
    if (!promptId || !campaign) return;
    if (prompts.length === 0 && generatedContents.length === 0) return;

    const linked = generatedContents.find((g) => g.promptId === promptId && g.status === "completed");
    if (linked) {
      setPreviewContent(linked);
      setHighlightContentId(linked.id);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete("promptId");
        return next;
      }, { replace: true });
      return;
    }

    if (prompts.some((p) => p.id === promptId)) {
      setHighlightPromptId(promptId);
      requestAnimationFrame(() => {
        const el = document.getElementById(`prompt-card-${promptId}`);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete("promptId");
        return next;
      }, { replace: true });
    }
  }, [campaign, prompts, generatedContents, searchParams, setSearchParams]);

  // Load generated contents
  const loadGeneratedContents = useCallback(async () => {
    if (!id) return;
    try {
      const data = await getGeneratedContents(id);
      setGeneratedContents(data || []);
      // 同步刷新提示词 contentStatus（帖子生成中/结束）
      void loadContentPrompts();
      // 有 generating / publishing 就继续轮询，否则停止
      const hasGenerating = (data || []).some((gc) => gc.status === "generating");
      const hasPublishing = (data || []).some((gc) => gc.publishStatus === "publishing");
      if (!hasGenerating && !hasPublishing) {
        setIsPollingContent(false);
        setIsGeneratingContent(false);
      }
    } catch {
      // Silent fail for polling
    }
  }, [id, loadContentPrompts]);

  // Load generated contents after campaign loads（进行中需审核/发布，必须拉取）
  useEffect(() => {
    if (campaign) {
      void loadGeneratedContents();
    }
  }, [campaign, loadGeneratedContents]);

  // Polling: refresh while generating or browser-publishing
  useEffect(() => {
    if (!isPollingContent || !campaign) return;
    const interval = setInterval(() => {
      void loadGeneratedContents();
    }, 2000);
    return () => clearInterval(interval);
  }, [isPollingContent, campaign, loadGeneratedContents]);

  // Start polling if there are generating / publishing contents
  useEffect(() => {
    const hasGenerating = generatedContents.some((gc) => gc.status === "generating");
    const hasPublishing = generatedContents.some((gc) => gc.publishStatus === "publishing");
    if (hasGenerating || hasPublishing) {
      setIsPollingContent(true);
      if (hasGenerating) setIsGeneratingContent(true);
    }
  }, [generatedContents]);

  // Generate content now：乐观插入生成内容区骨架卡 → worker → 轮询替换
  const handleGenerateNowForPrompt = useCallback(async (promptId: string) => {
    if (!campaign || isOperating) return;
    const prompt = prompts.find((p) => p.id === promptId);
    if (!prompt) return;

    setIsOperating(true);
    setIsGeneratingContent(true);
    setIsPollingContent(true);

    const tempId = `temp-gc-${crypto.randomUUID()}`;
    const nowIsoStr = new Date().toISOString();
    const optimistic: GeneratedContent = {
      id: tempId,
      campaignId: campaign.id,
      promptId,
      contentType: prompt.contentType,
      status: "generating",
      reviewStatus: "pending",
      title: "生成中…",
      textContent: null,
      imageUrl: null,
      videoUrl: null,
      durationSec: prompt.durationSec,
      // 帖子发布时间/平台取自关联提示词
      scheduledAt: prompt.scheduledAt,
      platforms: [...(prompt.platforms || [])],
      taskId: null,
      error: null,
      publishStatus: "unpublished",
      publishedAt: null,
      publishResults: [],
      createdAt: nowIsoStr,
      updatedAt: nowIsoStr,
    };
    setGeneratedContents((prev) => [optimistic, ...prev]);
    setPrompts((prev) =>
      prev.map((p) =>
        p.id === promptId ? { ...p, contentStatus: "generating", generated: false } : p,
      ),
    );

    try {
      const created = await generateNowForPrompt(campaign.id, promptId);
      setGeneratedContents((prev) => prev.map((g) => (g.id === tempId ? created : g)));
      await loadContentPrompts();
      toast.success("已提交本条内容生成");
    } catch (err) {
      setGeneratedContents((prev) => prev.filter((g) => g.id !== tempId));
      setPrompts((prev) =>
        prev.map((p) =>
          p.id === promptId ? { ...p, contentStatus: "pending", generated: false } : p,
        ),
      );
      const msg = err instanceof Error ? err.message : "生成失败，请重试";
      toast.error(msg);
      setIsGeneratingContent(false);
      setIsPollingContent(false);
    } finally {
      setIsOperating(false);
    }
  }, [campaign, isOperating, prompts, loadContentPrompts]);

  const handleRegenerateContentForPrompt = useCallback(async (promptId: string) => {
    if (!campaign || isOperating) return;
    const prompt = prompts.find((p) => p.id === promptId);
    if (!prompt) return;

    setRegenerateContentPromptId(null);
    setIsOperating(true);
    setIsGeneratingContent(true);
    setIsPollingContent(true);

    // 已有关联帖子：本地切到 generating，并跟随提示词最新排期/平台
    const linked = [...generatedContents]
      .filter((g) => g.promptId === promptId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];

    if (linked) {
      setGeneratedContents((prev) =>
        prev.map((g) =>
          g.id === linked.id
            ? {
                ...g,
                status: "generating",
                error: null,
                title: "生成中…",
                textContent: null,
                imageUrl: null,
                videoUrl: null,
                scheduledAt: prompt.scheduledAt,
                platforms: [...(prompt.platforms || [])],
                contentType: prompt.contentType,
              }
            : g,
        ),
      );
    }
    setPrompts((prev) =>
      prev.map((p) =>
        p.id === promptId ? { ...p, contentStatus: "generating", generated: false } : p,
      ),
    );

    try {
      const updated = await regenerateContentForPrompt(campaign.id, promptId);
      setGeneratedContents((prev) => {
        if (linked) {
          return prev.map((g) => (g.id === linked.id ? updated : g));
        }
        return [updated, ...prev.filter((g) => g.id !== updated.id)];
      });
      await loadContentPrompts();
      toast.success("已提交重新生成，将覆盖原帖子");
    } catch (err) {
      await loadGeneratedContents();
      const msg = err instanceof Error ? err.message : "重新生成失败，请重试";
      toast.error(msg);
      setIsGeneratingContent(false);
      setIsPollingContent(false);
    } finally {
      setIsOperating(false);
    }
  }, [
    campaign,
    isOperating,
    prompts,
    generatedContents,
    loadContentPrompts,
    loadGeneratedContents,
  ]);

  // Preview modal handlers
  const handleOpenPreview = (gc: GeneratedContent) => {
    setPreviewContent(gc);
  };

  const handleAddPrompt = (_topic: string) => {
    // Prompts are auto-generated now; this is kept for backward compat
    toast.info("提示词会在活动创建后自动生成");
  };

  const handleAddContentPrompt = async (contentType: string) => {
    if (isOperating || !campaign || isEnded) return;
    if (contentType !== "image_post" && contentType !== "video_post") return;
    setIsOperating(true);
    setShowAddPromptDropdown(false);

    // 乐观插入 generating 骨架卡，等 worker 完成后轮询替换为正文
    const tempId = `temp-${crypto.randomUUID()}`;
    const optimistic: ContentPrompt = {
      id: tempId,
      campaignId: campaign.id,
      contentType,
      status: "generating",
      textPrompt: null,
      imagePrompt: null,
      videoPrompt: null,
      durationSec: contentType === "video_post" ? 5 : null,
      scheduledAt: null,
      platforms: campaign.platforms?.length ? [...campaign.platforms] : [],
      taskId: null,
      error: null,
      generated: false,
      contentStatus: "pending",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setPrompts((prev) => [optimistic, ...prev]);
    setIsPolling(true);

    try {
      const created = await createContentPrompt(campaign.id, contentType);
      setPrompts((prev) => prev.map((p) => (p.id === tempId ? created : p)));
      toast.success("已提交生成");
    } catch {
      setPrompts((prev) => prev.filter((p) => p.id !== tempId));
      toast.error("添加提示词失败");
    } finally {
      setIsOperating(false);
    }
  };

  const handleUpdatePrompt = async (
    promptId: string,
    updates: {
      scheduledAt?: string | null;
      platforms?: string[];
      textPrompt?: string;
      imagePrompt?: string;
      videoPrompt?: string;
      durationSec?: number;
    },
  ) => {
    if (!campaign) return;
    try {
      await updateContentPrompt(campaign.id, promptId, updates);
      // 排期/平台变更时同步关联帖子
      if (updates.scheduledAt !== undefined || updates.platforms !== undefined) {
        const linked = [...generatedContents]
          .filter((g) => g.promptId === promptId)
          .sort((a, b) => {
            const da = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const db = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return db - da;
          })[0];
        if (linked) {
          if (updates.platforms !== undefined) {
            await updateGeneratedContentPlatforms(linked.id, updates.platforms);
          }
          if (updates.scheduledAt) {
            await updateGeneratedContentScheduledAt(linked.id, updates.scheduledAt);
          }
          await loadGeneratedContents();
        }
      }
      await loadContentPrompts();
      if (
        updates.textPrompt !== undefined ||
        updates.imagePrompt !== undefined ||
        updates.videoPrompt !== undefined ||
        updates.durationSec !== undefined
      ) {
        toast.success("提示词已保存");
      } else if (updates.scheduledAt !== undefined || updates.platforms !== undefined) {
        toast.success("排期已保存");
      }
    } catch {
      toast.error("更新失败");
      throw new Error("更新失败");
    }
  };

  const handleRegenerate = async (promptId: string) => {
    if (isOperating || !campaign) return;
    setRegeneratePromptId(null);
    setIsOperating(true);
    // 本地先切到骨架态，再入队
    setPrompts((prev) =>
      prev.map((p) =>
        p.id === promptId
          ? { ...p, status: "generating", textPrompt: null, imagePrompt: null, videoPrompt: null, error: null }
          : p,
      ),
    );
    setIsPolling(true);
    try {
      await regenerateContentPrompt(campaign.id, promptId);
      await loadContentPrompts();
      toast.success("已提交重新生成");
    } catch {
      toast.error("重新生成失败");
      await loadContentPrompts();
    } finally {
      setIsOperating(false);
    }
  };

  const handleRetryPrompt = async (promptId: string) => {
    if (isOperating || !campaign) return;
    setIsOperating(true);
    setPrompts((prev) =>
      prev.map((p) =>
        p.id === promptId
          ? { ...p, status: "generating", textPrompt: null, imagePrompt: null, videoPrompt: null, error: null }
          : p,
      ),
    );
    setIsPolling(true);
    try {
      await retryContentPrompt(campaign.id, promptId);
      await loadContentPrompts();
      toast.success("已提交重试");
    } catch {
      toast.error("重试失败");
      await loadContentPrompts();
    } finally {
      setIsOperating(false);
    }
  };

  const handleRetryContent = async (gcId: string) => {
    if (isOperating || !campaign) return;
    setIsOperating(true);
    // 乐观切到 generating：关联提示词「重新生成」随即 disable
    setGeneratedContents((prev) =>
      prev.map((g) =>
        g.id === gcId
          ? {
              ...g,
              status: "generating",
              error: null,
              title: "生成中…",
              textContent: null,
              imageUrl: null,
              videoUrl: null,
            }
          : g,
      ),
    );
    setIsGeneratingContent(true);
    setIsPollingContent(true);
    try {
      const updated = await retryGeneratedContent(gcId);
      setGeneratedContents((prev) => prev.map((g) => (g.id === gcId ? updated : g)));
      toast.success("已提交重试");
    } catch {
      toast.error("重试失败");
      await loadGeneratedContents();
      setIsGeneratingContent(false);
      setIsPollingContent(false);
    } finally {
      setIsOperating(false);
    }
  };

  const handleDeletePrompt = async (promptId: string) => {
    if (isOperating || !campaign) return;
    setIsOperating(true);
    setIsPolling(false);
    try {
      await deleteContentPrompt(campaign.id, promptId);
      await loadContentPrompts();
      toast.success("已删除");
      setDeletePromptId(null);
    } catch {
      toast.error("删除失败");
    } finally {
      setIsOperating(false);
    }
  };

  // Load strategy if campaign has strategyId
  useEffect(() => {
    if (campaign?.strategyId) {
      getStrategy(campaign.strategyId).then(setStrategy).catch(() => {});
    } else {
      setStrategy(null);
    }
  }, [campaign?.strategyId]);

  // ─── Inline editing handlers ───
  const startEditing = (field: "name" | "theme" | "audience") => {
    if (!campaign || isEnded) return;
    setEditingField(field);
    if (field === "name") setEditDraft(campaign.name);
    else if (field === "theme") setEditDraft(campaign.description || "");
    else setEditDraft(campaign.goal || "");
    setTimeout(() => editInputRef.current?.focus(), 50);
  };

  const saveInlineEdit = async () => {
    if (!campaign || !editingField) return;
    const trimmed = editDraft.trim();
    if (!trimmed) {
      setEditingField(null);
      return;
    }
    // Skip save if content hasn't changed
    const savedValue = savedValuesRef.current[editingField];
    if (trimmed === savedValue) {
      setEditingField(null);
      return;
    }
    try {
      const payload: Record<string, string> = {};
      if (editingField === "name") payload.name = trimmed;
      else if (editingField === "theme") payload.description = trimmed;
      else if (editingField === "audience") payload.goal = trimmed;
      const updated = await updateCampaign(campaign.id, payload);
      setCampaign(updated);
      savedValuesRef.current = {
        ...savedValuesRef.current,
        [editingField]: trimmed,
      };
      toast.success("已保存");
    } catch (err) {
      toast.error("保存失败");
    } finally {
      setEditingField(null);
    }
  };

  const cancelInlineEdit = () => {
    setEditingField(null);
    setEditDraft("");
  };

  const handleEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && editingField !== "theme" && editingField !== "audience") {
      e.preventDefault();
      void saveInlineEdit();
    }
    if (e.key === "Escape") {
      cancelInlineEdit();
    }
  };

  // ─── Cover image update ───
  const handleCoverImageChange = async (imageUrl: string) => {
    if (!campaign) return;
    try {
      const updated = await updateCampaign(campaign.id, { coverImage: imageUrl });
      setCampaign(updated);
      toast.success("头图已更新");
    } catch {
      toast.error("更新失败");
    }
  };

  // ─── Delete campaign ───
  const handleDeleteCampaign = async () => {
    if (!campaign) return;
    try {
      await deleteCampaign(campaign.id);
      toast.success("活动已删除");
      navigate("/customer/social/campaigns");
    } catch {
      toast.error("删除失败");
    } finally {
      setShowDeleteConfirm(false);
    }
  };

  // ─── Schedule save/revert ───
  const handleSaveSchedule = async () => {
    if (!campaign) return;
    if (canEditScheduleDates) {
      const startErr = getStartDateFieldError(editStartDate, editEndDate);
      const endErr = getEndDateFieldError(editStartDate, editEndDate);
      const errors = {
        ...(startErr ? { startDate: startErr } : {}),
        ...(endErr ? { endDate: endErr } : {}),
      };
      setScheduleErrors(errors);
      if (Object.keys(errors).length > 0) return;
    }
    try {
      const payload: {
        startDate?: Date | null;
        endDate?: Date | null;
        accountGroupId: string | null;
      } = {
        accountGroupId: editAccountGroupId.trim() || null,
      };
      if (canEditScheduleDates) {
        payload.startDate = editStartDate ? new Date(editStartDate + "T00:00:00+08:00") : null;
        payload.endDate = editEndDate ? new Date(editEndDate + "T00:00:00+08:00") : null;
      }
      const updated = await updateCampaign(campaign.id, payload);
      setCampaign(updated);
      if (canEditScheduleDates) {
        setOriginalStartDate(editStartDate);
        setOriginalEndDate(editEndDate);
      }
      const savedAg = updated.accountGroupId || "";
      setEditAccountGroupId(savedAg);
      setOriginalAccountGroupId(savedAg);
      toast.success("排期已保存");
    } catch {
      toast.error("保存失败");
    }
  };

  const handleRevertSchedule = () => {
    setEditStartDate(originalStartDate);
    setEditEndDate(originalEndDate);
    editStartDateRef.current = originalStartDate;
    editEndDateRef.current = originalEndDate;
    setEditAccountGroupId(originalAccountGroupId);
    setScheduleErrors({});
  };

  // ─── Brand kit toggle (immediate save) ───
  const handleBrandKitToggle = async (field: "useSourceFiles" | "useMediaFiles" | "useBrandProfile", newValue: boolean) => {
    if (isEnded) return;
    if (!campaign) return;
    const setters = { useSourceFiles: setUseSourceFiles, useMediaFiles: setUseMediaFiles, useBrandProfile: setUseBrandProfile };
    const originalSetters = { useSourceFiles: setOriginalUseSourceFiles, useMediaFiles: setOriginalUseMediaFiles, useBrandProfile: setOriginalUseBrandProfile };
    setters[field](newValue);
    try {
      const updated = await updateCampaign(campaign.id, { [field]: newValue });
      setCampaign(updated);
      originalSetters[field](newValue);
      toast.success("已保存");
    } catch {
      toast.error("保存失败");
    }
  };

  // ─── Delete resource ──
  const confirmDeleteResource = async () => {
    if (!campaign || !deleteResourceId) return;
    try {
      await deleteCampaignResource(campaign.id, deleteResourceId);
      setResources((prev) => prev.filter((r) => r.id !== deleteResourceId));
      toast.success("素材已删除");
    } catch {
      toast.error("删除失败");
    } finally {
      setDeleteResourceId(null);
    }
  };

  // ─── Open source file: open the local folder and locate the file (consistent with the knowledge base's "Source File") ──
  const handleOpenSourceFile = async (res: CampaignResourceItem) => {
    if (typeof window === "undefined" || !window.vertaxDesktop?.desktopMode) return;
    try {
      const payload = await getResourceFilePath(res.id);
      if (payload.filePath) {
        const result = await window.vertaxDesktop.showItemInFolder(payload.filePath);
        if (result?.ok) return;
      }
      if (payload.folderPath) {
        await window.vertaxDesktop.openPath(payload.folderPath);
        return;
      }
      toast.error("打开源文件失败");
    } catch (error) {
      console.error("[Open source file]", error);
      toast.error("打开源文件失败，请稍后重试");
    }
  };

  // ─── Add webpage resource ───
  const handleAddWebpage = async () => {
    if (!campaign) return;
    setWebpageUrlError("");
    const trimmedUrl = webpageUrl.trim();
    if (!trimmedUrl) {
      setWebpageUrlError("请输入网页地址");
      return;
    }
    try {
      new URL(trimmedUrl.startsWith("http") ? trimmedUrl : `https://${trimmedUrl}`);
    } catch {
      setWebpageUrlError("请输入有效的网址");
      return;
    }
    const normalizedUrl = trimmedUrl.startsWith("http") ? trimmedUrl : `https://${trimmedUrl}`;
    // Check duplicate
    if (resources.some((r) => r.sourceUrl === normalizedUrl)) {
      setWebpageUrlError("该网页已添加");
      return;
    }
    setWebpageLoading(true);
    try {
      const result = await fetchWebpageContent(normalizedUrl);
      await addCampaignResource(campaign.id, {
        type: "url",
        url: result.url,
        title: result.title,
        content: result.content,
        summary: result.summary,
      });
      // Refresh resources
      const updatedResources = await getCampaignResources(campaign.id);
      setResources(updatedResources || []);
      setWebpageUrl("");
      setShowAddWebpageModal(false);
      toast.success("网页已添加");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "抓取失败";
      setWebpageUrlError(msg);
    } finally {
      setWebpageLoading(false);
    }
  };

  // ─── Upload file resource ───
  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!campaign) return;
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    e.target.value = "";
    setFileParsing(true);
    try {
      const result = await parseUploadedFile(file);
      if (!result.success) {
        toast.error(result.error || "文件解析失败");
        return;
      }
      await addCampaignResource(campaign.id, {
        type: "file",
        fileName: result.fileName,
        mimeType: result.suffix ? `application/${result.suffix.replace(".", "")}` : undefined,
        fileSize: result.fileSize,
        content: result.content,
        summary: result.summary,
        storageKey: result.storageKey,
        assetId: result.assetId,
      });
      // Refresh resources
      const updatedResources = await getCampaignResources(campaign.id);
      setResources(updatedResources || []);
      toast.success(`文件已添加：${file.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "文件解析失败";
      toast.error(msg);
    } finally {
      setFileParsing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#0B1B2B]" />
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center gap-4">
        <p className="text-slate-500">活动不存在</p>
        <button onClick={() => navigate("/customer/social/campaigns")} className="cursor-pointer text-sm text-[#D4AF37] hover:underline">
          返回活动列表
        </button>
      </div>
    );
  }

  const statusBadge = getStatusBadge(campaign.status);

  return (
    <div className="space-y-6 [&_button:not(:disabled)]:cursor-pointer [&_button:disabled]:cursor-not-allowed [&_label:has(input)]:cursor-pointer">
      {/* ── Header Banner ─── */}
      <div className="relative overflow-hidden rounded-[20px]">
        {/* Banner Image */}
        <div className="h-52 relative">
          {campaign.coverImage ? (
            <img src={campaign.coverImage} alt="" className="absolute inset-0 w-full h-full object-cover" />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-slate-700 via-slate-600 to-slate-800" />
          )}
          <div className="absolute inset-0 bg-black/30" />
          {/* Back button */}
          <button
            onClick={() => navigate(-1)}
            className="absolute top-4 left-6 rounded-lg bg-black/40 p-2 text-white/80 backdrop-blur-sm hover:bg-black/60 hover:text-white"
            title="返回"
          >
            <ArrowLeft size={18} />
          </button>
          {/* Campaign type badge */}
          <div className="absolute bottom-20 left-6">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-black/50 px-3 py-1.5 text-sm font-medium text-white backdrop-blur-sm">
              <span>🎯</span> {strategy?.name || "生活方式内容"}
            </span>
          </div>
          {/* Title (clickable to edit) */}
          <div className="absolute bottom-6 left-6 right-6">
            {editingField === "name" ? (
              <input
                ref={editInputRef as React.RefObject<HTMLInputElement>}
                type="text"
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                onBlur={() => void saveInlineEdit()}
                onKeyDown={handleEditKeyDown}
                className="w-full rounded-lg bg-white/20 px-3 py-1.5 text-2xl font-bold text-white backdrop-blur-sm outline-none focus:ring-2 focus:ring-white/50"
              />
            ) : (
              <h1
                className={`text-2xl font-bold text-white drop-shadow-lg ${isEnded ? "" : "cursor-pointer hover:opacity-90"}`}
                onClick={() => startEditing("name")}
              >
                {campaign.name}
              </h1>
            )}
          </div>
          {/* Action buttons */}
          <div className="absolute bottom-6 right-6 flex items-center gap-2">
            <button
              onClick={() => setShowCoverPicker(true)}
              className="rounded-lg bg-black/40 p-2 text-white/80 backdrop-blur-sm hover:bg-black/60 hover:text-white"
              title="更换头图"
            >
              <Image size={16} />
            </button>
            <button
              onClick={() => setShowDeleteConfirm(true)}
              className="rounded-lg bg-black/40 p-2 text-white/80 backdrop-blur-sm hover:bg-black/60 hover:text-white"
              title="删除活动"
            >
              <Trash2 size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* ─── Top Bar ─── */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            {statusBadge && (
              <span className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-medium ${statusBadge.bg}`}>
                {statusBadge.label}
              </span>
            )}
            {active && (
              <span className="inline-flex items-center rounded-full bg-amber-400 p-1">
                <AlertCircle size={12} className="text-amber-900" />
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {active && isGeneratingContent && (
            <button type="button" disabled className="inline-flex cursor-not-allowed items-center gap-2 rounded-xl bg-slate-200 px-4 py-2.5 text-sm font-medium text-slate-500">
              <Loader2 size={14} className="animate-spin" />
              正在生成...
            </button>
          )}
        </div>
      </div>

      {/* ─── Status Banner (Active) ─── */}
      {active && (
        <div className="rounded-xl border border-blue-100 bg-blue-50/50 px-5 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
              内容生成中，请在生成完成后审核并发布
            </span>
          </div>
        </div>
      )}

      {/* ─── Status Banner (非进行中) ─── */}
      {!active && isEnded && (
        <div className="rounded-xl border border-[#E8E0D0] bg-[#FAFAF8] px-5 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-500">
              活动已结束
            </span>
            <span className="text-sm text-slate-600">
              仅可更换头图或删除活动，其余内容为只读。
            </span>
          </div>
        </div>
      )}
      {!active && !isEnded && (
        <div className="rounded-xl border border-[#E8E0D0] bg-[#FAFAF8] px-5 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center rounded-lg border border-[#E8E0D0] bg-white px-2.5 py-1 text-xs font-medium text-slate-500">
              将于 {formatDate(campaign.startDate ? new Date(new Date(campaign.startDate).getTime() - 86400000).toISOString() : null)} 生成
            </span>
            <span className="text-sm text-slate-600">
              在生成内容之前，您可以编辑活动详情。
            </span>
          </div>
        </div>
      )}

      {/* ─── Campaign Details ─── */}
      <div className="rounded-2xl border border-[#E8E0D0] bg-white p-6">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-semibold text-[#0B1B2B]">活动详情</h2>
          <span className="text-sm text-slate-400">
            {isEnded ? "活动已结束，仅可更换头图或删除" : "点击任意字段编辑"}
          </span>
        </div>

        <div className="space-y-5">
          {/* Theme */}
          <div className="flex gap-6">
            <div className="w-36 shrink-0 flex items-center gap-2 text-sm text-slate-500">
              <Target size={16} className="text-slate-400" />
              主题
            </div>
            <div className="flex-1">
              {editingField === "theme" ? (
                <textarea
                  ref={editInputRef as React.RefObject<HTMLTextAreaElement>}
                  value={editDraft}
                  onChange={(e) => setEditDraft(e.target.value)}
                  onBlur={() => void saveInlineEdit()}
                  onKeyDown={(e) => { if (e.key === "Escape") cancelInlineEdit(); }}
                  rows={3}
                  className="w-full rounded-lg border border-[#D4AF37] bg-white px-3 py-2 text-sm text-[#0B1B2B] outline-none focus:ring-2 focus:ring-[#D4AF37]/20"
                />
              ) : (
                <p
                  className={`text-sm leading-relaxed text-[#0B1B2B] rounded-lg px-2 py-1 -mx-2 -my-1 transition-colors ${
                    isEnded ? "" : "cursor-pointer hover:bg-[#FCFAF7]"
                  }`}
                  onClick={() => startEditing("theme")}
                >
                  {campaign.description || (isEnded ? "—" : "点击添加主题描述")}
                </p>
              )}
            </div>
          </div>

          {/* Audience */}
          <div className="flex gap-6">
            <div className="w-36 shrink-0 flex items-center gap-2 text-sm text-slate-500">
              <Users size={16} className="text-slate-400" />
              受众
            </div>
            <div className="flex-1">
              {editingField === "audience" ? (
                <textarea
                  ref={editInputRef as React.RefObject<HTMLTextAreaElement>}
                  value={editDraft}
                  onChange={(e) => setEditDraft(e.target.value)}
                  onBlur={() => void saveInlineEdit()}
                  onKeyDown={(e) => { if (e.key === "Escape") cancelInlineEdit(); }}
                  rows={2}
                  className="w-full rounded-lg border border-[#D4AF37] bg-white px-3 py-2 text-sm text-[#0B1B2B] outline-none focus:ring-2 focus:ring-[#D4AF37]/20"
                />
              ) : (
                <p
                  className={`text-sm leading-relaxed rounded-lg px-2 py-1 -mx-2 -my-1 transition-colors ${
                    isEnded ? "" : "cursor-pointer hover:bg-[#FCFAF7]"
                  }`}
                  onClick={() => startEditing("audience")}
                >
                  {campaign.goal ? (
                    <span className="text-[#0B1B2B]">{campaign.goal}</span>
                  ) : (
                    <span className="text-slate-400">{isEnded ? "—" : "点击添加受众描述"}</span>
                  )}
                </p>
              )}
            </div>
          </div>

          {/* Resources (素材或网页) */}
          <div className="flex gap-6">
            <div className="w-36 shrink-0 flex items-center gap-2 text-sm text-slate-500">
              <FileText size={16} className="text-slate-400" />
              素材或网页
            </div>
            <div className="flex-1">
              {resources.length > 0 && (
                <div className="space-y-2 mb-3">
                  {resources.map((res) => (
                    <div key={res.id} className="flex items-center gap-3 rounded-lg border border-[#E8E0D0] bg-[#FAFAF8] px-3 py-2">
                      <div className="h-8 w-8 rounded bg-slate-200 flex items-center justify-center shrink-0">
                        {res.resourceType === "url" ? (
                          <ExternalLink size={14} className="text-slate-400" />
                        ) : (
                          <FileText size={14} className="text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-slate-600 truncate">
                          {res.resourceType === "url" ? (res.title || res.sourceUrl || "网页") : (res.originalName || "文件")}
                        </p>
                        {res.resourceType === "url" && res.sourceUrl && (
                          <p className="text-xs text-slate-400 truncate">{res.sourceUrl}</p>
                        )}
                        {res.resourceType === "file" && res.fileSize && (
                          <p className="text-xs text-slate-400">{(res.fileSize / 1024).toFixed(1)} KB</p>
                        )}
                      </div>
                      {res.resourceType === "file" && (
                        <>
                          {(res.parsedContent || res.parsedSummary) && (
                            <ViewContentButton onClick={() => setViewingResource(res)} />
                          )}
                          {res.storageKey && (
                            window.vertaxDesktop?.desktopMode ? (
                              <ViewSourceFileButton onClick={() => void handleOpenSourceFile(res)} />
                            ) : (
                              <SourceFileButton fileUrl={getResourceFileUrl(res.id)} />
                            )
                          )}
                        </>
                      )}
                      {res.resourceType === "url" && res.sourceUrl && (
                        <>
                          <ViewContentButton onClick={() => setViewingResource(res)} />
                          <button
                            onClick={async () => {
                              if (window.vertaxDesktop?.desktopMode) {
                                await window.vertaxDesktop.openExternal(res.sourceUrl!);
                              } else {
                                window.open(res.sourceUrl!, "_blank");
                              }
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors"
                            style={{
                              background: "rgba(139,92,246,0.06)",
                              color: "#8B5CF6",
                              border: "1px solid rgba(139,92,246,0.15)",
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.background = "rgba(139,92,246,0.12)";
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.background = "rgba(139,92,246,0.06)";
                            }}
                            title="查看网页"
                          >
                            <ExternalLink size={11} /> 查看网页
                          </button>
                        </>
                      )}
                      {!isEnded && (
                      <button
                        onClick={() => setDeleteResourceId(res.id)}
                        className="shrink-0 cursor-pointer text-slate-400 hover:text-red-500"
                        title="删除"
                      >
                        <Trash2 size={14} />
                      </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddWebpageModal(true)}
                  disabled={isEnded}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Link2 size={14} /> 添加网页
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={fileParsing || isEnded}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {fileParsing ? (
                    <>
                      <Loader2 size={14} className="animate-spin" /> 解析中...
                    </>
                  ) : (
                    <>
                      <Upload size={14} /> 上传文件
                    </>
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept=".txt,.md,.csv,.json,.log,.html,.htm,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.rtf,.epub,.jpg,.jpeg,.png,.gif,.bmp,.webp,.svg,.ico,.tiff,.tif,.avif,.heic,.heif"
                  onChange={handleFileSelect}
                />
              </div>
            </div>
          </div>

          {/* Brand Kit Toggles */}
          <div className="flex gap-6">
            <div className="w-36 shrink-0 flex items-center gap-2 text-sm text-slate-500">
              <FolderOpen size={16} className="text-slate-400" />
              是否使用资料
            </div>
            <div className="flex-1">
              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-lg border border-[#E8E0D0] bg-[#FAFAF8] px-3 py-2.5">
                  <div>
                    <p className="text-sm font-medium text-[#0B1B2B]">使用附加到此活动的源文件资料</p>
                    <p className="text-xs text-slate-400">参考上传的网页和文档</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleBrandKitToggle("useSourceFiles", !useSourceFiles)}
                    disabled={isEnded}
                    className={`relative h-5 w-9 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${useSourceFiles ? "bg-[#0B1B2B]" : "bg-slate-200"}`}
                  >
                    <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${useSourceFiles ? "left-[18px]" : "left-0.5"}`} />
                  </button>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-[#E8E0D0] bg-[#FAFAF8] px-3 py-2.5">
                  <div>
                    <p className="text-sm font-medium text-[#0B1B2B]">使用附加到此活动的媒体文件</p>
                    <p className="text-xs text-slate-400">参考上传的图片和视频</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleBrandKitToggle("useMediaFiles", !useMediaFiles)}
                    disabled={isEnded}
                    className={`relative h-5 w-9 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${useMediaFiles ? "bg-[#0B1B2B]" : "bg-slate-200"}`}
                  >
                    <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${useMediaFiles ? "left-[18px]" : "left-0.5"}`} />
                  </button>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-[#E8E0D0] bg-[#FAFAF8] px-3 py-2.5">
                  <div>
                    <p className="text-sm font-medium text-[#0B1B2B]">使用我的品牌商业档案</p>
                    <p className="text-xs text-slate-400">已保存的您的企业详情</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleBrandKitToggle("useBrandProfile", !useBrandProfile)}
                    disabled={isEnded}
                    className={`relative h-5 w-9 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${useBrandProfile ? "bg-[#0B1B2B]" : "bg-slate-200"}`}
                  >
                    <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${useBrandProfile ? "left-[18px]" : "left-0.5"}`} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ─── Schedule & Accounts ─── */}
      <div className="rounded-2xl border border-[#E8E0D0] bg-white p-6">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-semibold text-[#0B1B2B]">排期与账号</h2>
          {scheduleDirty && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => void handleSaveSchedule()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1B2B] px-3 py-2 text-sm font-medium text-white hover:bg-[#10263B]"
              >
                <Save size={14} /> 保存
              </button>
              <button
                onClick={handleRevertSchedule}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-[#FCFAF7]"
              >
                <Undo2 size={14} /> 恢复
              </button>
            </div>
          )}
        </div>
        <div className="space-y-4">
          {/* Schedule - editable date pickers */}
          <div className="flex items-center gap-6">
            <div className="w-36 shrink-0 flex items-center gap-2 text-sm text-slate-500">
              <Calendar size={16} className="text-slate-400" />
              排期
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-start gap-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-slate-400">开始日期</span>
                    <DateTimePicker
                      value={editStartDate}
                      onChange={(v) => {
                        editStartDateRef.current = v;
                        setEditStartDate(v);
                        setScheduleErrors((prev) => {
                          const next = { ...prev };
                          delete next.startDate;
                          delete next.endDate;
                          return next;
                        });
                      }}
                      onBlur={() => {
                        const start = editStartDateRef.current;
                        const end = editEndDateRef.current;
                        setScheduleErrors({
                          ...(getStartDateFieldError(start, end) ? { startDate: getStartDateFieldError(start, end) } : {}),
                          ...(getEndDateFieldError(start, end) ? { endDate: getEndDateFieldError(start, end) } : {}),
                        });
                      }}
                      mode="date"
                      valueFormat="date"
                      placeholder="选择开始日期"
                      className="w-44"
                      invalid={Boolean(scheduleErrors.startDate)}
                      disabled={!canEditScheduleDates}
                    />
                  </div>
                  {scheduleErrors.startDate ? (
                    <p className="text-xs text-red-500 pl-[4.5rem]">{scheduleErrors.startDate}</p>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-slate-400">结束日期</span>
                    <DateTimePicker
                      value={editEndDate}
                      onChange={(v) => {
                        editEndDateRef.current = v;
                        setEditEndDate(v);
                        setScheduleErrors((prev) => {
                          const next = { ...prev };
                          delete next.startDate;
                          delete next.endDate;
                          return next;
                        });
                      }}
                      onBlur={() => {
                        const start = editStartDateRef.current;
                        const end = editEndDateRef.current;
                        setScheduleErrors({
                          ...(getStartDateFieldError(start, end) ? { startDate: getStartDateFieldError(start, end) } : {}),
                          ...(getEndDateFieldError(start, end) ? { endDate: getEndDateFieldError(start, end) } : {}),
                        });
                      }}
                      mode="date"
                      valueFormat="date"
                      placeholder="选择结束日期"
                      className="w-44"
                      invalid={Boolean(scheduleErrors.endDate)}
                      disabled={!canEditScheduleDates}
                    />
                  </div>
                  {scheduleErrors.endDate ? (
                    <p className="text-xs text-red-500 pl-[4.5rem]">{scheduleErrors.endDate}</p>
                  ) : null}
                </div>
              </div>
              <p className="text-xs text-slate-400">
                {canEditScheduleDates
                  ? "起止跨度最多两周"
                  : "即将开始、进行中、已结束的活动不可修改排期"}
              </p>
            </div>
          </div>

          {/* Content Volume - read-only */}
          {campaign?.contentVolume && campaign.contentVolume.length > 0 && (
            <div className="flex items-center gap-6">
              <div className="w-36 shrink-0 flex items-center gap-2 text-sm text-slate-500">
                <FileText size={16} className="text-slate-400" />
                内容量
              </div>
              <div className="text-sm text-[#0B1B2B]">
                {campaign.contentVolume.map((v) => `${v.count} ${CONTENT_TYPE_LABELS[v.type] || v.type}`).join("、")}
              </div>
            </div>
          )}

          {/* Platform Accounts - show platform type and all platforms under it */}
          <div className="flex items-start gap-6">
            <div className="w-36 shrink-0 flex items-center gap-2 text-sm text-slate-500">
              <Users size={16} className="text-slate-400" />
              平台账号
            </div>
            <div className="flex-1">
              {platformType && PLATFORM_GROUPS[platformType] && (
                <div>
                  <div className="text-sm text-[#0B1B2B] mb-1.5">{PLATFORM_GROUPS[platformType].label}</div>
                  <div className="flex flex-wrap gap-2">
                    {PLATFORM_GROUPS[platformType].platforms.map((p) => (
                      <span
                        key={p}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium text-white ${PLATFORM_COLORS[p]}`}
                      >
                        {PLATFORM_NAMES[p] || p}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-start gap-6">
            <div className="w-36 shrink-0 flex items-center gap-2 text-sm text-slate-500">
              <FolderOpen size={16} className="text-slate-400" />
              账号分组
            </div>
            <div className="flex-1 max-w-xs">
              <select
                value={editAccountGroupId}
                onChange={(e) => setEditAccountGroupId(e.target.value)}
                disabled={!canEditAccountGroup}
                className="w-full rounded-xl border border-[#E8E0D0] bg-white px-4 py-2.5 text-sm text-[#0B1B2B] outline-none transition-colors focus:border-[#D4AF37] disabled:cursor-not-allowed disabled:opacity-60 disabled:bg-slate-50"
              >
                <option value="">未选择</option>
                {accountGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              {accountGroups.length === 0 ? (
                <p className="mt-1.5 text-xs text-slate-400">暂无账号分组，请先在浏览器集成页创建</p>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* ── Generated Contents Section ─── */}
      {generatedContents.length > 0 && (
            <div className="mb-8">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-[#0B1B2B]">生成内容</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {[...generatedContents].sort((a, b) => {
                  const da = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                  const db = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                  return db - da;
                }).map((gc) => {
                  const isHighlight = highlightContentId === gc.id;
                  const typeLabel = CONTENT_TYPE_LABELS[gc.contentType] || gc.contentType;
                  return (
                    <div
                      key={gc.id}
                      id={`gc-card-${gc.id}`}
                      onClick={() => gc.status === 'completed' && handleOpenPreview(gc)}
                      className={`rounded-xl border bg-white p-4 transition-all flex flex-col ${
                        isHighlight ? 'ring-2 ring-amber-400 border-amber-300' : 'border-[#E8E0D0]'
                      } ${gc.status === 'completed' ? 'cursor-pointer hover:shadow-md hover:border-[#D4AF37]/50' : ''}`}
                    >
                      {/* Header */}
                      <div className="flex items-center justify-between mb-2">
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                          {typeLabel}
                        </span>
                        <span className="text-xs text-slate-400">
                          {gc.scheduledAt ? `计划发布 ${new Date(gc.scheduledAt).toLocaleString()}` : ''}
                        </span>
                      </div>

                      {/* Middle content area */}
                      <div className="mb-3 flex-1">
                        {gc.status === 'generating' && (
                          <div className="space-y-2">
                            <Skeleton className="h-4 w-full" />
                            <Skeleton className="h-4 w-11/12" />
                            <Skeleton className="h-4 w-9/12" />
                            <div className="rounded-lg overflow-hidden mt-3">
                              <Skeleton className="h-24 w-full" />
                            </div>
                          </div>
                        )}

                        {gc.status === 'failed' && (
                          <div className="flex items-start gap-2 text-xs text-red-500 bg-red-50 rounded-lg p-3">
                            <AlertCircle size={14} className="shrink-0 mt-0.5" />
                            <span className="line-clamp-4 break-all" title={gc.error || undefined}>
                              {gc.error || '生成失败'}
                            </span>
                          </div>
                        )}

                        {gc.status !== 'generating' && gc.status !== 'failed' && (
                          <>
                            {gc.textContent && (
                              <div className="mb-3">
                                <p className="text-sm text-[#0B1B2B] leading-relaxed line-clamp-3">{gc.textContent}</p>
                              </div>
                            )}
                            {gc.imageUrl && (
                              <div className="rounded-lg overflow-hidden bg-slate-50">
                                <img src={gc.imageUrl} alt="" className="w-full h-32 object-cover" />
                              </div>
                            )}
                            {gc.videoUrl && (
                              <div className="rounded-lg overflow-hidden bg-slate-50 pointer-events-none">
                                <video
                                  src={gc.videoUrl}
                                  className="w-full h-32 object-cover"
                                  muted
                                  playsInline
                                  preload="metadata"
                                />
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {/* Status bar - mt-auto pushes to bottom of card */}
                      <div className="flex items-center gap-2 pt-2 border-t border-[#E8E0D0] mt-auto">
                        {gc.status === 'generating' && (
                          <span className="inline-flex items-center gap-1 text-xs text-blue-600">
                            <Loader2 size={12} className="animate-spin" /> 生成中...
                          </span>
                        )}
                        {gc.status === 'failed' && (
                          <span className="inline-flex items-center gap-1 text-xs text-red-500">
                            <AlertCircle size={12} /> 生成失败
                          </span>
                        )}
                        {gc.status === 'failed' && !isEnded && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleRetryContent(gc.id);
                            }}
                            disabled={isOperating}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-600 hover:bg-red-100 disabled:opacity-50"
                          >
                            <RefreshCw size={11} /> 重试
                          </button>
                        )}
                        {gc.status === 'completed' && gc.reviewStatus === 'pending' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                            <AlertTriangle size={10} /> Review
                          </span>
                        )}
                        {gc.status === 'completed' && gc.reviewStatus === 'approved' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                            <Check size={10} /> 已审核
                          </span>
                        )}
                        {gc.status === 'completed' && gc.reviewStatus === 'rejected' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                            <X size={10} /> 不发布
                          </span>
                        )}
                        {gc.publishStatus === 'publishing' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                            <Loader2 size={10} className="animate-spin" /> 发布中
                          </span>
                        )}
                        {gc.publishStatus === 'published' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                            <Check size={10} /> 已发布
                          </span>
                        )}
                        {gc.publishStatus === 'partial_failed' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700">
                            <AlertCircle size={10} /> 部分发布失败
                          </span>
                        )}
                        {gc.publishStatus === 'failed' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                            <AlertCircle size={10} /> 发布失败
                          </span>
                        )}
                        {isAutoPublishExpired({
                          publishStatus: gc.publishStatus,
                          scheduledAt: gc.scheduledAt,
                        }) && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
                            已过期
                          </span>
                        )}
                        {gc.platforms && gc.platforms.length > 0 && (
                          <div className="ml-auto">
                            <PlatformIconRow platforms={gc.platforms} size={16} />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Content Prompts */}
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-[#0B1B2B]">内容提示词</h2>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <button
                    ref={addPromptBtnRef}
                    onClick={() => setShowAddPromptDropdown((v) => !v)}
                    disabled={isOperating || isEnded}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E0D0] bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-[#FCFAF7] disabled:opacity-50"
                  >
                    <Plus size={14} /> 添加提示词
                    <ChevronDown size={14} className="ml-0.5" />
                  </button>
                  {showAddPromptDropdown && !isEnded && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setShowAddPromptDropdown(false)} />
                      <div className="absolute right-0 top-full mt-1 z-40 w-48 rounded-xl border border-[#E8E0D0] bg-white py-1.5 shadow-lg">
                        {(
                          (() => {
                            const fromVolume = (campaign?.contentVolume || [])
                              .map((v) => v.type)
                              .filter((type) => CONTENT_TYPE_LABELS[type]);
                            if (fromVolume.length) return [...new Set(fromVolume)];
                            if (campaign?.platformType === "video") return ["video_post"];
                            if (campaign?.platformType === "imageText") return ["image_post"];
                            return ["image_post", "video_post"];
                          })()
                        ).map((type) => {
                            const Icon = type === 'video_post' ? Video : Image;
                            return (
                              <button
                                key={type}
                                onClick={() => void handleAddContentPrompt(type)}
                                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-slate-700 hover:bg-[#FCFAF7]"
                              >
                                <Icon size={16} className="text-slate-400" />
                                {CONTENT_TYPE_LABELS[type]}
                              </button>
                            );
                          })}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            <p className="text-sm text-slate-500 mb-5">
              提示词在活动创建后自动生成，用于指导 AI 生成帖子内容。您可以编辑、重新生成或删除不满意的提示词。
            </p>

            <div className="space-y-4">
              {prompts.map((prompt) => {
                const linkedRunning = generatedContents.some(
                  (g) => g.promptId === prompt.id && g.status === "generating",
                );
                const highlighted = highlightPromptId === prompt.id;
                return (
                <div
                  key={prompt.id}
                  id={`prompt-card-${prompt.id}`}
                  className={highlighted ? "rounded-2xl ring-2 ring-[#D4AF37]/60 ring-offset-2" : undefined}
                >
                <PromptCard
                  prompt={prompt}
                  campaign={campaign!}
                  onRegenerate={(pid) => setRegeneratePromptId(pid)}
                  onRetry={(pid) => void handleRetryPrompt(pid)}
                  onDelete={(pid) => setDeletePromptId(pid)}
                  onUpdate={(pid, updates) => handleUpdatePrompt(pid, updates)}
                  onGenerateNow={(pid) => void handleGenerateNowForPrompt(pid)}
                  onRegenerateContent={(pid) => setRegenerateContentPromptId(pid)}
                  isOperating={isOperating}
                  isLinkedContentRunning={linkedRunning}
                  readOnly={isEnded}
                  generated={prompt.generated}
                  onScrollToContent={(pid) => {
                    const gc = generatedContents.find((g) => g.promptId === pid);
                    if (gc) {
                      setHighlightContentId(gc.id);
                      const el = document.getElementById(`gc-card-${gc.id}`);
                      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }
                  }}
                />
                </div>
              );
              })}
              {prompts.length === 0 && (
                <div className="rounded-xl border-2 border-dashed border-[#E8E0D0] bg-[#FAFAF8] p-8 text-center">
                  <p className="text-sm text-slate-400">暂无提示词。提示词会在活动创建后根据内容量配置自动生成，您也可以点击上方「添加提示词」手动添加。</p>
                </div>
              )}
            </div>
          </div>
      {/* ─── Modals ─── */}
      <CoverImagePicker
        open={showCoverPicker}
        onOpenChange={setShowCoverPicker}
        currentImage={campaign.coverImage}
        onSelect={(url) => void handleCoverImageChange(url)}
      />
      {/* Delete Confirm Dialog */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B2B]/30 px-4 backdrop-blur-[2px]">
          <div className="w-full max-w-sm rounded-2xl border border-[#E8E0D0] bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-semibold text-[#0B1B2B]">确认删除？</h3>
            <p className="mt-2 text-sm leading-6 text-slate-500">删除后不可恢复，关联的帖子不会被删除。</p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="inline-flex h-11 items-center justify-center rounded-2xl border border-[#E8E0D0] bg-[#FCFAF7] px-4 text-sm font-medium text-slate-600 hover:bg-white"
              >
                取消
              </button>
              <button
                onClick={() => void handleDeleteCampaign()}
                className="inline-flex h-11 items-center justify-center rounded-2xl bg-red-600 px-4 text-sm font-medium text-white hover:bg-red-700"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Webpage Modal */}
      <Dialog open={showAddWebpageModal} onOpenChange={(open) => { if (!open) { setShowAddWebpageModal(false); setWebpageUrlError(""); } }}>
        <DialogContent
          showCloseButton={false}
          className="!max-w-lg p-0 overflow-hidden rounded-[28px] border border-[#E8E0D0] bg-white shadow-[0_24px_60px_-24px_rgba(11,27,43,0.38)]"
        >
          <div className="flex items-center justify-between border-b border-[#E8E0D0] px-6 py-4">
            <h3 className="text-xl font-semibold text-[#0B1B2B]">添加网页</h3>
            <button onClick={() => { setShowAddWebpageModal(false); setWebpageUrlError(""); }} className="rounded-full border border-[#E8E0D0] bg-[#FCFAF7] p-2 text-slate-500 transition-colors hover:border-[#D4AF37]/35 hover:text-[#8B6A1C]">
              <X size={16} />
            </button>
          </div>
          <div className="px-6 py-5">
            <div className="relative">
              <Link2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={webpageUrl}
                onChange={(e) => { setWebpageUrl(e.target.value); setWebpageUrlError(""); }}
                onKeyDown={(e) => { if (e.key === "Enter" && !webpageLoading) void handleAddWebpage(); }}
                placeholder="粘贴网页链接"
                className="w-full rounded-xl border border-[#E8E0D0] bg-white py-3 pl-10 pr-4 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none transition-colors focus:border-[#D4AF37]"
                autoFocus
              />
            </div>
            {webpageUrlError && (
              <p className="mt-2 text-xs text-red-500">{webpageUrlError}</p>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-[#E8E0D0] px-6 py-4">
            <button onClick={() => { setShowAddWebpageModal(false); setWebpageUrlError(""); }} className="inline-flex h-11 items-center justify-center rounded-2xl px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7]">
              返回
            </button>
            <button
              onClick={() => void handleAddWebpage()}
              disabled={!webpageUrl.trim() || webpageLoading}
              className="inline-flex h-11 items-center justify-center rounded-2xl bg-[#0B1B2B] px-6 text-sm font-medium text-white transition-colors hover:bg-[#10263B] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {webpageLoading ? (<><Loader2 size={15} className="mr-2 animate-spin" />抓取中...</>) : "添加网站"}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteResourceId !== null} onOpenChange={(open) => { if (!open) setDeleteResourceId(null); }}>
        <DialogContent className="!max-w-sm rounded-2xl border border-[#E8E0D0] bg-white">
          <div className="flex flex-col items-center gap-4 py-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
              <Trash2 className="h-6 w-6 text-red-500" />
            </div>
            <div className="text-center">
              <h3 className="text-base font-semibold text-[#0B1B2B]">确认删除</h3>
              <p className="mt-1 text-sm text-slate-500">删除后无法恢复，确定要删除该素材吗？</p>
            </div>
          </div>
          <div className="flex gap-3">
            <button
              onClick={() => setDeleteResourceId(null)}
              className="flex-1 rounded-xl border border-[#E8E0D0] bg-white py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7]"
            >
              取消
            </button>
            <button
              onClick={() => void confirmDeleteResource()}
              className="flex-1 rounded-xl bg-red-500 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-600"
            >
              删除
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Prompt Confirmation Dialog */}
      <Dialog open={deletePromptId !== null} onOpenChange={(open) => { if (!open) setDeletePromptId(null); }}>
        <DialogContent className="!max-w-sm rounded-2xl border border-[#E8E0D0] bg-white">
          <div className="flex flex-col items-center gap-4 py-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
              <Trash2 className="h-6 w-6 text-red-500" />
            </div>
            <div className="text-center">
              <h3 className="text-base font-semibold text-[#0B1B2B]">确认删除</h3>
              <p className="mt-1 text-sm text-slate-500">删除后无法恢复，确定要删除该提示词吗？</p>
            </div>
          </div>
          <div className="flex gap-3">
            <button
              onClick={() => setDeletePromptId(null)}
              className="flex-1 rounded-xl border border-[#E8E0D0] bg-white py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7]"
            >
              取消
            </button>
            <button
              onClick={() => { if (deletePromptId) void handleDeletePrompt(deletePromptId); }}
              className="flex-1 rounded-xl bg-red-500 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-600"
            >
              删除
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Regenerate Prompt Confirmation Dialog */}
      <Dialog open={regeneratePromptId !== null} onOpenChange={(open) => { if (!open) setRegeneratePromptId(null); }}>
        <DialogContent className="!max-w-sm rounded-2xl border border-[#E8E0D0] bg-white">
          <div className="flex flex-col items-center gap-4 py-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-50">
              <RefreshCw className="h-6 w-6 text-amber-600" />
            </div>
            <div className="text-center">
              <h3 className="text-base font-semibold text-[#0B1B2B]">重新生成提示词？</h3>
              <p className="mt-1 text-sm text-slate-500">当前提示词将被覆盖，确定要重新生成吗？</p>
            </div>
          </div>
          <div className="flex gap-3">
            <button
              onClick={() => setRegeneratePromptId(null)}
              className="flex-1 rounded-xl border border-[#E8E0D0] bg-white py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7]"
            >
              取消
            </button>
            <button
              onClick={() => { if (regeneratePromptId) void handleRegenerate(regeneratePromptId); }}
              className="flex-1 rounded-xl bg-[#0B1B2B] py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#10263B]"
            >
              确认重新生成
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Regenerate Content Confirmation Dialog */}
      <Dialog open={regenerateContentPromptId !== null} onOpenChange={(open) => { if (!open) setRegenerateContentPromptId(null); }}>
        <DialogContent className="!max-w-sm rounded-2xl border border-[#E8E0D0] bg-white">
          <div className="flex flex-col items-center gap-4 py-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-50">
              <RefreshCw className="h-6 w-6 text-amber-600" />
            </div>
            <div className="text-center">
              <h3 className="text-base font-semibold text-[#0B1B2B]">重新生成帖子？</h3>
              <p className="mt-1 text-sm text-slate-500">关联帖子将被覆盖且无法恢复，确定要重新生成吗？</p>
            </div>
          </div>
          <div className="flex gap-3">
            <button
              onClick={() => setRegenerateContentPromptId(null)}
              className="flex-1 rounded-xl border border-[#E8E0D0] bg-white py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7]"
            >
              取消
            </button>
            <button
              onClick={() => { if (regenerateContentPromptId) void handleRegenerateContentForPrompt(regenerateContentPromptId); }}
              className="flex-1 rounded-xl bg-[#0B1B2B] py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#10263B]"
            >
              确认重新生成
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* View Resource Content */}
      <ResourceContentViewer resource={viewingResource} onClose={() => setViewingResource(null)} />

      {/* Generated Content Preview Modal */}
      {previewContent && (
        <GeneratedContentPreviewModal
          content={previewContent}
          allContents={generatedContents}
          campaign={campaign}
          onClose={() => setPreviewContent(null)}
          onNavigate={(gc) => setPreviewContent(gc)}
          onContentUpdate={(updated) => {
            setGeneratedContents((prev) => prev.map((gc) => gc.id === updated.id ? updated : gc));
            setPreviewContent((prev) => prev?.id === updated.id ? updated : prev);
          }}
          strategy={strategy}
        />
      )}
    </div>
  );
}
