"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Edit3,
  Eye,
  FileText,
  Globe,
  Link2,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Target,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  dateStringToAppTimeZoneDate,
  formatDateInAppTimeZone,
  getAppTimeZone,
} from "@/lib/timezone";
import {
  getCampaigns,
  createCampaign,
  deleteCampaign,
  fetchWebpageContent,
  parseUploadedFile,
  getStrategies,
  deleteStrategy,
  aiGenerateCampaignName,
  aiGenerateCampaignTheme,
  aiGenerateCampaignAudience,
  type SocialCampaign,
  type MarketingStrategy,
  type WebpageFetchResult,
  type FileParseResult,
  type ContentVolumeItem,
  CONTENT_TYPE_LABELS,
} from "@/lib/social/python-client";
import {
  listAccountGroups,
  type SocialAccountGroup,
} from "@/lib/social/browser-integration-client";
import { StrategyFormModal } from "@/components/social/strategy-form-modal";
import { ResourceContentViewer, ViewContentButton } from "@/components/social/resource-content-viewer";
import { PlatformIcon, PlatformIconRow } from "@/components/social/platform-icon";
import { DateTimePicker } from "@/components/ui/datetime-picker";
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog";

type CampaignStatus = "draft" | "pending" | "upcoming" | "active" | "ended";

const STATUS_MAP: Record<CampaignStatus, { label: string; color: string }> = {
  draft: { label: "未排期", color: "bg-slate-100 text-slate-500" },
  pending: { label: "未开始", color: "bg-amber-50 text-amber-700" },
  upcoming: { label: "即将开始", color: "bg-violet-50 text-violet-600" },
  active: { label: "进行中", color: "bg-emerald-50 text-emerald-600" },
  ended: { label: "已结束", color: "bg-slate-50 text-slate-500" },
};

type ListTab = "recent" | "all" | "pending" | "upcoming" | "active" | "draft" | "ended";

function listTabToStatus(tab: ListTab): string | undefined {
  if (tab === "recent") return "recent";
  if (tab === "all") return undefined;
  return tab;
}

// Platform groups: video vs image/text
const PLATFORM_GROUPS = {
  video: { label: "视频类", platforms: ["youtube", "tiktok"] },
  imageText: { label: "图文类", platforms: ["linkedin", "x", "facebook", "instagram"] },
};

function getStatusInfo(status: string | null | undefined) {
  if (!status) return null;
  return STATUS_MAP[status as CampaignStatus] || null;
}

function formatDateRange(start: string | null, end: string | null) {
  if (!start && !end) return "未设置";
  const tz = getAppTimeZone();
  const s = start ? new Date(start).toLocaleDateString("zh-CN", { timeZone: tz, month: "short", day: "numeric" }) : "";
  const e = end ? new Date(end).toLocaleDateString("zh-CN", { timeZone: tz, month: "short", day: "numeric" }) : "";
  if (s && e) return `${s} – ${e}`;
  return s || e || "未设置";
}

/** 创建时间：YYYY-MM-DD HH:mm:ss（APP 时区） */
function formatCreatedAtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: getAppTimeZone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "00";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

// Get next Monday in APP_TIMEZONE
function getNextMonday(): Date {
  const now = new Date();
  const localStr = now.toLocaleString("en-US", { timeZone: getAppTimeZone() });
  const d = new Date(localStr);
  const day = d.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const daysUntilMonday = day === 0 ? 1 : 8 - day;
  d.setDate(d.getDate() + daysUntilMonday);
  d.setHours(0, 0, 0, 0);
  return d;
}

// Get the following Sunday from a given Monday
function getFollowingSunday(monday: Date): Date {
  const d = new Date(monday);
  d.setDate(d.getDate() + 6);
  return d;
}

/** 活动时间最长跨度（含起止日，例如 9/25～10/8 = 14 天） */
const MAX_CAMPAIGN_SPAN_DAYS = 14;
/** 单类内容量上限（新建活动步进器 / 输入框） */
const MAX_CONTENT_VOLUME_COUNT = 30;

function calendarDaysBetween(start: string, end: string): number {
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ey, em, ed] = end.split("-").map(Number);
  return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
}

function isCampaignDateSpanTooLong(start: string, end: string): boolean {
  return calendarDaysBetween(start, end) > MAX_CAMPAIGN_SPAN_DAYS - 1;
}

function getTodayDateString(): string {
  return formatDateInAppTimeZone(new Date());
}

function getCampaignMinSelectableDate(): Date {
  return dateStringToAppTimeZoneDate(getTodayDateString());
}

type CreateFormField =
  | "strategy"
  | "description"
  | "platformType"
  | "accountGroup"
  | "contentVolume"
  | "dateRange";

type CreateFormErrors = Partial<Record<CreateFormField, string>>;

/** Single message for the start/end date pair (shown once under 活动时间). */
function getCampaignDateRangeError(start: string, end: string): string | undefined {
  const today = getTodayDateString();
  if (!start && end) return "请选择开始日期";
  if (start && !end) return "请选择结束日期";
  if (start && start < today) return "开始日期不能早于今天";
  if (end && end < today) return "结束日期不能早于今天";
  if (start && end && end < start) return "开始日期不能晚于结束日期";
  if (start && end && isCampaignDateSpanTooLong(start, end)) return "活动时间跨度最多两周";
  return undefined;
}

function isCampaignStartDateInvalid(start: string, end: string, rangeError?: string): boolean {
  if (!rangeError) return false;
  const today = getTodayDateString();
  if (!start && end) return true;
  if (start && start < today) return true;
  if (start && end && (end < start || isCampaignDateSpanTooLong(start, end))) return true;
  return false;
}

function isCampaignEndDateInvalid(start: string, end: string, rangeError?: string): boolean {
  if (!rangeError) return false;
  const today = getTodayDateString();
  if (start && !end) return true;
  if (end && end < today) return true;
  if (start && end && (end < start || isCampaignDateSpanTooLong(start, end))) return true;
  return false;
}

// Format date to YYYY-MM-DD using APP_TIMEZONE
function formatDateInput(date: Date): string {
  return formatDateInAppTimeZone(date);
}

// Create a Date object from YYYY-MM-DD string interpreted as APP_TIMEZONE
function createDateInShanghai(dateStr: string): Date {
  return dateStringToAppTimeZoneDate(dateStr);
}

// Generated campaign content type
type GeneratedContent = {
  name: string;
  alternatives: string[];
  theme: string;
  audience: string;
};

type GeneratingField = "name" | "theme" | "audience" | null;

type ModalMode = "create" | null;
type CreateStep = "input" | "review" | null;

export default function SocialCampaignsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [isLoading, setIsLoading] = useState(true);
  const [campaigns, setCampaigns] = useState<SocialCampaign[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<ModalMode>(null);

  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Pagination state
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const PAGE_SIZE = 10;
  const sentinelRef = useRef<HTMLDivElement>(null);
  
  // Use refs to store latest values for IntersectionObserver / 取消过期请求
  const offsetRef = useRef(offset);
  const isLoadingMoreRef = useRef(isLoadingMore);
  const hasMoreRef = useRef(hasMore);
  /** 每次切换 tab / 重新首屏加载 +1，丢弃过期的 loadMore / 首屏结果 */
  const listFetchGenRef = useRef(0);
  
  useEffect(() => { offsetRef.current = offset; }, [offset]);
  useEffect(() => { isLoadingMoreRef.current = isLoadingMore; }, [isLoadingMore]);
  useEffect(() => { hasMoreRef.current = hasMore; }, [hasMore]);

  // Form state
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formGoal, setFormGoal] = useState("");
  const [formPlatforms, setFormPlatforms] = useState<string[]>([]);
  const [formPlatformType, setFormPlatformType] = useState<"video" | "imageText" | null>(null);
  const [formContentVolume, setFormContentVolume] = useState<ContentVolumeItem[]>([]);
  const [formStartDate, setFormStartDate] = useState("");
  const [formEndDate, setFormEndDate] = useState("");
  const [createFormErrors, setCreateFormErrors] = useState<CreateFormErrors>({});
  const formStartDateRef = useRef(formStartDate);
  const formEndDateRef = useRef(formEndDate);
  const formDescriptionRef = useRef(formDescription);
  useEffect(() => { formStartDateRef.current = formStartDate; }, [formStartDate]);
  useEffect(() => { formEndDateRef.current = formEndDate; }, [formEndDate]);
  useEffect(() => { formDescriptionRef.current = formDescription; }, [formDescription]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Multi-step create flow state
  const [createStep, setCreateStep] = useState<CreateStep>(null);
  const [formStrategy, setFormStrategy] = useState<MarketingStrategy | null>(null);
  const [strategies, setStrategies] = useState<MarketingStrategy[]>([]);
  // Strategy manage modal state
  const [showStrategyManage, setShowStrategyManage] = useState(false);
  const [strategyFormMode, setStrategyFormMode] = useState<"view" | "create" | null>(null);
  const [strategyFormTarget, setStrategyFormTarget] = useState<MarketingStrategy | null>(null);
  const [strategyDropdownOpen, setStrategyDropdownOpen] = useState(false);
  const strategyDropdownRef = useRef<HTMLDivElement>(null);

  // 新建活动下拉只展示已启用策略；管理弹窗仍用完整 strategies
  const selectableStrategies = useMemo(
    () => strategies.filter((s) => s.isActive),
    [strategies],
  );

  // Close dropdown when clicking outside
  useEffect(() => {
    if (!strategyDropdownOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (strategyDropdownRef.current && !strategyDropdownRef.current.contains(e.target as Node)) {
        setStrategyDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [strategyDropdownOpen]);

  // 若当前选中策略被禁用或已删除，清空选择
  useEffect(() => {
    if (!formStrategy) return;
    const latest = strategies.find((s) => s.id === formStrategy.id);
    if (!latest || !latest.isActive) {
      setFormStrategy(null);
    }
  }, [strategies, formStrategy]);

  const [generatedContent, setGeneratedContent] = useState<GeneratedContent | null>(null);
  const [generatingField, setGeneratingField] = useState<GeneratingField>(null);
  const [isBatchGenerating, setIsBatchGenerating] = useState(false);
  const [completedFields, setCompletedFields] = useState<Set<string>>(new Set());
  const [formAudience, setFormAudience] = useState("");
  const [formTheme, setFormTheme] = useState("");
  const [brandKitSourceOnly, setBrandKitSourceOnly] = useState(true);
  const [brandKitMediaOnly, setBrandKitMediaOnly] = useState(true);
  const [brandKitProfile, setBrandKitProfile] = useState(true);

  // Webpage assets state
  const [webpageAssets, setWebpageAssets] = useState<WebpageFetchResult[]>([]);
  const [fileAssets, setFileAssets] = useState<FileParseResult[]>([]);
  const [showAddWebpageModal, setShowAddWebpageModal] = useState(false);
  const [webpageUrl, setWebpageUrl] = useState("");
  const [webpageUrlError, setWebpageUrlError] = useState("");
  const [webpageLoading, setWebpageLoading] = useState(false);
  const [viewingWebpage, setViewingWebpage] = useState<WebpageFetchResult | null>(null);
  const [viewingFile, setViewingFile] = useState<FileParseResult | null>(null);
  const [fileParsing, setFileParsing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [accountGroups, setAccountGroups] = useState<SocialAccountGroup[]>([]);
  const [formAccountGroupId, setFormAccountGroupId] = useState("");

  const loadStrategies = useCallback(async () => {
    try {
      const data = await getStrategies();
      setStrategies(data);
    } catch { /* silent */ }
  }, []);

  // Tab state - sync with URL search params
  const [listTab, setListTab] = useState<ListTab>(
    (searchParams.get("tab") as ListTab) || "recent"
  );
  const listTabRef = useRef(listTab);
  useEffect(() => {
    listTabRef.current = listTab;
  }, [listTab]);

  // Sync tab changes to URL
  useEffect(() => {
    setSearchParams({ tab: listTab }, { replace: true });
  }, [listTab, setSearchParams]);

  const loadInitialData = useCallback(async () => {
    const gen = ++listFetchGenRef.current;
    const tab = listTab;
    setIsLoading(true);
    setError(null);
    setOffset(0);
    offsetRef.current = 0;
    setCampaigns([]);
    setHasMore(tab !== "recent");
    hasMoreRef.current = tab !== "recent";
    isLoadingMoreRef.current = false;
    setIsLoadingMore(false);
    try {
      const status = listTabToStatus(tab);
      const limit = tab === "recent" ? 20 : PAGE_SIZE;
      const data = await getCampaigns(status, 0, limit);
      if (gen !== listFetchGenRef.current || listTabRef.current !== tab) return;
      setCampaigns(data);
      const more = tab === "recent" ? false : data.length === PAGE_SIZE;
      setHasMore(more);
      hasMoreRef.current = more;
    } catch (err) {
      if (gen !== listFetchGenRef.current || listTabRef.current !== tab) return;
      setError(err instanceof Error ? err.message : "加载活动失败");
    } finally {
      if (gen === listFetchGenRef.current) {
        setIsLoading(false);
      }
    }
  }, [listTab]);

  const loadMoreData = useCallback(async () => {
    const tab = listTabRef.current;
    if (tab === "recent") return;
    if (isLoadingMoreRef.current || !hasMoreRef.current) return;
    const gen = listFetchGenRef.current;
    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);
    try {
      const nextOffset = offsetRef.current + PAGE_SIZE;
      const status = listTabToStatus(tab);
      const data = await getCampaigns(status, nextOffset, PAGE_SIZE);
      if (gen !== listFetchGenRef.current || listTabRef.current !== tab) return;
      setCampaigns((prev) => [...prev, ...data]);
      setOffset(nextOffset);
      offsetRef.current = nextOffset;
      const more = data.length === PAGE_SIZE;
      setHasMore(more);
      hasMoreRef.current = more;
    } catch (err) {
      if (gen !== listFetchGenRef.current || listTabRef.current !== tab) return;
      const msg = err instanceof Error ? err.message : "加载更多失败";
      toast.error(msg);
    } finally {
      if (gen === listFetchGenRef.current) {
        isLoadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
    void loadStrategies();
  }, [loadInitialData, loadStrategies]);

  useEffect(() => {
    if (modalMode !== "create") return;
    void listAccountGroups()
      .then(setAccountGroups)
      .catch(() => setAccountGroups([]));
  }, [modalMode]);

  // IntersectionObserver：所有可分页 tab（全部/未开始/即将开始/进行中/未排期/已结束）共用
  useEffect(() => {
    if (isLoading || !hasMore || listTab === "recent") return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const scrollContainer = document.querySelector(".scrollbar-customer") as HTMLElement | null;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMoreRef.current && !isLoadingMoreRef.current) {
          void loadMoreData();
        }
      },
      {
        root: scrollContainer,
        rootMargin: "160px",
        threshold: 0,
      },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMoreData, campaigns.length, hasMore, isLoading, listTab]);

  const openCreateModal = () => {
    setFormName("");
    setFormDescription("");
    setFormGoal("");
    setFormPlatforms([]);
    setFormPlatformType(null);
    setFormAccountGroupId("");
    setFormContentVolume([]);
    setFormStartDate("");
    setFormEndDate("");
    setCreateFormErrors({});
    setCreateStep("input");
    setFormStrategy(null);
    setGeneratedContent(null);
    setGeneratingField(null);
    setIsBatchGenerating(false);
    setCompletedFields(new Set());
    setFormAudience("");
    setFormTheme("");
    setBrandKitSourceOnly(true);
    setBrandKitMediaOnly(true);
    setBrandKitProfile(true);
    setWebpageAssets([]);
    setFileAssets([]);
    setShowAddWebpageModal(false);
    setWebpageUrl("");
    setWebpageUrlError("");
    setWebpageLoading(false);
    setViewingWebpage(null);
    setViewingFile(null);
    setModalMode("create");
  };


  const closeModal = () => {
    setModalMode(null);
    setCreateStep(null);
    setGeneratedContent(null);
    setGeneratingField(null);
    setIsBatchGenerating(false);
    setCompletedFields(new Set());
  };

  // Build AI generation input from current form state
  const buildCampaignAiInput = useCallback(() => {
    const strategy = formStrategy;
    return {
      strategy: strategy ? {
        name: strategy.name,
        description: strategy.description,
        contentDirection: strategy.contentDirection || undefined,
        targetAudience: strategy.targetAudience || undefined,
      } : undefined,
      description: formDescription.trim() || undefined,
      platforms: formPlatforms.length > 0 ? formPlatforms : undefined,
    };
  }, [formStrategy, formDescription, formPlatforms]);

  // Generate all 3 fields concurrently - all show skeleton, each removes individually on completion
  const generateCampaignFields = useCallback(async () => {
    const input = buildCampaignAiInput();

    // Set batch generating flag - all fields show skeleton
    setIsBatchGenerating(true);
    setCompletedFields(new Set());
    setGeneratingField(null);

    // Launch all 3 requests concurrently（同一套单字段接口）
    const namePromise = aiGenerateCampaignName(input)
      .then((result) => {
        setGeneratedContent((prev) => ({
          name: result.name,
          alternatives: result.alternatives || [],
          theme: prev?.theme || "",
          audience: prev?.audience || "",
        }));
        setFormName(result.name);
        setCompletedFields((prev) => new Set([...prev, "name"]));
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "活动名称生成失败"));

    const themePromise = aiGenerateCampaignTheme(input)
      .then((result) => {
        setGeneratedContent((prev) => ({
          name: prev?.name || "",
          alternatives: prev?.alternatives || [],
          theme: result.theme,
          audience: prev?.audience || "",
        }));
        setFormTheme(result.theme);
        setCompletedFields((prev) => new Set([...prev, "theme"]));
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "活动主题生成失败"));

    const audiencePromise = aiGenerateCampaignAudience(input)
      .then((result) => {
        setGeneratedContent((prev) => ({
          name: prev?.name || "",
          alternatives: prev?.alternatives || [],
          theme: prev?.theme || "",
          audience: result.audience,
        }));
        setFormAudience(result.audience);
        setCompletedFields((prev) => new Set([...prev, "audience"]));
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "目标受众生成失败"));

    // Wait for all to finish, then clear batch flag
    await Promise.all([namePromise, themePromise, audiencePromise]);
    setIsBatchGenerating(false);
  }, [buildCampaignAiInput]);

  const clearCreateFormError = (field: CreateFormField) => {
    setCreateFormErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const validateCreateForm = (values?: {
    strategy?: MarketingStrategy | null;
    description?: string;
    platformType?: "video" | "imageText" | null;
    accountGroupId?: string;
    contentVolume?: ContentVolumeItem[];
    startDate?: string;
    endDate?: string;
  }): CreateFormErrors => {
    const strategy = values?.strategy === undefined ? formStrategy : values.strategy;
    const description = values?.description === undefined ? formDescription : values.description;
    const platformType = values?.platformType === undefined ? formPlatformType : values.platformType;
    const accountGroupId = values?.accountGroupId === undefined ? formAccountGroupId : values.accountGroupId;
    const contentVolume = values?.contentVolume === undefined ? formContentVolume : values.contentVolume;
    const startDate = values?.startDate === undefined ? formStartDate : values.startDate;
    const endDate = values?.endDate === undefined ? formEndDate : values.endDate;

    const errors: CreateFormErrors = {};
    if (!strategy) errors.strategy = "请选择策略";
    if (!description.trim()) errors.description = "请描述您的活动内容";
    if (!platformType) errors.platformType = "请选择平台账号类型";
    if (!accountGroupId.trim()) errors.accountGroup = "请选择账号分组";
    if (!contentVolume.length || contentVolume.some((v) => v.count < 1)) {
      errors.contentVolume = "请设置初始内容量";
    }
    const startErr = getCampaignDateRangeError(startDate, endDate);
    if (startErr) errors.dateRange = startErr;
    return errors;
  };

  const handleContinueToReview = async () => {
    const errors = validateCreateForm();
    setCreateFormErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setCreateStep("review");
    await generateCampaignFields();
  };

  const handleBackToInput = () => {
    setCreateStep("input");
    // Clear generated content so next time entering review triggers full regeneration
    setGeneratedContent(null);
    setGeneratingField(null);
    setIsBatchGenerating(false);
    setCompletedFields(new Set());
  };

  const handleRegenerateField = async (field: "name" | "theme" | "audience") => {
    if (isBatchGenerating || generatingField === field) return;
    const input = buildCampaignAiInput();
    setGeneratingField(field);
    try {
      if (field === "name") {
        const result = await aiGenerateCampaignName(input);
        setGeneratedContent((prev) => ({
          name: result.name,
          alternatives: result.alternatives || [],
          theme: prev?.theme || formTheme,
          audience: prev?.audience || formAudience,
        }));
        setFormName(result.name);
      } else if (field === "theme") {
        const result = await aiGenerateCampaignTheme(input);
        setGeneratedContent((prev) => ({
          name: prev?.name || formName,
          alternatives: prev?.alternatives || [],
          theme: result.theme,
          audience: prev?.audience || formAudience,
        }));
        setFormTheme(result.theme);
      } else if (field === "audience") {
        const result = await aiGenerateCampaignAudience(input);
        setGeneratedContent((prev) => ({
          name: prev?.name || formName,
          alternatives: prev?.alternatives || [],
          theme: prev?.theme || formTheme,
          audience: result.audience,
        }));
        setFormAudience(result.audience);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "生成失败");
    } finally {
      setGeneratingField(null);
    }
  };

  const handlePlatformTypeChange = (type: "video" | "imageText") => {
    setFormPlatformType(type);
    clearCreateFormError("platformType");
    clearCreateFormError("contentVolume");
    // Auto-populate platforms with all platforms under the selected type
    setFormPlatforms(PLATFORM_GROUPS[type].platforms);
    // Update content volume type based on platform type
    setFormContentVolume([{ type: type === "video" ? "video_post" : "image_post", count: 5 }]);
  };

  const handleAddWebpage = async () => {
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
    // Check duplicate
    const normalizedUrl = trimmedUrl.startsWith("http") ? trimmedUrl : `https://${trimmedUrl}`;
    if (webpageAssets.some((a) => a.url === normalizedUrl)) {
      setWebpageUrlError("该网页已添加");
      return;
    }
    setWebpageLoading(true);
    try {
      const result = await fetchWebpageContent(normalizedUrl);
      setWebpageAssets((prev) => [...prev, result]);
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

  const removeWebpageAsset = (index: number) => {
    setWebpageAssets((prev) => prev.filter((_, i) => i !== index));
  };

  const removeFileAsset = (index: number) => {
    setFileAssets((prev) => prev.filter((_, i) => i !== index));
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    // Reset input so same file can be re-selected
    e.target.value = "";
    setFileParsing(true);
    try {
      const result = await parseUploadedFile(file);
      if (!result.success) {
        toast.error(result.error || "文件解析失败");
        return;
      }
      // 即使内容为空也添加到列表（图片可能无法解析出文字）
      setFileAssets((prev) => [...prev, result]);
      if (result.content || result.summary) {
        toast.success(`文件已添加：${file.name}`);
      } else {
        toast.success(`文件已添加：${file.name}（未解析出文字内容）`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "文件解析失败";
      toast.error(msg);
    } finally {
      setFileParsing(false);
    }
  };

  const handleSave = async () => {
    if (!formName.trim()) {
      toast.warning("请输入活动名称");
      return;
    }
    // Validate: start/end must both be filled or both empty
    if ((formStartDate && !formEndDate) || (!formStartDate && formEndDate)) {
      toast.warning("开始日期和结束日期必须同时填写");
      return;
    }
    // Validate date range
    if (formStartDate && formEndDate) {
      if (formStartDate < getTodayDateString()) {
        toast.warning("开始日期不能早于今天");
        return;
      }
      if (formEndDate < getTodayDateString()) {
        toast.warning("结束日期不能早于今天");
        return;
      }
      if (formEndDate < formStartDate) {
        toast.warning("结束日期不能早于开始日期");
        return;
      }
      if (isCampaignDateSpanTooLong(formStartDate, formEndDate)) {
        toast.warning("活动时间跨度最多两周");
        return;
      }
    }
    setIsSubmitting(true);
    try {
      const basePayload = {
        name: formName.trim(),
        description: formTheme.trim() || undefined,  // 第二屏的主题
        goal: formAudience.trim() || undefined,  // 第二屏的受众
        platforms: formPlatforms,
        platformType: formPlatformType || undefined,
        strategyId: formStrategy?.id || undefined,
        status: "draft",
        startDate: formStartDate ? createDateInShanghai(formStartDate) : undefined,
        endDate: formEndDate ? createDateInShanghai(formEndDate) : undefined,
        contentVolume: formContentVolume,
        // 第一屏的活动描述存到 metadata
        metadata: {
          campaignDescription: formDescription.trim() || undefined,
        },
      };
      // Build resources array from webpage + file assets
      const resources: Array<{
        type: 'file' | 'url';
        fileName?: string;
        mimeType?: string;
        fileSize?: number;
        url?: string;
        title?: string;
        content?: string;
        summary?: string;
        storageKey?: string;
        assetId?: string;
      }> = [];
      for (const asset of webpageAssets) {
        resources.push({
          type: 'url',
          url: asset.url,
          title: asset.title,
          content: asset.content,
          summary: asset.summary,
        });
      }
      for (const asset of fileAssets) {
        resources.push({
          type: 'file',
          fileName: asset.fileName,
          mimeType: asset.suffix ? `application/${asset.suffix.replace('.', '')}` : undefined,
          fileSize: asset.fileSize,
          content: asset.content,
          summary: asset.summary,
          storageKey: asset.storageKey,
          assetId: asset.assetId,
        });
      }
      await createCampaign({
        ...basePayload,
        accountGroupId: formAccountGroupId.trim(),
        resources: resources.length > 0 ? resources : undefined,
        useSourceFiles: brandKitSourceOnly,
        useMediaFiles: brandKitMediaOnly,
        useBrandProfile: brandKitProfile,
      });
      toast.success("活动已创建");
      closeModal();
      await loadInitialData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "保存失败";
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (campaignId: string) => {
    try {
      await deleteCampaign(campaignId);
      toast.success("活动已删除");
      await loadInitialData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "操作失败";
      toast.error(msg);
    } finally {
      setDeleteConfirmId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#0B1B2B]" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Merged Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0B1B2B]">营销活动</h1>
          <p className="mt-0.5 text-sm text-slate-500">共 {campaigns.length} 个活动</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1B2B] px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#10263B]"
          >
            <Plus size={15} />
            创建活动
          </button>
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
            <button onClick={() => setError(null)} className="text-red-400 transition-colors hover:text-red-600">
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Campaign List with Tabs */}
      <section className="rounded-2xl border border-[#E8E0D0] bg-white overflow-hidden">
        {/* Tab switcher inside the card */}
        <div className="flex items-center gap-1 border-b border-[#E8E0D0] bg-[#FAFAF8] px-4 py-2.5">
          {([
            { key: "recent" as const, label: "最近创建" },
            { key: "all" as const, label: "全部" },
            { key: "pending" as const, label: "未开始" },
            { key: "upcoming" as const, label: "即将开始" },
            { key: "active" as const, label: "进行中" },
            { key: "draft" as const, label: "未排期" },
            { key: "ended" as const, label: "已结束" },
          ]).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setListTab(tab.key)}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-all ${
                listTab === tab.key
                  ? "bg-[#0B1B2B] text-white shadow-sm"
                  : "text-slate-500 hover:bg-white hover:text-[#0B1B2B]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Column headers */}
        <div
          className={`grid gap-4 border-b border-[#E8E0D0] px-6 py-2.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase ${
            listTab === "recent"
              ? "grid-cols-[1fr_1fr_170px_180px]"
              : "grid-cols-[1fr_1fr_180px]"
          }`}
        >
          <div>活动</div>
          <div>排期</div>
          {listTab === "recent" ? <div>创建时间</div> : null}
          <div className="text-right">状态</div>
        </div>

        {/* Campaign rows */}
        <div className="divide-y divide-[#F0EDE6]">
          {(() => {
            if (campaigns.length === 0) {
              const isPrimaryTab = listTab === "recent" || listTab === "all";
              return (
                <div className="px-6 py-16 text-center">
                  {isPrimaryTab ? (
                    <>
                      <Target size={32} className="mx-auto text-[#D4CFCA]" />
                      <p className="mt-3 text-base font-semibold text-[#0B1B2B]">还没有活动</p>
                      <p className="mt-1 text-sm text-slate-400">创建你的营销活动，开始触达目标受众</p>
                      <button
                        onClick={openCreateModal}
                        className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#0B1B2B] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#10263B]"
                      >
                        <Plus size={15} />
                        创建活动
                      </button>
                    </>
                  ) : (
                    <>
                      <p className="text-sm text-slate-400">暂无活动</p>
                    </>
                  )}
                </div>
              );
            }

            return campaigns.map((campaign) => {
              const statusInfo = getStatusInfo(campaign.status);
              const strategy = strategies.find((s) => s.id === campaign.strategyId);
              return (
                <div
                  key={campaign.id}
                  className={`group grid gap-4 px-6 py-4 transition-colors hover:bg-[#FCFAF7] cursor-pointer ${
                    listTab === "recent"
                      ? "grid-cols-[1fr_1fr_170px_180px]"
                      : "grid-cols-[1fr_1fr_180px]"
                  }`}
                  onClick={() => navigate(`/customer/social/campaigns/${campaign.id}`)}
                >
                  {/* Column 1: Cover + Name + Strategy subtitle */}
                  <div className="flex items-center gap-3.5 min-w-0">
                    {campaign.coverImage ? (
                      <img
                        src={campaign.coverImage}
                        alt=""
                        className="h-[52px] w-[68px] shrink-0 rounded-lg object-cover bg-slate-100"
                      />
                    ) : (
                      <div className="h-[52px] w-[68px] shrink-0 rounded-lg bg-gradient-to-br from-[#F0EDE6] to-[#E8E0D0] flex items-center justify-center">
                        <FileText size={18} className="text-slate-400" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold text-[#0B1B2B] leading-snug">{campaign.name}</p>
                      {strategy && (
                        <p className="mt-1 truncate text-xs text-slate-400 leading-snug">
                          <Target size={10} className="mr-1 inline -mt-px text-[#D4AF37]" />
                          {strategy.name}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Column 2: Date range with icon + Platforms */}
                  <div className="flex flex-col justify-center gap-2">
                    <div className="flex items-center gap-1.5 text-sm text-slate-600">
                      <CalendarRange size={14} className="shrink-0 text-slate-400" />
                      <span>{formatDateRange(campaign.startDate, campaign.endDate)}</span>
                    </div>
                    {campaign.platforms.length > 0 && (
                      <div className="flex flex-wrap gap-1 pl-[22px]">
                        <PlatformIconRow platforms={campaign.platforms} size={16} />
                      </div>
                    )}
                  </div>

                  {listTab === "recent" ? (
                    <div className="flex items-center text-sm tabular-nums text-slate-600">
                      {formatCreatedAtDateTime(campaign.createdAt)}
                    </div>
                  ) : null}

                  {/* Status badge + Actions + Arrow */}
                  <div className="flex items-center justify-end gap-2">
                    {statusInfo ? (
                      <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-medium ${statusInfo.color}`}>
                        {statusInfo.label}
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-400">
                        未开始
                      </span>
                    )}
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => setDeleteConfirmId(campaign.id)}
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-transparent text-slate-300 transition-all hover:border-red-200 hover:bg-red-50 hover:text-red-500"
                        title="删除"
                      >
                        <Trash2 size={13} />
                      </button>
                      <ChevronRight size={16} className="text-slate-300 group-hover:text-slate-400 transition-colors" />
                    </div>
                  </div>
                </div>
              );
            });
          })()}
        </div>

        {/* Infinite scroll sentinel */}
        {hasMore && campaigns.length > 0 && listTab !== "recent" && (
          <div ref={sentinelRef} className="flex items-center justify-center py-6">
            {isLoadingMore ? (
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <Loader2 size={16} className="animate-spin" />
                加载中...
              </div>
            ) : (
              <p className="text-xs text-slate-400">向下滚动加载更多</p>
            )}
          </div>
        )}

        {!hasMore && campaigns.length > 0 && (
          <div className="flex items-center justify-center py-6">
            <p className="text-xs text-slate-400">
              {listTab === "recent" ? "已加载最新20项活动" : "已加载全部"}
            </p>
          </div>
        )}
      </section>

      {/* Create Modal */}
      <Dialog open={modalMode !== null} onOpenChange={(open) => { if (!open) closeModal(); }}>
        <DialogContent
          showCloseButton={false}
          className="p-0 overflow-hidden rounded-[28px] border border-[#E8E0D0] bg-white shadow-[0_24px_60px_-24px_rgba(11,27,43,0.38)] sm:!max-w-2xl"
        >
          {/* Create Modal - Multi-step flow */}
          <>
              <div className="flex items-center justify-between border-b border-[#E8E0D0] px-6 py-4">
                <h3 className="text-xl font-semibold text-[#0B1B2B]">
                  {createStep === "input" ? "新建活动" : "新建活动详情"}
                </h3>
                <button onClick={closeModal} className="rounded-full border border-[#E8E0D0] bg-[#FCFAF7] p-2 text-slate-500 transition-colors hover:border-[#D4AF37]/35 hover:text-[#8B6A1C]">
                  <X size={16} />
                </button>
              </div>

              <div className="max-h-[70vh] overflow-y-auto px-6 py-5" style={{ scrollbarGutter: "stable" }}>
                {createStep === "input" ? (
                  // Step 1: Input form
                  <div className="space-y-6">
                    {/* Strategy */}
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#0B1B2B]">策略 <span className="text-red-400">*</span></label>
                      <div className="flex items-center gap-3">
                        <div className="relative flex-1" ref={strategyDropdownRef}>
                          {/* Custom dropdown trigger */}
                          <button
                            type="button"
                            onClick={() => setStrategyDropdownOpen(!strategyDropdownOpen)}
                            className={`w-full flex items-center justify-between rounded-xl border bg-white px-4 py-3 text-sm outline-none transition-colors ${
                              createFormErrors.strategy
                                ? "border-red-400 text-[#0B1B2B]"
                                : formStrategy
                                ? "border-[#E8E0D0] text-[#0B1B2B]"
                                : "border-[#E8E0D0] text-slate-400"
                            } focus:border-[#D4AF37]`}
                          >
                            <span className="truncate">{formStrategy?.name || "请选择策略"}</span>
                            <ChevronDown size={16} className="ml-2 shrink-0 text-slate-400" />
                          </button>
                          {/* Dropdown panel */}
                          {strategyDropdownOpen && (
                            <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-xl border border-[#E8E0D0] bg-white shadow-lg">
                              {selectableStrategies.filter((s) => s.strategyType === "custom").length > 0 && (
                                <>
                                  <div className="flex items-center gap-2 border-b border-[#F0EBE0] bg-gradient-to-r from-[#FFFDF8] to-white px-4 py-2.5">
                                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#D4AF37]/12 text-[#B8960C]">
                                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                                    </span>
                                    <span className="text-sm font-semibold text-[#0B1B2B]">我的自定义</span>
                                    <span className="ml-auto rounded-full bg-[#D4AF37]/10 px-2 py-0.5 text-[10px] font-medium text-[#B8960C]">{selectableStrategies.filter((s) => s.strategyType === "custom").length}</span>
                                  </div>
                                  <div className="py-1">
                                    {selectableStrategies.filter((s) => s.strategyType === "custom").map((s) => (
                                      <button
                                        key={s.id}
                                        type="button"
                                        onClick={() => {
                                          setFormStrategy(s);
                                          clearCreateFormError("strategy");
                                          setStrategyDropdownOpen(false);
                                        }}
                                        className={`w-full px-4 py-2.5 text-left transition-colors hover:bg-[#FCFAF7] ${
                                          formStrategy?.id === s.id ? "bg-[#FCFAF7]" : ""
                                        }`}
                                      >
                                        <div className="flex items-center gap-2">
                                          <div className="text-sm font-medium text-[#0B1B2B]">{s.name}</div>
                                          {formStrategy?.id === s.id && (
                                            <span className="text-[#D4AF37]">
                                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                                            </span>
                                          )}
                                        </div>
                                        {s.description && <div className="mt-0.5 text-xs text-slate-400 truncate">{s.description}</div>}
                                      </button>
                                    ))}
                                  </div>
                                </>
                              )}
                              {selectableStrategies.filter((s) => s.strategyType === "preset").length > 0 && (
                                <>
                                  <div className="flex items-center gap-2 border-b border-[#F0EBE0] bg-gradient-to-r from-[#F0F4FF] to-white px-4 py-2.5">
                                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#2563EB]/10 text-[#2563EB]">
                                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>
                                    </span>
                                    <span className="text-sm font-semibold text-[#0B1B2B]">系统预设</span>
                                    <span className="ml-auto rounded-full bg-[#2563EB]/10 px-2 py-0.5 text-[10px] font-medium text-[#2563EB]">{selectableStrategies.filter((s) => s.strategyType === "preset").length}</span>
                                  </div>
                                  <div className="py-1">
                                    {selectableStrategies.filter((s) => s.strategyType === "preset").map((s) => (
                                      <button
                                        key={s.id}
                                        type="button"
                                        onClick={() => {
                                          setFormStrategy(s);
                                          clearCreateFormError("strategy");
                                          setStrategyDropdownOpen(false);
                                        }}
                                        className={`w-full px-4 py-2.5 text-left transition-colors hover:bg-[#FCFAF7] ${
                                          formStrategy?.id === s.id ? "bg-[#FCFAF7]" : ""
                                        }`}
                                      >
                                        <div className="flex items-center gap-2">
                                          <div className="text-sm font-medium text-[#0B1B2B]">{s.name}</div>
                                          {formStrategy?.id === s.id && (
                                            <span className="text-[#D4AF37]">
                                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                                            </span>
                                          )}
                                        </div>
                                        {s.description && <div className="mt-0.5 text-xs text-slate-400 truncate">{s.description}</div>}
                                      </button>
                                    ))}
                                  </div>
                                </>
                              )}
                              {selectableStrategies.length === 0 && (
                                <div className="px-4 py-6 text-center text-sm text-slate-400">暂无可用策略，请先在管理中启用</div>
                              )}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowStrategyManage(true)}
                          className="cursor-pointer inline-flex items-center gap-2 rounded-xl border border-[#E8E0D0] bg-white px-4 py-3 text-sm font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7]"
                        >
                          <Edit3 size={14} /> 管理
                        </button>
                      </div>
                      {createFormErrors.strategy ? (
                        <p className="mt-1.5 text-xs text-red-500">{createFormErrors.strategy}</p>
                      ) : null}
                    </div>

                    {/* Description */}
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#0B1B2B]">告诉我们更多关于活动的信息 <span className="text-red-400">*</span></label>
                      <textarea
                        value={formDescription}
                        onChange={(e) => {
                          formDescriptionRef.current = e.target.value;
                          setFormDescription(e.target.value);
                          if (createFormErrors.description) clearCreateFormError("description");
                        }}
                        onBlur={() => {
                          const msg = !formDescriptionRef.current.trim() ? "请描述您的活动内容" : undefined;
                          setCreateFormErrors((prev) => {
                            const next = { ...prev };
                            if (msg) next.description = msg;
                            else delete next.description;
                            return next;
                          });
                        }}
                        placeholder="分享与您要创建的活动相关的任何详细信息..."
                        rows={3}
                        aria-invalid={Boolean(createFormErrors.description)}
                        className={`w-full rounded-xl border bg-white px-4 py-3 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none transition-colors focus:border-[#D4AF37] ${
                          createFormErrors.description ? "border-red-400" : "border-[#E8E0D0]"
                        }`}
                      />
                      {createFormErrors.description ? (
                        <p className="mt-1.5 text-xs text-red-500">{createFormErrors.description}</p>
                      ) : null}
                    </div>

                    {/* Asset Upload Area */}
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#0B1B2B]">添加素材或网页以构建活动简报</label>
                      <div className="space-y-3">
                        {webpageAssets.map((asset, idx) => (
                          <div key={`web-${idx}`} className="rounded-xl border border-[#E8E0D0] bg-white p-4">
                            <div className="flex items-start gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100">
                                <Globe size={16} className="text-slate-500" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-[#0B1B2B]">{asset.title}</p>
                                <p className="text-xs text-slate-400">网页用作素材</p>
                              </div>
                              <button
                                onClick={() => setViewingWebpage(asset)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E8E0D0] bg-white px-2.5 py-1.5 text-xs text-slate-500 transition-colors hover:bg-[#FCFAF7]"
                                title="查看内容"
                              >
                                <Eye size={12} /> 查看内容
                              </button>
                              <button
                                onClick={() => removeWebpageAsset(idx)}
                                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500"
                                title="移除"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                            <div className="mt-3 rounded-lg bg-[#FAFAF8] p-3">
                              <p className="text-xs leading-relaxed text-slate-500">{asset.summary}</p>
                            </div>
                          </div>
                        ))}
                        {fileAssets.map((asset, idx) => (
                          <div key={`file-${idx}`} className="rounded-xl border border-[#E8E0D0] bg-white p-4">
                            <div className="flex items-start gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100">
                                <FileText size={16} className="text-slate-500" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-[#0B1B2B]">{asset.fileName}</p>
                                <p className="text-xs text-slate-400">
                                  {asset.content || asset.summary ? "文件用作素材" : "未解析出文字内容"}
                                </p>
                              </div>
                              {(asset.content || asset.summary) && (
                                <ViewContentButton onClick={() => setViewingFile(asset)} />
                              )}
                              <button
                                onClick={() => removeFileAsset(idx)}
                                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500"
                                title="移除"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                            {(asset.content || asset.summary) && (
                              <div className="mt-3 rounded-lg bg-[#FAFAF8] p-3">
                                <p className="text-xs leading-relaxed text-slate-500">{asset.summary}</p>
                              </div>
                            )}
                          </div>
                        ))}
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setShowAddWebpageModal(true)}
                            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7]"
                          >
                            <Link2 size={14} /> 添加网页
                          </button>
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={fileParsing}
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
                        </div>
                        <input
                          ref={fileInputRef}
                          type="file"
                          className="hidden"
                          accept=".txt,.md,.csv,.json,.log,.html,.htm,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.rtf,.epub,.jpg,.jpeg,.png,.gif,.bmp,.webp,.svg,.ico,.tiff,.tif,.avif,.heic,.heif"
                          onChange={handleFileSelect}
                        />
                      </div>
                    </div>

                    {/* Platforms: select type only, show all platforms under type */}
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#0B1B2B]">平台账号 <span className="text-red-400">*</span></label>
                      {/* Platform type selection */}
                      <div className="mb-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handlePlatformTypeChange("video")}
                          className={`rounded-lg border px-4 py-2 text-sm font-medium transition-all ${
                            formPlatformType === "video"
                              ? "bg-[#0B1B2B] border-transparent text-white"
                              : createFormErrors.platformType
                              ? "border-red-400 bg-[#FCFAF7] text-slate-600"
                              : "border-[#E8E0D0] bg-[#FCFAF7] text-slate-600 hover:border-[#D4AF37]/35"
                          }`}
                        >
                          视频类
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePlatformTypeChange("imageText")}
                          className={`rounded-lg border px-4 py-2 text-sm font-medium transition-all ${
                            formPlatformType === "imageText"
                              ? "bg-[#0B1B2B] border-transparent text-white"
                              : createFormErrors.platformType
                              ? "border-red-400 bg-[#FCFAF7] text-slate-600"
                              : "border-[#E8E0D0] bg-[#FCFAF7] text-slate-600 hover:border-[#D4AF37]/35"
                          }`}
                        >
                          图文类
                        </button>
                      </div>
                      {/* Show all platforms under selected type (all selected, non-clickable) */}
                      {formPlatformType && (
                        <div className="flex flex-wrap gap-2">
                          {PLATFORM_GROUPS[formPlatformType].platforms.map((p) => (
                            <PlatformIcon key={p} platform={p} size={24} />
                          ))}
                        </div>
                      )}
                      {createFormErrors.platformType ? (
                        <p className="mt-1.5 text-xs text-red-500">{createFormErrors.platformType}</p>
                      ) : null}
                    </div>

                    {/* Account group */}
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#0B1B2B]">
                        账号分组 <span className="text-red-400">*</span>
                      </label>
                      <select
                        value={formAccountGroupId}
                        onChange={(e) => {
                          setFormAccountGroupId(e.target.value);
                          if (e.target.value) clearCreateFormError("accountGroup");
                        }}
                        onBlur={() => {
                          const msg = !formAccountGroupId.trim() ? "请选择账号分组" : undefined;
                          setCreateFormErrors((prev) => {
                            const next = { ...prev };
                            if (msg) next.accountGroup = msg;
                            else delete next.accountGroup;
                            return next;
                          });
                        }}
                        aria-invalid={Boolean(createFormErrors.accountGroup)}
                        className={`w-full rounded-xl border bg-white px-4 py-3 text-sm outline-none transition-colors focus:border-[#D4AF37] ${
                          createFormErrors.accountGroup
                            ? "border-red-400 text-[#0B1B2B]"
                            : formAccountGroupId
                              ? "border-[#E8E0D0] text-[#0B1B2B]"
                              : "border-[#E8E0D0] text-slate-400"
                        }`}
                      >
                        <option value="">请选择账号分组</option>
                        {accountGroups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                      {accountGroups.length === 0 ? (
                        <p className="mt-1.5 text-xs text-slate-400">
                          暂无分组，请先在「社媒 → 浏览器集成」中创建
                        </p>
                      ) : null}
                      {createFormErrors.accountGroup ? (
                        <p className="mt-1.5 text-xs text-red-500">{createFormErrors.accountGroup}</p>
                      ) : null}
                    </div>

                    {/* Content Volume */}
                    <div>
                      <label className="mb-2 block text-sm font-medium text-[#0B1B2B]">初始内容量 <span className="text-red-400">*</span></label>
                      <div className={`rounded-xl border bg-[#FCFAF7] p-4 ${createFormErrors.contentVolume ? "border-red-400" : "border-[#E8E0D0]"}`}>
                        {formPlatformType ? (
                          <>
                            {formContentVolume.map((item, idx) => (
                              <div key={item.type} className={idx > 0 ? "mt-3 border-t border-[#E8E0D0] pt-3" : ""}>
                                <div className="flex items-center gap-3">
                                  <span className="text-sm font-medium text-[#0B1B2B]">{CONTENT_TYPE_LABELS[item.type] || item.type}</span>
                                  <span className="text-sm text-slate-400">×</span>
                                  <div className="flex items-center rounded-lg border border-[#E8E0D0] bg-white">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        clearCreateFormError("contentVolume");
                                        setFormContentVolume((prev) => prev.map((v) => v.type === item.type ? { ...v, count: Math.max(1, v.count - 1) } : v));
                                      }}
                                      className="flex h-8 w-8 items-center justify-center text-slate-400 transition-colors hover:text-[#D4AF37] disabled:opacity-30"
                                      disabled={item.count <= 1}
                                    >
                                      <Minus size={14} />
                                    </button>
                                    <input
                                      type="number"
                                      min={1}
                                      max={MAX_CONTENT_VOLUME_COUNT}
                                      value={item.count}
                                      onChange={(e) => {
                                        clearCreateFormError("contentVolume");
                                        const val = Math.min(
                                          MAX_CONTENT_VOLUME_COUNT,
                                          Math.max(1, parseInt(e.target.value) || 1),
                                        );
                                        setFormContentVolume((prev) => prev.map((v) => v.type === item.type ? { ...v, count: val } : v));
                                      }}
                                      onBlur={() => {
                                        const msg = (!formContentVolume.length || formContentVolume.some((v) => v.count < 1))
                                          ? "请设置初始内容量"
                                          : undefined;
                                        setCreateFormErrors((prev) => {
                                          const next = { ...prev };
                                          if (msg) next.contentVolume = msg;
                                          else delete next.contentVolume;
                                          return next;
                                        });
                                      }}
                                      className="h-8 w-12 border-x border-[#E8E0D0] bg-transparent text-center text-sm text-[#0B1B2B] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        clearCreateFormError("contentVolume");
                                        setFormContentVolume((prev) =>
                                          prev.map((v) =>
                                            v.type === item.type
                                              ? { ...v, count: Math.min(MAX_CONTENT_VOLUME_COUNT, v.count + 1) }
                                              : v,
                                          ),
                                        );
                                      }}
                                      className="flex h-8 w-8 items-center justify-center text-slate-400 transition-colors hover:text-[#D4AF37] disabled:opacity-30"
                                      disabled={item.count >= MAX_CONTENT_VOLUME_COUNT}
                                    >
                                      <Plus size={14} />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                            <p className="mt-2 text-xs text-slate-400">
                              排期内将生成 {formContentVolume.reduce((sum, v) => sum + v.count, 0)} 篇{CONTENT_TYPE_LABELS[formContentVolume[0]?.type] || '内容'}
                            </p>
                          </>
                        ) : (
                          <p className="text-sm text-slate-400">请先选择平台账号类型</p>
                        )}
                      </div>
                      {createFormErrors.contentVolume ? (
                        <p className="mt-1.5 text-xs text-red-500">{createFormErrors.contentVolume}</p>
                      ) : null}
                    </div>

                    {/* Start & End Date */}
                    <div>
                      <label className="mb-2 block text-xs tracking-[0.16em] text-slate-400 uppercase">活动时间</label>
                      <div className="flex flex-wrap items-start gap-3">
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-slate-500">开始日期</span>
                          <DateTimePicker
                            value={formStartDate}
                            onChange={(v) => {
                              formStartDateRef.current = v;
                              setFormStartDate(v);
                              clearCreateFormError("dateRange");
                            }}
                            onBlur={() => {
                              const start = formStartDateRef.current;
                              const end = formEndDateRef.current;
                              setCreateFormErrors((prev) => {
                                const next = { ...prev };
                                const rangeErr = getCampaignDateRangeError(start, end);
                                if (rangeErr) next.dateRange = rangeErr;
                                else delete next.dateRange;
                                return next;
                              });
                            }}
                            mode="date"
                            valueFormat="date"
                            placeholder="选择开始日期"
                            className="w-44"
                            minDate={getCampaignMinSelectableDate()}
                            invalid={isCampaignStartDateInvalid(
                              formStartDate,
                              formEndDate,
                              createFormErrors.dateRange,
                            )}
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-slate-500">结束日期</span>
                          <DateTimePicker
                            value={formEndDate}
                            onChange={(v) => {
                              formEndDateRef.current = v;
                              setFormEndDate(v);
                              clearCreateFormError("dateRange");
                            }}
                            onBlur={() => {
                              const start = formStartDateRef.current;
                              const end = formEndDateRef.current;
                              setCreateFormErrors((prev) => {
                                const next = { ...prev };
                                const rangeErr = getCampaignDateRangeError(start, end);
                                if (rangeErr) next.dateRange = rangeErr;
                                else delete next.dateRange;
                                return next;
                              });
                            }}
                            mode="date"
                            valueFormat="date"
                            placeholder="选择结束日期"
                            className="w-44"
                            minDate={getCampaignMinSelectableDate()}
                            invalid={isCampaignEndDateInvalid(
                              formStartDate,
                              formEndDate,
                              createFormErrors.dateRange,
                            )}
                          />
                        </div>
                      </div>
                      {createFormErrors.dateRange ? (
                        <p className="mt-1.5 text-xs text-red-500">{createFormErrors.dateRange}</p>
                      ) : (
                        <p className="mt-1.5 text-xs text-slate-400">起止跨度最多两周</p>
                      )}
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const mon = getNextMonday();
                            const sun = getFollowingSunday(mon);
                            const start = formatDateInput(mon);
                            const end = formatDateInput(sun);
                            formStartDateRef.current = start;
                            formEndDateRef.current = end;
                            setFormStartDate(start);
                            setFormEndDate(end);
                            clearCreateFormError("dateRange");
                          }}
                          className="rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-[#D4AF37]/35"
                        >
                          下周
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const mon = getNextMonday();
                            mon.setDate(mon.getDate() + 7);
                            const sun = getFollowingSunday(mon);
                            const start = formatDateInput(mon);
                            const end = formatDateInput(sun);
                            formStartDateRef.current = start;
                            formEndDateRef.current = end;
                            setFormStartDate(start);
                            setFormEndDate(end);
                            clearCreateFormError("dateRange");
                          }}
                          className="rounded-full border border-[#E8E0D0] bg-[#FCFAF7] px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-[#D4AF37]/35"
                        >
                          下下周
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  // Step 2: Review with AI-generated content
                  <div className="space-y-6">
                    {/* First-screen info summary (read-only) */}
                    <div className="rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] p-4 space-y-2.5">
                      <h4 className="text-xs font-medium tracking-[0.16em] text-slate-400 uppercase">活动概览</h4>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                        <div>
                          <span className="text-xs text-slate-400">策略</span>
                          <p className="text-sm font-medium text-[#0B1B2B]">{formStrategy?.name || "未选择"}</p>
                        </div>
                        <div>
                          <span className="text-xs text-slate-400">活动时间</span>
                          <p className="text-sm font-medium text-[#0B1B2B]">{formatDateRange(formStartDate || null, formEndDate || null)}</p>
                        </div>
                      </div>
                      <div>
                        <span className="text-xs text-slate-400">活动描述</span>
                        <p className="text-sm text-[#0B1B2B] line-clamp-2">{formDescription.trim() || "未提供"}</p>
                      </div>
                      <div>
                        <span className="text-xs text-slate-400">初始内容量</span>
                        <p className="text-sm font-medium text-[#0B1B2B]">
                          {formContentVolume.map((v) => `${v.count} ${CONTENT_TYPE_LABELS[v.type] || v.type}`).join("、") || "未设置"}
                        </p>
                      </div>
                      <div>
                        <span className="text-xs text-slate-400">平台账号</span>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {formPlatformType ? (
                            <>
                              <span className="rounded-md bg-[#0B1B2B] px-2 py-0.5 text-[11px] font-medium text-white">
                                {PLATFORM_GROUPS[formPlatformType].label}
                              </span>
                              {PLATFORM_GROUPS[formPlatformType].platforms.map((p) => (
                                <PlatformIcon key={p} platform={p} size={16} />
                              ))}
                            </>
                          ) : <span className="text-sm text-slate-400">未选择</span>}
                        </div>
                      </div>
                    </div>

                    {/* Campaign Name */}
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <label className="text-sm font-medium text-[#0B1B2B]">活动名称 <span className="text-red-400">*</span></label>
                        <button
                          type="button"
                          onClick={() => void handleRegenerateField("name")}
                          disabled={isBatchGenerating || generatingField === "name"}
                          className="text-slate-400 transition-colors hover:text-[#D4AF37] disabled:opacity-40"
                          title="重新生成"
                        >
                          <RefreshCw size={14} className={(isBatchGenerating && !completedFields.has("name")) || generatingField === "name" ? "animate-spin" : ""} />
                        </button>
                      </div>
                      {(isBatchGenerating && !completedFields.has("name")) || generatingField === "name" ? (
                        <div className="h-11 rounded-xl bg-slate-100 animate-pulse" />
                      ) : (
                        <>
                          <input type="text" value={formName} onChange={(e) => setFormName(e.target.value)} className="w-full rounded-xl border border-[#E8E0D0] bg-white px-4 py-3 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none transition-colors focus:border-[#D4AF37]" />
                          {generatedContent?.alternatives && generatedContent.alternatives.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              <span className="text-xs text-slate-400">备选方案：</span>
                              {generatedContent.alternatives.map((alt, i) => (
                                <button key={i} type="button" onClick={() => setFormName(alt)} className="rounded-lg border border-[#E8E0D0] bg-[#FCFAF7] px-2.5 py-1 text-xs text-slate-600 transition-colors hover:border-[#D4AF37]/35">
                                  {alt}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    {/* Theme */}
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <label className="text-sm font-medium text-[#0B1B2B]">主题 <span className="text-red-400">*</span></label>
                        <button
                          type="button"
                          onClick={() => void handleRegenerateField("theme")}
                          disabled={isBatchGenerating || generatingField === "theme"}
                          className="text-slate-400 transition-colors hover:text-[#D4AF37] disabled:opacity-40"
                          title="重新生成"
                        >
                          <RefreshCw size={14} className={(isBatchGenerating && !completedFields.has("theme")) || generatingField === "theme" ? "animate-spin" : ""} />
                        </button>
                      </div>
                      {(isBatchGenerating && !completedFields.has("theme")) || generatingField === "theme" ? (
                        <div className="space-y-2 rounded-xl border border-[#E8E0D0] p-3">
                          <div className="h-4 rounded bg-slate-100 animate-pulse" />
                          <div className="h-4 rounded bg-slate-100 animate-pulse" />
                          <div className="h-4 w-2/3 rounded bg-slate-100 animate-pulse" />
                        </div>
                      ) : (
                        <textarea value={formTheme} onChange={(e) => setFormTheme(e.target.value)} rows={4} className="w-full rounded-xl border border-[#E8E0D0] bg-white px-4 py-3 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none transition-colors focus:border-[#D4AF37]" />
                      )}
                    </div>

                    {/* Audience */}
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <label className="text-sm font-medium text-[#0B1B2B]">受众 <span className="text-red-400">*</span></label>
                        <button
                          type="button"
                          onClick={() => void handleRegenerateField("audience")}
                          disabled={isBatchGenerating || generatingField === "audience"}
                          className="text-slate-400 transition-colors hover:text-[#D4AF37] disabled:opacity-40"
                          title="重新生成"
                        >
                          <RefreshCw size={14} className={(isBatchGenerating && !completedFields.has("audience")) || generatingField === "audience" ? "animate-spin" : ""} />
                        </button>
                      </div>
                      {(isBatchGenerating && !completedFields.has("audience")) || generatingField === "audience" ? (
                        <div className="h-20 rounded-xl bg-slate-100 animate-pulse" />
                      ) : (
                        <textarea value={formAudience} onChange={(e) => setFormAudience(e.target.value)} rows={3} className="w-full rounded-xl border border-[#E8E0D0] bg-white px-4 py-3 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none transition-colors focus:border-[#D4AF37]" />
                      )}
                    </div>

                    {/* Brand Kit / Resources */}
                    <div>
                      <label className="mb-1 block text-sm font-medium text-[#0B1B2B]">是否使用资料？</label>
                      <p className="mb-3 text-xs text-slate-500">您可以选择性地包含在第一屏添加的源文件资料、媒体文件以及品牌商业档案。</p>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between rounded-xl border border-[#E8E0D0] bg-white px-4 py-3">
                          <div>
                            <p className="text-sm font-medium text-[#0B1B2B]">使用附加到此活动的源文件资料</p>
                            <p className="text-xs text-slate-400">参考上传的网页和文档</p>
                          </div>
                          <button onClick={() => setBrandKitSourceOnly(!brandKitSourceOnly)} className={`relative h-6 w-11 rounded-full transition-colors ${brandKitSourceOnly ? "bg-[#0B1B2B]" : "bg-slate-200"}`}>
                            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${brandKitSourceOnly ? "left-[22px]" : "left-0.5"}`} />
                          </button>
                        </div>
                        <div className="flex items-center justify-between rounded-xl border border-[#E8E0D0] bg-white px-4 py-3">
                          <div>
                            <p className="text-sm font-medium text-[#0B1B2B]">使用附加到此活动的媒体文件</p>
                            <p className="text-xs text-slate-400">参考上传的图片和视频</p>
                          </div>
                          <button onClick={() => setBrandKitMediaOnly(!brandKitMediaOnly)} className={`relative h-6 w-11 rounded-full transition-colors ${brandKitMediaOnly ? "bg-[#0B1B2B]" : "bg-slate-200"}`}>
                            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${brandKitMediaOnly ? "left-[22px]" : "left-0.5"}`} />
                          </button>
                        </div>
                        <div className="flex items-center justify-between rounded-xl border border-[#E8E0D0] bg-white px-4 py-3">
                          <div>
                            <p className="text-sm font-medium text-[#0B1B2B]">使用我的品牌商业档案</p>
                            <p className="text-xs text-slate-400">已保存的您的企业详情</p>
                          </div>
                          <button onClick={() => setBrandKitProfile(!brandKitProfile)} className={`relative h-6 w-11 rounded-full transition-colors ${brandKitProfile ? "bg-[#0B1B2B]" : "bg-slate-200"}`}>
                            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${brandKitProfile ? "left-[22px]" : "left-0.5"}`} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer buttons */}
              <div className="flex items-center justify-between border-t border-[#E8E0D0] px-6 py-4">
                {createStep === "input" ? (
                  <>
                    <button onClick={closeModal} className="inline-flex h-11 items-center justify-center rounded-2xl px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7]">取消</button>
                    <button onClick={handleContinueToReview} className="inline-flex h-11 items-center justify-center rounded-2xl bg-[#0B1B2B] px-6 text-sm font-medium text-white transition-colors hover:bg-[#10263B]">继续</button>
                  </>
                ) : (
                  <>
                    <button onClick={handleBackToInput} disabled={isBatchGenerating || generatingField !== null} className="inline-flex h-11 items-center justify-center rounded-2xl px-4 text-sm font-medium text-slate-400 transition-colors hover:bg-[#FCFAF7] disabled:opacity-50">返回</button>
                    <button onClick={handleSave} disabled={isBatchGenerating || generatingField !== null || isSubmitting || !formName.trim()} className="inline-flex h-11 items-center justify-center rounded-2xl bg-[#0B1B2B] px-6 text-sm font-medium text-white transition-colors hover:bg-[#10263B] disabled:cursor-not-allowed disabled:opacity-60">
                      {isBatchGenerating || generatingField !== null ? (<><Loader2 size={15} className="mr-2 animate-spin" />生成中...</>) : isSubmitting ? (<><Loader2 size={15} className="mr-2 animate-spin" />创建中...</>) : "创建活动"}
                    </button>
                  </>
                )}
              </div>
            </>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm */}
      <Dialog open={deleteConfirmId !== null} onOpenChange={(open) => { if (!open) setDeleteConfirmId(null); }}>
        <DialogContent
          className="!max-w-sm rounded-[28px] border border-[#E8E0D0] bg-white p-6 shadow-[0_24px_60px_-24px_rgba(11,27,43,0.38)]"
        >
          <h3 className="text-lg font-semibold text-[#0B1B2B]">移至草稿？</h3>
          <p className="mt-2 text-sm leading-6 text-slate-500">活动将变为草稿状态，可随时重新编辑。</p>
          <div className="mt-6 flex items-center justify-end gap-3">
            <button
              onClick={() => setDeleteConfirmId(null)}
              className="inline-flex h-11 items-center justify-center rounded-2xl border border-[#E8E0D0] bg-[#FCFAF7] px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-white"
            >
              取消
            </button>
            <button
              onClick={() => handleDelete(deleteConfirmId!)}
              className="inline-flex h-11 items-center justify-center rounded-2xl bg-red-600 px-4 text-sm font-medium text-white transition-colors hover:bg-red-700"
            >
              移至草稿
            </button>
          </div>
        </DialogContent>
      </Dialog>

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

      {/* View Webpage Summary Modal */}
      <ResourceContentViewer
        resource={viewingWebpage ? { resourceType: "url", sourceUrl: viewingWebpage.url, title: viewingWebpage.title, content: viewingWebpage.content, summary: viewingWebpage.summary } : null}
        onClose={() => setViewingWebpage(null)}
      />

      {/* View File Content Modal */}
      <ResourceContentViewer resource={viewingFile} onClose={() => setViewingFile(null)} />

      {/* Strategy Manage Modal */}
      <Dialog open={showStrategyManage} onOpenChange={(open) => { if (!open) setShowStrategyManage(false); }}>
        <DialogContent
          showCloseButton={false}
          className="!max-w-lg p-0 overflow-hidden rounded-[28px] border border-[#E8E0D0] bg-white shadow-[0_24px_60px_-24px_rgba(11,27,43,0.38)]"
        >
          <div className="flex items-center justify-between border-b border-[#E8E0D0] px-6 py-4">
            <h2 className="text-xl font-semibold text-[#0B1B2B]">管理策略</h2>
            <button onClick={() => setShowStrategyManage(false)} className="cursor-pointer rounded-full border border-[#E8E0D0] bg-[#FCFAF7] p-2 text-slate-400 transition-colors hover:border-[#D4AF37]/35 hover:text-[#8B6A1C]"><X size={16} /></button>
          </div>
          <div className="max-h-[50vh] overflow-y-auto px-6 py-4" style={{ scrollbarGutter: "stable" }}>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm text-slate-500">共 {strategies.length} 个策略</p>
              <button onClick={() => { setStrategyFormMode("create"); setStrategyFormTarget(null); }} className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-[#0B1B2B] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#10263B]"><Plus size={13} /> 新建</button>
            </div>
            <div className="space-y-3">
              {/* Custom strategies group */}
              {strategies.filter((s) => s.strategyType === "custom").length > 0 && (
                <div>
                  <div className="mb-2 flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#D4AF37]/12 text-[#B8960C]">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                    </span>
                    <span className="text-sm font-semibold text-[#0B1B2B]">我的自定义</span>
                    <span className="rounded-full bg-[#D4AF37]/10 px-2 py-0.5 text-[10px] font-medium text-[#B8960C]">{strategies.filter((s) => s.strategyType === "custom").length}</span>
                  </div>
                  <div className="space-y-2">
                    {strategies.filter((s) => s.strategyType === "custom").map((s) => (
                      <div key={s.id} className="flex items-center gap-3 rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] p-3">
                        {s.coverImage ? (
                          <img src={s.coverImage} alt={s.name} className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                        ) : (
                          <div className="h-12 w-12 shrink-0 rounded-lg bg-slate-100" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-[#0B1B2B]">{s.name}</p>
                          <p className="mt-0.5 line-clamp-1 text-xs text-slate-400">{s.description}</p>
                        </div>
                        <div className="ml-2 flex shrink-0 items-center gap-1">
                          <button onClick={() => { setStrategyFormMode("view"); setStrategyFormTarget(s); }} className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white hover:text-slate-600" title="编辑"><Edit3 size={13} /></button>
                          <button onClick={async () => { if (!confirm("确定删除？")) return; try { await deleteStrategy(s.id); toast.success("已删除"); await loadStrategies(); } catch { toast.error("删除失败"); } }} className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-400" title="删除"><Trash2 size={13} /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {/* Preset strategies group */}
              {strategies.filter((s) => s.strategyType === "preset").length > 0 && (
                <div>
                  <div className="mb-2 flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#2563EB]/10 text-[#2563EB]">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>
                    </span>
                    <span className="text-sm font-semibold text-[#0B1B2B]">系统预设</span>
                    <span className="rounded-full bg-[#2563EB]/10 px-2 py-0.5 text-[10px] font-medium text-[#2563EB]">{strategies.filter((s) => s.strategyType === "preset").length}</span>
                  </div>
                  <div className="space-y-2">
                    {strategies.filter((s) => s.strategyType === "preset").map((s) => (
                      <div key={s.id} className="flex items-center gap-3 rounded-xl border border-[#E8E0D0] bg-[#FCFAF7] p-3">
                        {s.coverImage ? (
                          <img src={s.coverImage} alt={s.name} className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                        ) : (
                          <div className="h-12 w-12 shrink-0 rounded-lg bg-slate-100" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-medium text-[#0B1B2B]">{s.name}</p>
                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-400">预设</span>
                          </div>
                          <p className="mt-0.5 line-clamp-1 text-xs text-slate-400">{s.description}</p>
                        </div>
                        <div className="ml-2 flex shrink-0 items-center gap-1">
                          <button onClick={() => { setStrategyFormMode("view"); setStrategyFormTarget(s); }} className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white hover:text-slate-600" title="查看"><Eye size={13} /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center justify-end border-t border-[#E8E0D0] px-6 py-4">
            <button onClick={() => setShowStrategyManage(false)} className="cursor-pointer rounded-2xl px-5 py-2.5 text-sm font-medium text-slate-500 transition-colors hover:bg-[#FCFAF7]">关闭</button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Strategy Form Modal (shared component) */}
      {strategyFormMode && (
        <StrategyFormModal
          mode={strategyFormMode}
          strategy={strategyFormTarget}
          onClose={() => { setStrategyFormMode(null); setStrategyFormTarget(null); }}
          onSaved={async () => {
            setStrategyFormMode(null);
            setStrategyFormTarget(null);
            await loadStrategies();
          }}
        />
      )}
    </div>
  );
}
