"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  Video,
  X,
} from "lucide-react";
import {
  getCalendar,
  getGeneratedContents,
  getGeneratingCampaigns,
  getRecentPublishedCampaigns,
  getSocialAutomationSettings,
  patchSocialAutomationSettings,
  type SocialCampaign,
  type GeneratingCampaign,
  type RecentPublishedCampaign,
  type GeneratedContent,
  type CalendarData,
  type SocialAutomationSettings,
} from "@/lib/social/python-client";
import { GeneratedContentPreviewModal } from "@/components/social/generated-content-preview";
import { PlatformIcon, PlatformIconRow } from "@/components/social/platform-icon";
import { Switch } from "@/components/ui/switch";
import { isAutoPublishExpired } from "@/lib/timezone";
import { toast } from "sonner";

type ViewMode = "week" | "month" | "campaigns" | "generating" | "today" | "soon" | "publishing" | "recentPublished";

const CALENDAR_VIEW_MODES: ViewMode[] = ["week", "month", "campaigns"];
/** 正在生成 → 今日计划 → 即将发布 → 正在发布 → 最新发布 */
const LIST_VIEW_MODES: ViewMode[] = ["generating", "today", "soon", "publishing", "recentPublished"];
const ALL_VIEW_MODES: ViewMode[] = [...CALENDAR_VIEW_MODES, ...LIST_VIEW_MODES];

/** 即将发布窗：当前−5min（对齐自动发布扫描间隔）… 当前+3h */
const SOON_LOOKBACK_MS = 5 * 60 * 1000;
const SOON_AHEAD_MS = 3 * 60 * 60 * 1000;

function isCalendarViewMode(m: ViewMode): boolean {
  return m === "week" || m === "month" || m === "campaigns";
}

function isListViewMode(m: ViewMode): boolean {
  return (
    m === "generating" ||
    m === "today" ||
    m === "soon" ||
    m === "publishing" ||
    m === "recentPublished"
  );
}

function normalizeViewMode(raw: string | null): ViewMode {
  // 兼容旧 session：upcoming 曾表示「今日计划」
  if (raw === "upcoming") return "today";
  return ALL_VIEW_MODES.includes(raw as ViewMode) ? (raw as ViewMode) : "campaigns";
}

const VIEW_MODE_LABELS: Record<ViewMode, string> = {
  week: "周视图",
  month: "月视图",
  campaigns: "活动视图",
  generating: "正在生成",
  today: "今日计划",
  soon: "即将发布",
  publishing: "正在发布",
  recentPublished: "最新发布",
};

const WEEKDAY_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const HOUR_LABELS = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`);

const CAMPAIGN_COLORS = [
  "#D4AF37",
  "#2563EB",
  "#DC2626",
  "#059669",
  "#7C3AED",
  "#EA580C",
  "#0891B2",
  "#BE185D",
];

const POPUP_SESSION_KEY = "calendar-campaign-popup";

function getWeekStart(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function getWeekDays(weekStart: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });
}

function getMonthDays(year: number, month: number): Date[] {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startDay = firstDay.getDay();
  const offset = startDay === 0 ? 6 : startDay - 1;
  const days: Date[] = [];
  for (let i = offset; i > 0; i--) {
    const d = new Date(year, month, 1 - i);
    days.push(d);
  }
  for (let i = 1; i <= lastDay.getDate(); i++) {
    days.push(new Date(year, month, i));
  }
  const remaining = 42 - days.length;
  for (let i = 1; i <= remaining; i++) {
    days.push(new Date(year, month + 1, i));
  }
  return days;
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function formatTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function formatShortDate(date: Date): string {
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function effectivePostDate(p: GeneratedContent): string | null {
  return p.scheduledAt;
}

function truncateText(text: string | null | undefined, max = 100): string {
  if (!text) return "";
  return text.length > max ? text.slice(0, max) + "..." : text;
}

/* ========== CampaignCard ========== */

function CampaignCard({ campaign, navigate }: { campaign: SocialCampaign; navigate: (p: string) => void }) {
  return (
    <button
      onClick={() => navigate(`/customer/social/campaigns/${campaign.id}`)}
      className="group flex w-full items-center gap-1 rounded border border-[#E8E0D0]/60 bg-white p-1 text-left transition-colors hover:border-[#D4AF37]/40 hover:bg-[#FFFCF5] cursor-pointer"
      title={campaign.name}
    >
      {campaign.coverImage ? (
        <img src={campaign.coverImage} alt="" className="h-4 w-5 shrink-0 rounded object-cover bg-slate-100" />
      ) : (
        <div className="h-4 w-5 shrink-0 rounded bg-gradient-to-br from-[#F0EDE6] to-[#E8E0D0]" />
      )}
      <span className="truncate text-[9px] font-medium leading-tight text-[#0B1B2B]">{campaign.name}</span>
    </button>
  );
}

/* ========== CampaignPopup: 浮框（不撑开格子，失焦关闭） ========== */

interface CampaignPopupProps {
  campaigns: SocialCampaign[];
  navigate: (path: string) => void;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
}

function CampaignPopup({ campaigns, navigate, onClose, anchorRef }: CampaignPopupProps) {
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        popupRef.current && !popupRef.current.contains(e.target as Node) &&
        anchorRef.current && !anchorRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    };
    const timer = setTimeout(() => document.addEventListener("mousedown", handleClickOutside), 50);
    return () => { clearTimeout(timer); document.removeEventListener("mousedown", handleClickOutside); };
  }, [onClose, anchorRef]);

  return (
    <div
      ref={popupRef}
      className="absolute z-50 w-[200px] rounded-lg border border-[#E8E0D0] bg-white shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
      style={{ top: "100%", left: 0, marginTop: 2 }}
    >
      <div className="max-h-[200px] overflow-y-auto p-1.5">
        {campaigns.map((c) => (
          <CampaignCard key={c.id} campaign={c} navigate={navigate} />
        ))}
      </div>
    </div>
  );
}

/* ========== PostCard: 帖子小卡片 ========== */

const CONTENT_TYPE_LABELS: Record<string, { label: string; icon: React.ReactNode; color: string; bgColor: string }> = {
  image_post: {
    label: "图文",
    icon: <FileText size={12} className="text-blue-600" />,
    color: "text-blue-600",
    bgColor: "bg-blue-50",
  },
  video_post: {
    label: "视频",
    icon: <Video size={12} className="text-rose-600" />,
    color: "text-rose-600",
    bgColor: "bg-rose-50",
  },
};

const PUBLISH_STATUS_STYLES = {
  publishing: {
    border: 'border-l-[5px] border-l-[#F59E0B]',
    bg: 'bg-[#FFFBEB]',
    dot: 'bg-[#F59E0B]',
  },
  published: {
    border: 'border-l-[5px] border-l-[#D4AF37]',
    bg: 'bg-[#FFFDF5]',
    dot: 'bg-[#22C55E]',
  },
  partial_failed: {
    border: 'border-l-[5px] border-l-[#F97316]',
    bg: 'bg-[#FFF7ED]',
    dot: 'bg-[#F97316]',
  },
  failed: {
    border: 'border-l-[5px] border-l-[#EF4444]',
    bg: 'bg-[#FFF5F5]',
    dot: 'bg-[#EF4444]',
  },
} as const;

function getPublishStatus(post: GeneratedContent) {
  return PUBLISH_STATUS_STYLES[post.publishStatus as keyof typeof PUBLISH_STATUS_STYLES] ?? null;
}

/** 格子内排序：发布中优先，其余按排期时间升序 */
function comparePostsInCell(a: GeneratedContent, b: GeneratedContent): number {
  const aPublishing = a.publishStatus === "publishing" ? 0 : 1;
  const bPublishing = b.publishStatus === "publishing" ? 0 : 1;
  if (aPublishing !== bPublishing) return aPublishing - bPublishing;
  const ta = effectivePostDate(a) ? new Date(effectivePostDate(a)!).getTime() : Number.POSITIVE_INFINITY;
  const tb = effectivePostDate(b) ? new Date(effectivePostDate(b)!).getTime() : Number.POSITIVE_INFINITY;
  return ta - tb;
}

function CalendarPostLegend() {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-4 rounded-xl border border-[#E8E0D0]/60 bg-[#FAFAF8] px-4 py-3">
      <span className="text-xs text-slate-500">图例：</span>
      {Object.entries(CONTENT_TYPE_LABELS).map(([key, info]) => (
        <div key={key} className="flex items-center gap-1.5">
          <span className={`rounded px-1 py-0.5 ${info.bgColor}`}>{info.icon}</span>
          <span className={`text-xs font-medium ${info.color}`}>{info.label}</span>
        </div>
      ))}
      <div className="flex items-center gap-1.5">
        <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
        <span className="text-xs font-medium text-[#D97706]">发布中</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
        <span className="text-xs font-medium text-[#16A34A]">已发布</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
        <span className="text-xs font-medium text-[#DC2626]">发布失败</span>
      </div>
    </div>
  );
}

function PostCard({ post, navigate, onPreview }: { post: GeneratedContent; navigate: (p: string) => void; onPreview?: () => void }) {
  const typeInfo = CONTENT_TYPE_LABELS[post.contentType] || CONTENT_TYPE_LABELS.image_post;
  const ps = getPublishStatus(post);
  const expired = isAutoPublishExpired({
    publishStatus: post.publishStatus,
    scheduledAt: post.scheduledAt,
  });
  return (
    <button
      onClick={() => {
        if (onPreview) onPreview();
        else navigate(`/customer/social/campaigns/${post.campaignId || ""}`);
      }}
      className={`group flex w-full items-center gap-1 rounded border border-[#E8E0D0]/60 p-1 text-left transition-colors hover:border-[#D4AF37]/40 hover:bg-[#FFFCF5] cursor-pointer ${ps ? `${ps.border} ${ps.bg}` : 'bg-white'}`}
      title={truncateText(post.textContent)}
    >
      <span className={`shrink-0 rounded px-0.5 ${typeInfo.bgColor}`}>{typeInfo.icon}</span>
      {ps && <span className={`shrink-0 h-1.5 w-1.5 rounded-full ${ps.dot}`} />}
      <span className="truncate text-[9px] font-medium leading-tight text-[#0B1B2B]">{truncateText(post.textContent) || "未命名"}</span>
      {expired && (
        <span className="shrink-0 rounded bg-slate-100 px-1 text-[8px] font-medium text-slate-500">已过期</span>
      )}
    </button>
  );
}

function formatListSchedule(iso: string | null | undefined): string {
  if (!iso) return "未排期";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "未排期";
  return `${d.getMonth() + 1}/${d.getDate()} ${formatTime(d)}`;
}

function compareByScheduledAt(a: GeneratedContent, b: GeneratedContent): number {
  const ta = effectivePostDate(a) ? new Date(effectivePostDate(a)!).getTime() : Number.POSITIVE_INFINITY;
  const tb = effectivePostDate(b) ? new Date(effectivePostDate(b)!).getTime() : Number.POSITIVE_INFINITY;
  return ta - tb;
}

/** 列表 tab 大号帖子行：视觉贴近格子内 PostCard，放大更易读 */
function PostListItem({
  post,
  campaignName,
  onPreview,
}: {
  post: GeneratedContent;
  campaignName?: string | null;
  onPreview: () => void;
}) {
  const typeInfo = CONTENT_TYPE_LABELS[post.contentType] || CONTENT_TYPE_LABELS.image_post;
  const ps = getPublishStatus(post);
  const expired = isAutoPublishExpired({
    publishStatus: post.publishStatus,
    scheduledAt: post.scheduledAt,
  });
  const title = truncateText(post.title || post.textContent, 160) || "未命名";
  return (
    <button
      type="button"
      onClick={onPreview}
      className={`group flex w-full items-start gap-3 rounded-xl border border-[#E8E0D0]/80 px-4 py-3.5 text-left transition-colors hover:border-[#D4AF37]/45 hover:bg-[#FFFCF5] cursor-pointer ${
        ps ? `${ps.border} ${ps.bg}` : "bg-white"
      }`}
      title={title}
    >
      <span className={`mt-0.5 shrink-0 rounded-md p-1.5 ${typeInfo.bgColor}`}>
        {post.contentType === "video_post" ? (
          <Video size={16} className="text-rose-600" />
        ) : (
          <FileText size={16} className="text-blue-600" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {ps && <span className={`h-2 w-2 shrink-0 rounded-full ${ps.dot}`} />}
          <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${typeInfo.bgColor} ${typeInfo.color}`}>
            {typeInfo.label}
          </span>
          <span className="text-sm font-semibold tabular-nums text-[#0B1B2B]">
            {formatListSchedule(post.scheduledAt)}
          </span>
          {post.publishStatus === "publishing" && (
            <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-xs font-medium text-[#D97706]">发布中</span>
          )}
          {expired && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-500">已过期</span>
          )}
        </div>
        <p className="mt-1.5 line-clamp-2 text-sm font-medium leading-snug text-[#0B1B2B]">{title}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {campaignName && (
            <span className="truncate text-xs text-slate-500">{campaignName}</span>
          )}
          {Array.isArray(post.platforms) && post.platforms.length > 0 && (
            <PlatformIconRow platforms={post.platforms} size={14} gap={4} />
          )}
        </div>
      </div>
    </button>
  );
}

interface PostListViewProps {
  posts: GeneratedContent[];
  campaigns: SocialCampaign[];
  emptyText: string;
  onPreview: (post: GeneratedContent) => void;
}

function PostListView({ posts, campaigns, emptyText, onPreview }: PostListViewProps) {
  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of campaigns) map.set(c.id, c.name);
    return map;
  }, [campaigns]);

  if (posts.length === 0) {
    return (
      <div className="flex min-h-[220px] items-center justify-center rounded-xl border border-dashed border-[#E8E0D0] bg-[#FCFAF7] px-6 py-10">
        <p className="text-sm text-slate-400">{emptyText}</p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {posts.map((post) => (
        <PostListItem
          key={post.id}
          post={post}
          campaignName={post.campaignId ? nameById.get(post.campaignId) : null}
          onPreview={() => onPreview(post)}
        />
      ))}
    </div>
  );
}

function formatCampaignDateRange(start: string | null, end: string | null): string {
  if (!start && !end) return "未设置日期";
  const fmt = (iso: string | null) => {
    if (!iso) return "?";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "?";
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };
  return `${fmt(start)} – ${fmt(end)}`;
}

type CalendarCampaignListItem = GeneratingCampaign | RecentPublishedCampaign;

/** 列表 tab 大号活动行：贴近活动格子卡片，放大更易读 */
function CampaignListItem({
  campaign,
  variant,
  onOpen,
}: {
  campaign: CalendarCampaignListItem;
  variant: "generating" | "recentPublished";
  onOpen: () => void;
}) {
  const isGenerating = variant === "generating";
  const gen = isGenerating ? (campaign as GeneratingCampaign) : null;
  const recent = !isGenerating ? (campaign as RecentPublishedCampaign) : null;
  const count = isGenerating ? (gen?.generatingCount ?? 0) : (recent?.recentPublishCount ?? 0);

  return (
    <button
      type="button"
      onClick={onOpen}
      className={`group flex w-full items-start gap-3 rounded-xl border border-[#E8E0D0]/80 px-4 py-3.5 text-left transition-colors hover:border-[#D4AF37]/45 hover:bg-[#FFFCF5] cursor-pointer ${
        isGenerating
          ? "border-l-[5px] border-l-[#3B82F6] bg-[#EFF6FF]"
          : "border-l-[5px] border-l-[#D4AF37] bg-[#FFFDF5]"
      }`}
      title={campaign.name}
    >
      {campaign.coverImage ? (
        <img
          src={campaign.coverImage}
          alt=""
          className="mt-0.5 h-12 w-16 shrink-0 rounded-md object-cover bg-slate-100"
        />
      ) : (
        <div className="mt-0.5 h-12 w-16 shrink-0 rounded-md bg-gradient-to-br from-[#F0EDE6] to-[#E8E0D0]" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {isGenerating ? (
            <Loader2 size={14} className="shrink-0 animate-spin text-[#2563EB]" />
          ) : (
            <CheckCircle2 size={14} className="shrink-0 text-[#16A34A]" />
          )}
          <span
            className={`rounded px-1.5 py-0.5 text-xs font-medium ${
              isGenerating ? "bg-blue-100 text-blue-700" : "bg-[#FEF3C7] text-[#B8960C]"
            }`}
          >
            {isGenerating ? "生成中" : "已发布"}
          </span>
          {count > 0 && (
            <span className="text-xs font-medium tabular-nums text-slate-500">{count} 帖</span>
          )}
          <span className="text-sm font-semibold tabular-nums text-[#0B1B2B]">
            {isGenerating
              ? formatCampaignDateRange(campaign.startDate, campaign.endDate)
              : formatListSchedule(recent?.recentPublishedAt ?? null)}
          </span>
        </div>
        <p className="mt-1.5 line-clamp-2 text-sm font-medium leading-snug text-[#0B1B2B]">{campaign.name}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {campaign.goal && (
            <span className="truncate text-xs text-slate-500">{truncateText(campaign.goal, 80)}</span>
          )}
          {Array.isArray(campaign.platforms) && campaign.platforms.length > 0 && (
            <PlatformIconRow platforms={campaign.platforms} size={14} gap={4} />
          )}
        </div>
      </div>
    </button>
  );
}

interface CampaignListViewProps {
  campaigns: CalendarCampaignListItem[];
  variant: "generating" | "recentPublished";
  emptyText: string;
  onOpen: (campaign: CalendarCampaignListItem) => void;
}

function CampaignListView({ campaigns, variant, emptyText, onOpen }: CampaignListViewProps) {
  if (campaigns.length === 0) {
    return (
      <div className="flex min-h-[220px] items-center justify-center rounded-xl border border-dashed border-[#E8E0D0] bg-[#FCFAF7] px-6 py-10">
        <p className="text-sm text-slate-400">{emptyText}</p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {campaigns.map((campaign) => (
        <CampaignListItem
          key={campaign.id}
          campaign={campaign}
          variant={variant}
          onOpen={() => onOpen(campaign)}
        />
      ))}
    </div>
  );
}

/* ========== PostPopup: 帖子浮框 ========== */

interface PostPopupProps {
  posts: GeneratedContent[];
  navigate: (path: string) => void;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  onPreview?: (post: GeneratedContent) => void;
}

function PostPopup({ posts, navigate, onClose, anchorRef, onPreview }: PostPopupProps) {
  const popupRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node) && anchorRef.current && !anchorRef.current.contains(e.target as Node)) { onClose(); }
    };
    const timer = setTimeout(() => document.addEventListener("mousedown", handleClickOutside), 50);
    return () => { clearTimeout(timer); document.removeEventListener("mousedown", handleClickOutside); };
  }, [onClose, anchorRef]);
  return (
    <div ref={popupRef} className="absolute z-50 w-[200px] rounded-lg border border-[#E8E0D0] bg-white shadow-[0_8px_24px_rgba(0,0,0,0.12)]" style={{ top: "100%", left: 0, marginTop: 2 }}>
      <div className="max-h-[200px] overflow-y-auto p-1.5">{posts.map((p) => (<PostCard key={p.id} post={p} navigate={navigate} onPreview={() => { onClose(); onPreview?.(p); }} />))}</div>
    </div>
  );
}

/* ========== PostMonthView: 月视图（帖子） ========== */

interface PostMonthViewProps {
  monthDays: Date[];
  currentDate: Date;
  now: Date;
  getPostsForDay: (day: Date) => GeneratedContent[];
  navigate: (path: string) => void;
  onPreview?: (post: GeneratedContent) => void;
}

const POST_POPUP_KEY = "calendar-post-popup";

function PostMonthView({ monthDays, currentDate, now, getPostsForDay, navigate, onPreview }: PostMonthViewProps) {
  const [popupDay, setPopupDay] = useState<string | null>(null);
  const [popupPosts, setPopupPosts] = useState<GeneratedContent[]>([]);
  const popupAnchorRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem(POST_POPUP_KEY);
    if (saved) {
      try {
        const { dateStr, postIds } = JSON.parse(saved);
        const day = monthDays.find((d) => dayKey(d) === dateStr);
        if (day) {
          const all = getPostsForDay(day);
          const restored = postIds.map((id: string) => all.find((p) => p.id === id)).filter(Boolean);
          if (restored.length > 0) { setPopupDay(dateStr); setPopupPosts(restored); }
        }
      } catch { /* ignore */ }
      sessionStorage.removeItem(POST_POPUP_KEY);
    }
  }, [monthDays, getPostsForDay]);

  const openPopup = (day: Date, all: GeneratedContent[]) => {
    const key = dayKey(day);
    sessionStorage.setItem(POST_POPUP_KEY, JSON.stringify({ dateStr: key, postIds: all.map((p) => p.id) }));
    setPopupDay(key); setPopupPosts(all);
  };
  const closePopup = () => { setPopupDay(null); setPopupPosts([]); };
  const handleNavigate = (path: string) => {
    if (popupDay) sessionStorage.setItem(POST_POPUP_KEY, JSON.stringify({ dateStr: popupDay, postIds: popupPosts.map((p) => p.id) }));
    navigate(path);
  };

  return (
    <div>
      <div className="grid grid-cols-7 border-b border-[#E8E0D0]">
        {WEEKDAY_LABELS.map((label) => (<div key={label} className="p-2 text-center text-xs font-medium text-slate-400">{label}</div>))}
      </div>
      <div className="grid grid-cols-7">
        {monthDays.map((day, idx) => {
          const isCurrentMonth = day.getMonth() === currentDate.getMonth();
          const isToday = isSameDay(day, now);
          const posts = [...getPostsForDay(day)].sort(comparePostsInCell);
          const dk = dayKey(day);
          const showPopup = popupDay === dk;
          return (
            <div key={idx} className="relative h-[108px] border-b border-r border-[#E8E0D0]/40 p-1.5"
              style={{ backgroundColor: !isCurrentMonth ? "#FCFAF7" : isToday ? "#FFF8E8" : undefined }}>
              <p className={`text-xs font-semibold ${isToday ? "text-[#D4AF37]" : isCurrentMonth ? "text-[#0B1B2B]" : "text-slate-300"}`}>{day.getDate()}</p>
              {posts.length > 0 && (
                <div className="mt-1 space-y-0.5">
                  {posts.length <= 3 ? (
                    posts.map((p) => (
                      <PostCard key={p.id} post={p} navigate={navigate} onPreview={() => onPreview?.(p)} />
                    ))
                  ) : (
                    <>
                      {posts.slice(0, 2).map((p) => (
                        <PostCard key={p.id} post={p} navigate={navigate} onPreview={() => onPreview?.(p)} />
                      ))}
                      <button ref={showPopup ? popupAnchorRef : undefined}
                        onClick={() => showPopup ? closePopup() : openPopup(day, posts.slice(2))}
                        className={`flex w-full items-center justify-center rounded border p-1 h-[24px] text-[9px] font-medium cursor-pointer transition-colors ${showPopup ? "border-[#D4AF37]/50 bg-[#FFF8E8] text-[#B8960C]" : "border-dashed border-[#E8E0D0] text-slate-400 hover:border-[#D4AF37]/40 hover:text-[#B8960C]"}`}>
                        +{posts.length - 2} 更多
                      </button>
                    </>
                  )}
                </div>
              )}
              {showPopup && <PostPopup posts={popupPosts} navigate={handleNavigate} onClose={closePopup} anchorRef={popupAnchorRef} onPreview={onPreview} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ========== CampaignMonthView: 活动视图 ========== */

interface CampaignMonthViewProps {
  monthDays: Date[];
  currentDate: Date;
  now: Date;
  getCampaignsForDay: (day: Date) => SocialCampaign[];
  navigate: (path: string) => void;
}

function CampaignMonthView({
  monthDays,
  currentDate,
  now,
  getCampaignsForDay,
  navigate,
}: CampaignMonthViewProps) {
  const [popupDay, setPopupDay] = useState<string | null>(null);
  const [popupCampaigns, setPopupCampaigns] = useState<SocialCampaign[]>([]);
  const popupAnchorRef = useRef<HTMLButtonElement>(null);

  // 从详情返回时恢复 popup 状态
  useEffect(() => {
    const saved = sessionStorage.getItem(POPUP_SESSION_KEY);
    if (saved) {
      try {
        const { dateStr, campaignIds } = JSON.parse(saved);
        const day = monthDays.find((d) => dayKey(d) === dateStr);
        if (day) {
          const all = getCampaignsForDay(day);
          const restored = campaignIds.map((id: string) => all.find((c) => c.id === id)).filter(Boolean);
          if (restored.length > 0) { setPopupDay(dateStr); setPopupCampaigns(restored); }
        }
      } catch { /* ignore */ }
      sessionStorage.removeItem(POPUP_SESSION_KEY);
    }
  }, [monthDays, getCampaignsForDay]);

  const openPopup = (day: Date, all: SocialCampaign[]) => {
    const key = dayKey(day);
    sessionStorage.setItem(POPUP_SESSION_KEY, JSON.stringify({ dateStr: key, campaignIds: all.map((c) => c.id) }));
    setPopupDay(key);
    setPopupCampaigns(all);
  };

  const closePopup = () => { setPopupDay(null); setPopupCampaigns([]); };

  const handleNavigate = (path: string) => {
    if (popupDay) {
      sessionStorage.setItem(POPUP_SESSION_KEY, JSON.stringify({
        dateStr: popupDay,
        campaignIds: popupCampaigns.map((c) => c.id),
      }));
    }
    navigate(path);
  };

  return (
    <div>
      <div className="grid grid-cols-7 border-b border-[#E8E0D0]">
        {WEEKDAY_LABELS.map((label) => (
          <div key={label} className="p-2 text-center text-xs font-medium text-slate-400">{label}</div>
        ))}
      </div>

      <div className="grid grid-cols-7">
        {monthDays.map((day, idx) => {
          const isCurrentMonth = day.getMonth() === currentDate.getMonth();
          const isToday = isSameDay(day, now);
          const campaigns = [...getCampaignsForDay(day)].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          const dk = dayKey(day);
          const showPopup = popupDay === dk;

          return (
            <div
              key={idx}
              className="relative h-[108px] border-b border-r border-[#E8E0D0]/40 p-1.5"
              style={{ backgroundColor: !isCurrentMonth ? "#FCFAF7" : isToday ? "#FFF8E8" : undefined }}
            >
              <p className={`text-xs font-semibold ${isToday ? "text-[#D4AF37]" : isCurrentMonth ? "text-[#0B1B2B]" : "text-slate-300"}`}>
                {day.getDate()}
              </p>

              {campaigns.length > 0 && (
                <div className="mt-1 space-y-0.5">
                  {campaigns.length <= 3 ? (
                    campaigns.map((c) => (
                      <CampaignCard key={c.id} campaign={c} navigate={handleNavigate} />
                    ))
                  ) : (
                    <>
                      <CampaignCard campaign={campaigns[0]} navigate={handleNavigate} />
                      <CampaignCard campaign={campaigns[1]} navigate={handleNavigate} />
                      <button
                        ref={showPopup ? popupAnchorRef : undefined}
                        onClick={() => showPopup ? closePopup() : openPopup(day, campaigns.slice(2))}
                        className={`flex w-full items-center justify-center rounded border p-1 h-[24px] text-[9px] font-medium cursor-pointer transition-colors ${
                          showPopup
                            ? "border-[#D4AF37]/50 bg-[#FFF8E8] text-[#B8960C]"
                            : "border-dashed border-[#E8E0D0] text-slate-400 hover:border-[#D4AF37]/40 hover:text-[#B8960C]"
                        }`}
                      >
                        +{campaigns.length - 2} 更多
                      </button>
                    </>
                  )}
                </div>
              )}

              {showPopup && (
                <CampaignPopup
                  campaigns={popupCampaigns}
                  navigate={handleNavigate}
                  onClose={closePopup}
                  anchorRef={popupAnchorRef}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ========== Main Page ========== */

const VIEW_MODE_KEY = "calendar-view-mode";

export default function SocialCalendarPage() {
  const navigate = useNavigate();
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    // 默认「活动视图」：营销日历主场景是活动排期，不是帖子周视图
    return normalizeViewMode(sessionStorage.getItem(VIEW_MODE_KEY));
  });
  const [currentDate, setCurrentDate] = useState(new Date());
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [calendarData, setCalendarData] = useState<CalendarData>({ campaigns: [], generatedContents: [] });
  const [generatingCampaigns, setGeneratingCampaigns] = useState<GeneratingCampaign[]>([]);
  const [recentPublishedCampaigns, setRecentPublishedCampaigns] = useState<RecentPublishedCampaign[]>([]);
  const [previewPost, setPreviewPost] = useState<GeneratedContent | null>(null);
  const [automation, setAutomation] = useState<SocialAutomationSettings | null>(null);
  const [savingAutoGenerate, setSavingAutoGenerate] = useState(false);
  const [savingAutoPublish, setSavingAutoPublish] = useState(false);
  /** 周视图小时格子「+N 更多」浮层：key = `${dayKey}-${hour}` */
  const [weekPopupKey, setWeekPopupKey] = useState<string | null>(null);
  const [weekPopupPosts, setWeekPopupPosts] = useState<GeneratedContent[]>([]);
  const weekPopupAnchorRef = useRef<HTMLButtonElement>(null);

  const handleOpenPostPreview = async (gc: GeneratedContent) => {
    // 未成稿排期项 id 为 prompt:xxx。优先解析已有成稿再打开预览；没有成稿再落到活动里对应提示词
    if (String(gc.id || "").startsWith("prompt:")) {
      const promptId = String(gc.promptId || gc.id.slice("prompt:".length)).trim();
      const fromCalendar = calendarData.generatedContents.find(
        (p) => p.promptId === promptId && !String(p.id || "").startsWith("prompt:"),
      );
      if (fromCalendar) {
        setPreviewPost(fromCalendar);
        return;
      }
      if (gc.campaignId && promptId) {
        try {
          const list = await getGeneratedContents(gc.campaignId);
          const found = list.find((p) => p.promptId === promptId);
          if (found) {
            setPreviewPost(found);
            return;
          }
        } catch {
          /* 回退活动页 */
        }
        toast.info("该排期尚未生成帖子，已定位到对应提示词");
        navigate(
          `/customer/social/campaigns/${encodeURIComponent(gc.campaignId)}?promptId=${encodeURIComponent(promptId)}`,
        );
        return;
      }
    }
    setPreviewPost(gc);
  };

  const weekStart = useMemo(() => getWeekStart(currentDate), [currentDate]);
  const weekDays = useMemo(() => getWeekDays(weekStart), [weekStart]);
  const monthYear = useMemo(() => ({ year: currentDate.getFullYear(), month: currentDate.getMonth() }), [currentDate]);
  const monthDays = useMemo(() => getMonthDays(monthYear.year, monthYear.month), [monthYear]);

  // 保存 viewMode 到 sessionStorage
  useEffect(() => {
    sessionStorage.setItem(VIEW_MODE_KEY, viewMode);
  }, [viewMode]);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      if (viewMode === "generating") {
        setGeneratingCampaigns(await getGeneratingCampaigns());
        return;
      }
      if (viewMode === "recentPublished") {
        setRecentPublishedCampaigns(await getRecentPublishedCampaigns());
        return;
      }
      let start: Date, end: Date;
      if (viewMode === "week") {
        start = new Date(weekDays[0]);
        end = new Date(weekDays[6]);
        end.setHours(23, 59, 59, 999);
      } else if (isListViewMode(viewMode)) {
        // 列表 tab：拉近 30 天窗，保证活动名与「发布中」跨日帖都能拿到；列表再按规则过滤
        start = new Date();
        start.setDate(start.getDate() - 30);
        start.setHours(0, 0, 0, 0);
        end = new Date();
        end.setDate(end.getDate() + 1);
        end.setHours(23, 59, 59, 999);
      } else {
        start = new Date(monthDays[0]);
        end = new Date(monthDays[monthDays.length - 1]);
        end.setHours(23, 59, 59, 999);
      }
      setCalendarData(await getCalendar(start, end));
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载日历失败");
    } finally {
      setIsLoading(false);
    }
  }, [viewMode, weekDays, monthDays]);

  useEffect(() => { void loadData(); }, [loadData]);

  useEffect(() => {
    void getSocialAutomationSettings()
      .then(setAutomation)
      .catch(() => {
        /* 开关非阻塞；失败时保持 null 不展示可改态 */
      });
  }, []);

  const toggleAutoGenerate = async (next: boolean) => {
    if (!automation || savingAutoGenerate) return;
    setSavingAutoGenerate(true);
    const prev = automation;
    setAutomation({ ...automation, autoGenerateEnabled: next });
    try {
      const updated = await patchSocialAutomationSettings({ autoGenerateEnabled: next });
      setAutomation(updated);
      toast.success(next ? "已开启自动生成帖子" : "已关闭自动生成帖子");
    } catch (err) {
      setAutomation(prev);
      toast.error(err instanceof Error ? err.message : "更新失败");
    } finally {
      setSavingAutoGenerate(false);
    }
  };

  const toggleAutoPublish = async (next: boolean) => {
    if (!automation || savingAutoPublish) return;
    setSavingAutoPublish(true);
    const prev = automation;
    setAutomation({ ...automation, autoPublishEnabled: next });
    try {
      const updated = await patchSocialAutomationSettings({ autoPublishEnabled: next });
      setAutomation(updated);
      toast.success(next ? "已开启自动发布" : "已关闭自动发布");
    } catch (err) {
      setAutomation(prev);
      toast.error(err instanceof Error ? err.message : "更新失败");
    } finally {
      setSavingAutoPublish(false);
    }
  };

  const navigatePrev = () => {
    const d = new Date(currentDate);
    if (viewMode === "week") d.setDate(d.getDate() - 7); else d.setMonth(d.getMonth() - 1);
    setCurrentDate(d);
  };
  const navigateNext = () => {
    const d = new Date(currentDate);
    if (viewMode === "week") d.setDate(d.getDate() + 7); else d.setMonth(d.getMonth() + 1);
    setCurrentDate(d);
  };
  const navigateToday = () => setCurrentDate(new Date());

  const getPostsForDay = (day: Date): GeneratedContent[] =>
    calendarData.generatedContents.filter((p) => {
      const d = effectivePostDate(p);
      return d && isSameDay(new Date(d), day);
    });

  const getCampaignsForDay = (day: Date): SocialCampaign[] =>
    calendarData.campaigns.filter((c) => c.startDate && isSameDay(new Date(c.startDate), day));

  const now = new Date();
  const currentHour = now.getHours();

  const todayKey = dayKey(now);

  const todayPosts = useMemo(() => {
    const today = new Date();
    return calendarData.generatedContents
      .filter((p) => {
        if (p.publishStatus === "publishing") return false;
        const d = effectivePostDate(p);
        return d && isSameDay(new Date(d), today);
      })
      .sort(compareByScheduledAt);
  }, [calendarData.generatedContents, todayKey]);

  /** 当前−5min … 当前+3h 将发布的帖子（不含正在发布） */
  const soonPosts = useMemo(() => {
    const nowMs = Date.now();
    const t0 = nowMs - SOON_LOOKBACK_MS;
    const t1 = nowMs + SOON_AHEAD_MS;
    return calendarData.generatedContents
      .filter((p) => {
        if (p.publishStatus === "publishing") return false;
        const raw = effectivePostDate(p);
        if (!raw) return false;
        const t = new Date(raw).getTime();
        if (Number.isNaN(t)) return false;
        return t >= t0 && t <= t1;
      })
      .sort(compareByScheduledAt);
  }, [calendarData.generatedContents]);

  const publishingPosts = useMemo(() => {
    return calendarData.generatedContents
      .filter((p) => p.publishStatus === "publishing")
      .sort(compareByScheduledAt);
  }, [calendarData.generatedContents]);

  const pageTitle = useMemo(() => {
    if (viewMode === "generating") {
      return generatingCampaigns.length > 0
        ? `${generatingCampaigns.length} 个活动正在生成`
        : "暂无正在生成的活动";
    }
    if (viewMode === "today") {
      return `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 · 今日排期`;
    }
    if (viewMode === "soon") {
      return soonPosts.length > 0
        ? `近 5 分钟～未来 3 小时 · ${soonPosts.length} 条`
        : "近 5 分钟～未来 3 小时暂无排期";
    }
    if (viewMode === "publishing") {
      return publishingPosts.length > 0 ? `${publishingPosts.length} 条发布中` : "暂无发布中的帖子";
    }
    if (viewMode === "recentPublished") {
      return recentPublishedCampaigns.length > 0
        ? `近 3 小时内 · ${recentPublishedCampaigns.length} 个活动`
        : "近 3 小时内暂无发布";
    }
    if (viewMode === "week") {
      const end = new Date(weekDays[6]);
      return `${formatShortDate(weekDays[0])} – ${formatShortDate(end)} ${end.getFullYear()}`;
    }
    return `${currentDate.getFullYear()}年 ${currentDate.getMonth() + 1}月`;
  }, [
    viewMode,
    weekDays,
    currentDate,
    todayKey,
    generatingCampaigns.length,
    recentPublishedCampaigns.length,
    soonPosts.length,
    publishingPosts.length,
  ]);

  if (isLoading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#0B1B2B]" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#0B1B2B]">营销日历</h1>
          <p className="mt-0.5 text-sm text-slate-500">{pageTitle}</p>
        </div>
        <div className="flex items-center gap-4">
          {automation && (
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <span>自动发布</span>
                <Switch
                  checked={automation.autoPublishEnabled}
                  disabled={savingAutoPublish}
                  onCheckedChange={(v) => void toggleAutoPublish(v)}
                />
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <span>自动生成帖子</span>
                <Switch
                  checked={automation.autoGenerateEnabled}
                  disabled={savingAutoGenerate}
                  onCheckedChange={(v) => void toggleAutoGenerate(v)}
                />
              </label>
            </div>
          )}
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-[#E8E0D0] bg-[#FCFAF7] p-0.5 text-xs font-medium text-slate-500">
              {CALENDAR_VIEW_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setViewMode(m)}
                  className={`rounded-md px-3 py-1.5 transition-colors ${viewMode === m ? "bg-[#0B1B2B] text-white" : "hover:text-slate-700"}`}
                >
                  {VIEW_MODE_LABELS[m]}
                </button>
              ))}
            </div>
            <div className="h-5 w-px bg-[#E8E0D0]" aria-hidden />
            <div className="flex rounded-lg border border-[#E8E0D0] bg-[#FCFAF7] p-0.5 text-xs font-medium text-slate-500">
              {LIST_VIEW_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setViewMode(m)}
                  className={`rounded-md px-3 py-1.5 transition-colors ${viewMode === m ? "bg-[#0B1B2B] text-white" : "hover:text-slate-700"}`}
                >
                  {VIEW_MODE_LABELS[m]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 shrink-0 text-red-500" size={18} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-red-800">加载失败</p>
              <p className="mt-1 text-sm leading-6 text-red-700">{error}</p>
            </div>
            <button onClick={() => setError(null)} className="text-red-400 hover:text-red-600"><X size={16} /></button>
          </div>
        </div>
      )}

      <section className="rounded-2xl border border-[#E8E0D0] bg-white p-4">
        {isCalendarViewMode(viewMode) && (
          <div className="flex items-center justify-center gap-2">
            <button onClick={navigatePrev} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E0D0] bg-[#FCFAF7] text-slate-600 hover:border-[#D4AF37]/35 hover:text-[#8B6A1C]">
              <ChevronLeft size={16} />
            </button>
            <button onClick={navigateToday} className="rounded-lg border border-[#E8E0D0] bg-white px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-[#FCFAF7]">今天</button>
            <button onClick={navigateNext} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E0D0] bg-[#FCFAF7] text-slate-600 hover:border-[#D4AF37]/35 hover:text-[#8B6A1C]">
              <ChevronRight size={16} />
            </button>
          </div>
        )}

        {viewMode === "generating" && (
          <CampaignListView
            variant="generating"
            campaigns={generatingCampaigns}
            emptyText="当前没有正在生成内容的活动"
            onOpen={(c) => navigate(`/customer/social/campaigns/${c.id}`)}
          />
        )}

        {viewMode === "today" && (
          <PostListView
            posts={todayPosts}
            campaigns={calendarData.campaigns}
            emptyText="今天没有计划中的帖子"
            onPreview={(p) => void handleOpenPostPreview(p)}
          />
        )}

        {viewMode === "soon" && (
          <PostListView
            posts={soonPosts}
            campaigns={calendarData.campaigns}
            emptyText="近 5 分钟～未来 3 小时没有即将发布的帖子"
            onPreview={(p) => void handleOpenPostPreview(p)}
          />
        )}

        {viewMode === "publishing" && (
          <PostListView
            posts={publishingPosts}
            campaigns={calendarData.campaigns}
            emptyText="当前没有正在发布的帖子"
            onPreview={(p) => void handleOpenPostPreview(p)}
          />
        )}

        {viewMode === "recentPublished" && (
          <CampaignListView
            variant="recentPublished"
            campaigns={recentPublishedCampaigns}
            emptyText="近 3 小时内没有完成发布的活动"
            onOpen={(c) => navigate(`/customer/social/campaigns/${c.id}`)}
          />
        )}

        {viewMode === "week" && (
          <div className="mt-5 overflow-x-auto">
            <div className="min-w-[700px]">
              <div className="grid grid-cols-8 border-b border-[#E8E0D0]">
                <div className="border-r border-[#E8E0D0] p-2 text-center text-xs text-slate-400">时间</div>
                {weekDays.map((day, i) => {
                  const isToday = isSameDay(day, now);
                  return (
                    <div key={i} className={`border-r border-[#E8E0D0] p-2 text-center last:border-r-0 ${isToday ? "bg-[#FFF8E8]" : ""}`}>
                      <p className="text-xs text-slate-400">{WEEKDAY_LABELS[i]}</p>
                      <p className={`text-sm font-semibold ${isToday ? "text-[#D4AF37]" : "text-[#0B1B2B]"}`}>{day.getDate()}</p>
                    </div>
                  );
                })}
              </div>
              {HOUR_LABELS.map((label, hourIdx) => (
                <div key={hourIdx} className={`grid grid-cols-8 border-b border-[#E8E0D0]/40 ${hourIdx === 12 ? "!border-b-2 !border-b-[#D4AF37]/60" : ""}`}>
                  <div className="border-r border-[#E8E0D0] p-1.5 text-center text-[11px] text-slate-400">{label}</div>
                  {weekDays.map((day, dayIdx) => {
                    const isToday = isSameDay(day, now) && hourIdx === currentHour;
                    const posts = getPostsForDay(day)
                      .filter((p) => {
                        const d = effectivePostDate(p);
                        return d && new Date(d).getHours() === hourIdx;
                      })
                      .sort(comparePostsInCell);
                    const cellKey = `${dayKey(day)}-${hourIdx}`;
                    const showWeekPopup = weekPopupKey === cellKey;
                    return (
                      <div key={dayIdx} className={`relative border-r border-[#E8E0D0]/40 p-1 last:border-r-0 ${isToday ? "bg-[#FFF8E8]/50" : ""}`} style={{ minHeight: "78px" }}>
                        {posts.length <= 2 ? (
                          posts.map((post) => {
                            const typeInfo = CONTENT_TYPE_LABELS[post.contentType] || CONTENT_TYPE_LABELS.image_post;
                            const ps = getPublishStatus(post);
                            const expired = isAutoPublishExpired({
                              publishStatus: post.publishStatus,
                              scheduledAt: post.scheduledAt,
                            });
                            return (
                              <button key={post.id}
                                onClick={() => void handleOpenPostPreview(post)}
                                className={`mt-0.5 flex w-full items-center gap-1 rounded border border-[#E8E0D0]/60 px-1.5 py-1 text-left transition-colors hover:border-[#D4AF37]/40 hover:bg-[#FFFCF5] cursor-pointer ${ps ? `${ps.border} ${ps.bg}` : 'bg-white'}`}
                                title={truncateText(post.textContent)}>
                                <span className={`shrink-0 rounded p-0.5 ${typeInfo.bgColor}`}>{typeInfo.icon}</span>
                                {ps && <span className={`shrink-0 h-1.5 w-1.5 rounded-full ${ps.dot}`} />}
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-[9px] font-medium leading-tight text-[#0B1B2B]">{truncateText(post.textContent) || "未命名"}</p>
                                  {Array.isArray(post.platforms) && post.platforms.length > 0 && (
                                    <div className="mt-0.5 flex flex-wrap gap-0.5">
                                      {post.platforms.map((p) => (<PlatformIcon key={p} platform={p} size={10} />))}
                                    </div>
                                  )}
                                </div>
                                {expired && (
                                  <span className="shrink-0 rounded bg-slate-100 px-1 text-[8px] font-medium text-slate-500">已过期</span>
                                )}
                              </button>
                            );
                          })
                        ) : (
                          <>
                            {(() => {
                              const post = posts[0];
                              const typeInfo = CONTENT_TYPE_LABELS[post.contentType] || CONTENT_TYPE_LABELS.image_post;
                              const ps = getPublishStatus(post);
                              const expired = isAutoPublishExpired({
                                publishStatus: post.publishStatus,
                                scheduledAt: post.scheduledAt,
                              });
                              return (
                                <button key={post.id}
                                  onClick={() => void handleOpenPostPreview(post)}
                                  className={`mt-0.5 flex w-full items-center gap-1 rounded border border-[#E8E0D0]/60 px-1.5 py-1 text-left transition-colors hover:border-[#D4AF37]/40 hover:bg-[#FFFCF5] cursor-pointer ${ps ? `${ps.border} ${ps.bg}` : 'bg-white'}`}
                                  title={truncateText(post.textContent)}>
                                  <span className={`shrink-0 rounded p-0.5 ${typeInfo.bgColor}`}>{typeInfo.icon}</span>
                                  {ps && <span className={`shrink-0 h-1.5 w-1.5 rounded-full ${ps.dot}`} />}
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-[9px] font-medium leading-tight text-[#0B1B2B]">{truncateText(post.textContent) || "未命名"}</p>
                                    {Array.isArray(post.platforms) && post.platforms.length > 0 && (
                                      <div className="mt-0.5 flex flex-wrap gap-0.5">
                                        {post.platforms.map((p) => (<PlatformIcon key={p} platform={p} size={10} />))}
                                      </div>
                                    )}
                                  </div>
                                  {expired && (
                                    <span className="shrink-0 rounded bg-slate-100 px-1 text-[8px] font-medium text-slate-500">已过期</span>
                                  )}
                                </button>
                              );
                            })()}
                            <button
                              ref={showWeekPopup ? weekPopupAnchorRef : undefined}
                              type="button"
                              onClick={() => {
                                if (showWeekPopup) {
                                  setWeekPopupKey(null);
                                  setWeekPopupPosts([]);
                                  return;
                                }
                                setWeekPopupKey(cellKey);
                                setWeekPopupPosts(posts.slice(1));
                              }}
                              className={`flex w-full items-center justify-center rounded border border-dashed p-0.5 mt-0.5 h-[18px] text-[9px] font-medium cursor-pointer transition-colors ${
                                showWeekPopup
                                  ? "border-[#D4AF37]/50 bg-[#FFF8E8] text-[#B8960C]"
                                  : "border-[#E8E0D0] text-slate-400 hover:border-[#D4AF37]/40 hover:text-[#B8960C]"
                              }`}
                            >
                              +{posts.length - 1} 更多
                            </button>
                          </>
                        )}
                        {showWeekPopup && (
                          <PostPopup
                            posts={weekPopupPosts}
                            navigate={navigate}
                            onClose={() => {
                              setWeekPopupKey(null);
                              setWeekPopupPosts([]);
                            }}
                            anchorRef={weekPopupAnchorRef}
                            onPreview={(p) => {
                              setWeekPopupKey(null);
                              setWeekPopupPosts([]);
                              void handleOpenPostPreview(p);
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <CalendarPostLegend />
          </div>
        )}

        {viewMode === "month" && (
          <div className="mt-5">
            <PostMonthView
              monthDays={monthDays}
              currentDate={currentDate}
              now={now}
              getPostsForDay={getPostsForDay}
              navigate={navigate}
              onPreview={handleOpenPostPreview}
            />
            <CalendarPostLegend />
          </div>
        )}

        {viewMode === "campaigns" && (
          <div className="mt-5">
            <CampaignMonthView
              monthDays={monthDays}
              currentDate={currentDate}
              now={now}
              getCampaignsForDay={getCampaignsForDay}
              navigate={navigate}
            />
          </div>
        )}
      </section>

      {previewPost && (
        <GeneratedContentPreviewModal
          content={previewPost}
          allContents={calendarData.generatedContents}
          campaign={calendarData.campaigns.find((c) => c.id === previewPost.campaignId) || null}
          onClose={() => setPreviewPost(null)}
          onNavigate={() => {}}
          onContentUpdate={(updated) => {
            setCalendarData((prev) => ({
              ...prev,
              generatedContents: prev.generatedContents.map((gc) => gc.id === updated.id ? updated : gc),
            }));
            setPreviewPost((prev) => prev?.id === updated.id ? updated : prev);
          }}
          strategy={null}
        />
      )}
    </div>
  );
}
