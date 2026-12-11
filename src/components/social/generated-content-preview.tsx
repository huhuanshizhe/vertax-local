"use client";

import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import type * as React from "react";
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  Square,
  SquarePen,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { copyFileToClipboard, copyTextToClipboard } from "@/lib/clipboard";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PlatformIcon, PlatformIconRow } from "@/components/social/platform-icon";
import {
  updateGeneratedContentPlatforms,
  updateGeneratedContentScheduledAt,
  updateGeneratedContentReview,
  updateGeneratedContentText,
  getSocialAssetFilePath,
  uploadSocialAsset,
  importLocalSocialAsset,
  completeFacebookOAuth,
  completeLinkedInOAuth,
  completeTikTokOAuth,
  completeXOAuth,
  completeYouTubeOAuth,
  type GeneratedContent,
  type SocialCampaign,
  type MarketingStrategy,
  CONTENT_TYPE_LABELS,
} from "@/lib/social/python-client";
import {
  ASSISTANT_MESSAGE_KIND,
  diffContentContext,
  emptySubjectSnapshot,
  extractAssetIdFromMediaUrl,
  extractContentPatch,
  isContextMessageKind,
  mergeSubjectSnapshot,
  parseVertaxJsonBlocks,
  patchChangedFields,
  serializeVertaxJson,
  type ContentPatchPayload,
  type ContentSubjectSnapshot,
} from "@/lib/social/content-chat-protocol";
import {
  getAppSettings,
  readSocialIntegrationMode,
  type SocialIntegrationMode,
} from "@/lib/app-settings/python-client";
import {
  PUBLISH_CONFIG_PLATFORM_LABELS,
  upsertCachedPublishConfigStatus,
} from "@/lib/social/publish-config-status-cache";
import {
  connectBrowserPlatform,
  getIntegrationModeLabel,
  isPlatformConnected,
  isPlatformUnsupported,
  loadIntegrationStatuses,
  type IntegrationStatusMap,
} from "@/lib/social/integration-status";
import {
  hasPublishableSelection,
  publishContentSequential,
} from "@/lib/social/publish-executor";
import {
  PLATFORM_GROUPS,
  SOCIAL_INTEGRATION_PLATFORM_LABELS,
} from "@/lib/social/platforms";
import { DateTimePicker } from "@/components/ui/datetime-picker";
import { Bubble, Think } from "@ant-design/x";
import {
  createAssistantSession,
  getAssistantMessages,
  saveAssistantMessage,
  RelatedType,
  type AssistantMessage,
} from "@/lib/assistant/python-client";
import { OpenAIAgentChatTransport } from "@/lib/customer/openai-agent-chat-transport";
import { renderAssistantMarkdown } from "@/lib/customer/assistant-markdown";
import { useChat } from "@ai-sdk/react";
import { type UIMessage } from "ai";

function stripVertaxJsonFences(text: string): string {
  return text.replace(/```vertax-json\s*[\s\S]*?```/gi, "").trim();
}

function ContentPatchCard({
  patch,
  onApply,
}: {
  patch: ContentPatchPayload;
  onApply: () => void;
}) {
  const fields = patchChangedFields(patch);
  const labels: Record<string, string> = {
    title: "标题",
    textContent: "正文",
    image: "图片",
    video: "视频",
  };
  return (
    <div className="rounded-xl border border-[#D4AF37]/40 bg-[#FFFCF7] p-3 space-y-2">
      <div className="text-xs font-medium text-[#8B6A1C]">内容已更新（可再次应用）</div>
      <div className="flex flex-wrap gap-1.5">
        {fields.map((field) => (
          <span
            key={field}
            className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
          >
            {labels[field] || field}
          </span>
        ))}
      </div>
      <button
        type="button"
        onClick={onApply}
        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#0B1B2B] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#10263B]"
      >
        <RefreshCw size={12} /> 再次应用
      </button>
    </div>
  );
}

// Generated Content Preview Modal
export function GeneratedContentPreviewModal({
  content,
  allContents,
  campaign,
  onClose,
  onNavigate,
  onContentUpdate,
  strategy,
}: {
  content: GeneratedContent;
  allContents: GeneratedContent[];
  campaign: SocialCampaign | null;
  onClose: () => void;
  onNavigate: (gc: GeneratedContent) => void;
  onContentUpdate: (updated: GeneratedContent) => void;
  strategy: MarketingStrategy | null;
}) {
  // Integration mode + dual-channel status
  const [integrationMode, setIntegrationMode] = useState<SocialIntegrationMode>("browser");
  const [apiStatuses, setApiStatuses] = useState<IntegrationStatusMap>(() =>
    loadIntegrationStatuses("api"),
  );
  const [browserStatuses, setBrowserStatuses] = useState<IntegrationStatusMap>(() =>
    loadIntegrationStatuses("browser"),
  );
  const activeStatuses = integrationMode === "api" ? apiStatuses : browserStatuses;
  const [connectingPlatforms, setConnectingPlatforms] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void getAppSettings()
      .then((settings) => setIntegrationMode(readSocialIntegrationMode(settings)))
      .catch(() => setIntegrationMode("browser"));
  }, []);

  // ─ API channel: connect handlers ──
  const handleApiConnect = useCallback(async (platformId: string) => {
    const desktop = window.vertaxDesktop;
    const oauthUrlFn: Record<string, (() => Promise<{ ok: boolean; url?: string; error?: string }>) | undefined> = {
      facebook: desktop?.getFacebookOAuthUrl,
      linkedin: desktop?.getLinkedInOAuthUrl,
      tiktok: desktop?.getTikTokOAuthUrl,
      x: desktop?.getTwitterOAuthUrl,
      youtube: desktop?.getYouTubeOAuthUrl,
    };
    const urlFn = oauthUrlFn[platformId];
    if (!desktop?.openExternal || !urlFn) {
      toast.error(`请在 Vertax 桌面客户端中使用 OAuth 连接 ${PUBLISH_CONFIG_PLATFORM_LABELS[platformId] || platformId}`);
      return;
    }
    setConnectingPlatforms((prev) => ({ ...prev, [platformId]: true }));
    try {
      const oauthUrlResult = await urlFn();
      if (!oauthUrlResult.ok || !oauthUrlResult.url) {
        setConnectingPlatforms((prev) => ({ ...prev, [platformId]: false }));
        toast.error(oauthUrlResult.error || "无法生成 OAuth 地址");
        return;
      }
      const openResult = await desktop.openExternal(oauthUrlResult.url);
      if (!openResult.ok) { setConnectingPlatforms((prev) => ({ ...prev, [platformId]: false })); toast.error(openResult.error || "无法打开系统浏览器"); return; }
      toast.message(`请在系统浏览器中完成 ${PUBLISH_CONFIG_PLATFORM_LABELS[platformId] || platformId} 授权`);
    } catch (err) { setConnectingPlatforms((prev) => ({ ...prev, [platformId]: false })); toast.error(err instanceof Error ? err.message : "启动 OAuth 失败"); }
  }, []);

  // ─ OAuth listeners ──
  useEffect(() => {
    const desktop = window.vertaxDesktop;
    if (!desktop) return undefined;

    const completeOAuth = async (platformId: string, payload: { error?: string; errorDescription?: string; accessToken?: string; refreshToken?: string; openId?: string; expiresIn?: string | number }) => {
      const completers: Record<string, (params: Record<string, unknown>) => Promise<{ accountName?: string; needsPageSelection?: boolean; pages?: Array<{ id: string; name: string }> }>> = {
        facebook: (p) => completeFacebookOAuth(p as { userAccessToken: string; expiresIn?: number }),
        linkedin: (p) => completeLinkedInOAuth(p as { userAccessToken: string; expiresIn?: number }),
        tiktok: (p) => completeTikTokOAuth(p as { userAccessToken: string; refreshToken?: string; openId?: string; expiresIn?: number }),
        x: (p) => completeXOAuth(p as { userAccessToken: string; refreshToken?: string; expiresIn?: number }),
        youtube: (p) => completeYouTubeOAuth(p as { userAccessToken: string; refreshToken?: string; expiresIn?: number }),
      };
      const completer = completers[platformId];
      if (payload.error) { toast.error(payload.errorDescription || payload.error || `${platformId} 授权失败`); return; }
      const token = payload.accessToken?.trim();
      if (!token) { return; }
      try {
        const params: Record<string, unknown> = { userAccessToken: token };
        if (payload.refreshToken) params.refreshToken = payload.refreshToken;
        if (payload.openId) params.openId = payload.openId;
        if (payload.expiresIn) params.expiresIn = payload.expiresIn;
        const result = await completer(params);
        toast.success(`${PUBLISH_CONFIG_PLATFORM_LABELS[platformId] || platformId} 已连接${result.accountName ? ` ${result.accountName}` : ''}`);
        upsertCachedPublishConfigStatus(platformId, {
          platform: platformId,
          platformLabel: PUBLISH_CONFIG_PLATFORM_LABELS[platformId] || platformId,
          connected: true,
          accountName: result.accountName || null,
          lastCheckedAt: new Date().toISOString(),
          message: null,
        });
        setApiStatuses(loadIntegrationStatuses("api"));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : `${platformId} OAuth 连接失败`);
      } finally {
        setConnectingPlatforms((prev) => ({ ...prev, [platformId]: false }));
      }
    };

    const removeFb = desktop.onFacebookOAuth?.((payload) => { void completeOAuth('facebook', payload); });
    const removeLi = desktop.onLinkedInOAuth?.((payload) => { void completeOAuth('linkedin', payload); });
    const removeTt = desktop.onTikTokOAuth?.((payload) => { void completeOAuth('tiktok', payload); });
    const removeTw = desktop.onTwitterOAuth?.((payload) => { void completeOAuth('x', payload); });
    const removeYt = desktop.onYouTubeOAuth?.((payload) => { void completeOAuth('youtube', payload); });

    return () => {
      removeFb?.(); removeLi?.(); removeTt?.(); removeTw?.(); removeYt?.();
    };
  }, []);

  const handleBrowserConnect = useCallback(async (platformId: string) => {
    setConnectingPlatforms((prev) => ({ ...prev, [platformId]: true }));
    try {
      const nextStatus = await connectBrowserPlatform(platformId);
      setBrowserStatuses((prev) => ({ ...prev, [platformId]: nextStatus }));
      toast.success(`${SOCIAL_INTEGRATION_PLATFORM_LABELS[platformId] || platformId} 已连接${nextStatus.accountName ? ` ${nextStatus.accountName}` : ""}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "去连接失败");
    } finally {
      setConnectingPlatforms((prev) => ({ ...prev, [platformId]: false }));
    }
  }, []);

  const handlePlatformConnect = useCallback(
    (platformId: string) => {
      if (integrationMode === "api") {
        void handleApiConnect(platformId);
        return;
      }
      void handleBrowserConnect(platformId);
    },
    [integrationMode, handleApiConnect, handleBrowserConnect],
  );

  // ── Sync cache on focus/visibility ──
  useEffect(() => {
    const syncStatuses = () => {
      setApiStatuses(loadIntegrationStatuses("api"));
      setBrowserStatuses(loadIntegrationStatuses("browser"));
    };
    syncStatuses();
    window.addEventListener("focus", syncStatuses);
    document.addEventListener("visibilitychange", syncStatuses);
    return () => {
      window.removeEventListener("focus", syncStatuses);
      document.removeEventListener("visibilitychange", syncStatuses);
    };
  }, []);

  // ── Publish state & handler ─
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishingPlatformId, setPublishingPlatformId] = useState<string | null>(null);
  const [platformPublishErrors, setPlatformPublishErrors] = useState<Record<string, string>>({});

  const handlePublish = useCallback(async (platforms?: string[]) => {
    if (isPublishing) return;
    const targetPlatforms = platforms || [];
    if (!hasPublishableSelection(integrationMode, targetPlatforms, activeStatuses)) {
      toast.error("没有已连接的平台可发布");
      return;
    }
    setIsPublishing(true);
    setPublishingPlatformId(null);
    setPlatformPublishErrors({});
    try {
      const result = await publishContentSequential({
        mode: integrationMode,
        content,
        platforms: targetPlatforms,
        statuses: activeStatuses,
        onContentUpdate,
        onPlatformStart: (platformId) => {
          setPublishingPlatformId(platformId);
        },
        onPlatformResult: (entry) => {
          if (!entry.success && entry.error) {
            setPlatformPublishErrors((prev) => ({ ...prev, [entry.platform]: entry.error! }));
            setPublishingPlatformId(null);
            return;
          }
          if (entry.success) {
            setPlatformPublishErrors((prev) => {
              if (!prev[entry.platform]) return prev;
              const next = { ...prev };
              delete next[entry.platform];
              return next;
            });
          }
        },
      });
      const errorMap: Record<string, string> = {};
      for (const item of result.results) {
        if (!item.success && item.error) {
          errorMap[item.platform] = item.error;
        }
      }
      setPlatformPublishErrors(errorMap);
      if (result.content) {
        onContentUpdate(result.content);
      }
      if (result.success) {
        toast.success("发布成功！内容已推送至目标平台。");
      } else {
        const errors = result.results.filter((r) => !r.success).map((r) => `${r.platform}: ${r.error}`);
        const message = result.results.some((r) => r.success)
          ? `部分平台发布失败: ${errors.join("; ")}`
          : `发布失败: ${errors.join("; ")}`;
        toast.error(message);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "发布失败，请重试");
    } finally {
      setPublishingPlatformId(null);
      setIsPublishing(false);
    }
  }, [isPublishing, integrationMode, activeStatuses, content, onContentUpdate]);

  // ── Review handler ──
  const handleReview = useCallback(async (reviewStatus: 'approved' | 'rejected') => {
    if (isPublishing) return;
    try {
      const updated = await updateGeneratedContentReview(content.id, reviewStatus);
      onContentUpdate(updated);
      toast.success(reviewStatus === 'approved' ? '已通过审核' : '已拒绝');
    } catch {
      toast.error('审核操作失败');
    }
  }, [isPublishing, content.id, onContentUpdate]);

  // ── Panel width & resize ──
  const PANEL_MIN_WIDTH = 356; // 256 (w-64) + 50 + 50
  const PANEL_MAX_RATIO = 0.5; // 50% of container
  const [panelWidth, setPanelWidth] = useState(PANEL_MIN_WIDTH);
  const isResizing = useRef(false);

  const handleResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isResizing.current = true;
    const startX = e.clientX;
    const startWidth = panelWidth;
    const fixedEl = document.querySelector('.fixed.inset-0.z-50');
    const containerWidth = fixedEl?.clientWidth ?? window.innerWidth;

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isResizing.current) return;
      const diff = ev.clientX - startX;
      const newWidth = Math.max(PANEL_MIN_WIDTH, Math.min(startWidth + diff, containerWidth * PANEL_MAX_RATIO));
      setPanelWidth(newWidth);
    };

    const handleMouseUp = () => {
      isResizing.current = false;
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  }, [panelWidth]);

  // ── Pre-set suggestions：3 项文案 + 图文/视频各 1 项媒体能力 ──
  const chatSuggestions = useMemo(() => {
    const textItems = [
      { kind: "text" as const, icon: "✨", label: "优化标题", desc: "让标题更抓人，突出对目标客户的价值" },
      { kind: "text" as const, icon: "📝", label: "精炼正文", desc: "缩短篇幅，突出卖点，并保留清晰行动号召" },
    ];
    if (content.contentType === "image_post") {
      return [
        ...textItems,
        {
          kind: "image" as const,
          icon: "🖼️",
          label: "优化配图",
          desc: "按标题与正文重写图片提示词，让画面更贴合卖点与品牌（画面不要按钮/行动引导）",
        },
      ];
    }
    if (content.contentType === "video_post") {
      return [
        ...textItems,
        {
          kind: "video" as const,
          icon: "🎬",
          label: "优化视频创意",
          desc: "按标题与正文重写视频提示词，明确镜头与节奏（成片不要引导性字幕/口播/招揽动作）",
        },
      ];
    }
    return textItems;
  }, [content.contentType]);

  // ── AI Chat panel state ──
  const [chatInput, setChatInput] = useState("");
  const [chatMessages, setChatMessages] = useState<AssistantMessage[]>([]);
  const [chatSessionId, setChatSessionId] = useState<string | null>(null);
  const [isLoadingChatHistory, setIsLoadingChatHistory] = useState(true);
  const savedChatMessageIds = useRef(new Set<string>());
  const applyContentPatchRef = useRef<(patch: ContentPatchPayload) => Promise<void>>(async () => {});

  // AI agent chat (same as homepage)
  const chatTransport = useMemo(() => new OpenAIAgentChatTransport(), []);
  const {
    messages: agentMessages,
    sendMessage: sendAgentMessage,
    setMessages: setAgentMessages,
    status: agentStatus,
    stop: stopAgent,
  } = useChat({ transport: chatTransport });

  const isAgentBusy = agentStatus === "submitted" || agentStatus === "streaming";

  // ── Reasoning helpers & state ──
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({});

  function getChatMessageText(msg: UIMessage) {
    return (msg.parts ?? [])
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("")
      .trim();
  }

  function getChatMessageReasoning(msg: UIMessage) {
    return (msg.parts ?? [])
      .map((part) => (part.type === "reasoning" ? part.text : ""))
      .join("\n")
      .trim();
  }

  /** Convert stored AssistantMessage[] to UIMessage[] (with reasoning) for replay */
  function storedChatMessagesToUIMessages(messages: AssistantMessage[]): UIMessage[] {
    return messages.map((msg) => ({
      id: msg.id,
      role: msg.role,
      parts: [
        ...(msg.reasoning ? [{ type: "reasoning" as const, text: msg.reasoning }] : []),
        { type: "text" as const, text: msg.content },
      ],
    }));
  }

  // Load or create chat session for this content
  useEffect(() => {
    let cancelled = false;

    async function loadChatSession() {
      const relatedType = RelatedType.CONTENT;
      const relatedId = content.id;
      const storageKey = `assistant_session_content_${relatedId}`;

      const storedId = typeof localStorage !== "undefined" ? localStorage.getItem(storageKey) : null;

      if (storedId) {
        // Load messages from stored session
        try {
          const messages = await getAssistantMessages(storedId);
          if (!cancelled) {
            setChatSessionId(storedId);
            setChatMessages(messages);
            const kinds: Record<string, string> = {};
            for (const msg of messages) {
              if (msg.kind) kinds[msg.id] = msg.kind;
            }
            setMessageKinds(kinds);
            savedChatMessageIds.current = new Set(messages.map((m) => m.id));
            // Replay stored messages into the chat (including reasoning + hidden context)
            if (messages.length > 0) {
              setAgentMessages(storedChatMessagesToUIMessages(messages));
            }
            const lastContextMsg = [...messages].reverse().find((m) => m.kind === ASSISTANT_MESSAGE_KIND.CONTEXT);
            if (lastContextMsg) {
              const ctx = parseVertaxJsonBlocks(lastContextMsg.content).find((b) => b.type === "content_context");
              if (ctx && ctx.type === "content_context") {
                lastSentContextRef.current = mergeSubjectSnapshot(emptySubjectSnapshot(), {
                  title: ctx.title,
                  textContent: ctx.textContent,
                  imagePath: ctx.imagePath,
                  videoPath: ctx.videoPath,
                  durationSec: ctx.durationSec ?? null,
                });
              }
            }
          }
        } catch {
          if (!cancelled) setChatSessionId(storedId);
        } finally {
          if (!cancelled) setIsLoadingChatHistory(false);
        }
        return;
      }

      // No stored session — create one
      try {
        const session = await createAssistantSession({ relatedType, relatedId });
        if (!cancelled) {
          setChatSessionId(session.id);
          if (typeof localStorage !== "undefined") {
            localStorage.setItem(storageKey, session.id);
          }
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setIsLoadingChatHistory(false);
      }
    }

    loadChatSession();
    return () => {
      cancelled = true;
    };
  }, [content.id]);

  const handleChatSend = async (value?: string) => {
    const prompt = (value ?? chatInput).trim();
    if (!prompt || isAgentBusy) return;

    const isFirstContext = lastSentContextRef.current == null;
    setChatInput("");

    // 隐藏 content_context：首次传全部非空已保存主体；之后仅传相对上次已发送 context 的变更；无变更则不传。
    // 主体以「已保存的 content」为准（草稿/未点保存的应用不计入）。
    let textForAgent = prompt;
    try {
      const currentSnapshot = await buildCurrentSubjectSnapshot();

      if (isFirstContext) {
        const missing: string[] = [];
        if ((content.imageUrl || "").trim() && !currentSnapshot.imagePath) {
          missing.push("图片本地路径");
        }
        if ((content.videoUrl || "").trim() && !currentSnapshot.videoPath) {
          missing.push("视频本地路径");
        }
        // 帖子有任一主体时，首次必须能打出至少一条 context；否则视为取不完整
        const hasSavedSubject = Boolean(
          (content.title || "").trim()
          || (content.textContent || "").trim()
          || (content.imageUrl || "").trim()
          || (content.videoUrl || "").trim(),
        );
        const firstDelta = diffContentContext(currentSnapshot, null);
        if (missing.length > 0) {
          throw new Error(`无法获取${missing.join("、")}，请确认素材文件存在后重试`);
        }
        if (hasSavedSubject && !firstDelta) {
          throw new Error("首次内容上下文为空，请确认标题/正文/媒体已保存");
        }
      }

      const contextDelta = diffContentContext(currentSnapshot, lastSentContextRef.current);
      if (contextDelta) {
        const contextText = serializeVertaxJson(contextDelta);
        textForAgent = `${contextText}\n\n${prompt}`;
        console.log("[content-chat] 发送隐藏 kind=context（不展示，已拼进本轮 user 请求）", {
          kind: ASSISTANT_MESSAGE_KIND.CONTEXT,
          first: isFirstContext,
          payload: contextDelta,
          serialized: contextText,
        });
        const contextMsgId = crypto.randomUUID();
        savedChatMessageIds.current.add(contextMsgId);
        if (chatSessionId) {
          try {
            await saveAssistantMessage(chatSessionId, {
              id: contextMsgId,
              role: "user",
              content: contextText,
              kind: ASSISTANT_MESSAGE_KIND.CONTEXT,
            });
          } catch {
            // ignore
          }
        }
        lastSentContextRef.current = mergeSubjectSnapshot(
          lastSentContextRef.current || emptySubjectSnapshot(),
          {
            title: contextDelta.title,
            textContent: contextDelta.textContent,
            imagePath: contextDelta.imagePath,
            videoPath: contextDelta.videoPath,
            durationSec: contextDelta.durationSec,
          },
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "构建内容上下文失败";
      console.warn("[content-chat] 构建 content_context 失败，已取消发送", err);
      toast.error(message);
      setChatInput(prompt);
      return;
    }

    // Persist visible user message（仅用户原文，不含 context 围栏）
    if (chatSessionId) {
      const userMsgId = crypto.randomUUID();
      savedChatMessageIds.current.add(userMsgId);
      try {
        await saveAssistantMessage(chatSessionId, {
          id: userMsgId,
          role: "user",
          content: prompt,
          kind: ASSISTANT_MESSAGE_KIND.CHAT,
        });
      } catch {
        // ignore
      }
    }

    await sendAgentMessage({ text: textForAgent });
  };

  // Save assistant message when agent response completes
  const prevAgentStatusRef = useRef<string | null>(null);
  useEffect(() => {
    const prevStatus = prevAgentStatusRef.current;
    prevAgentStatusRef.current = agentStatus;

    if (prevStatus !== "streaming" && prevStatus !== "submitted") return;
    if (agentStatus !== "ready" && agentStatus !== "error") return;

    const lastAssistant = [...agentMessages].reverse().find((m) => {
      if (m.role !== "assistant") return false;
      if (savedChatMessageIds.current.has(m.id)) return false;
      const content = getChatMessageText(m);
      const reasoning = getChatMessageReasoning(m);
      return Boolean(content || reasoning);
    });

    if (!lastAssistant) return;

    const assistantText = getChatMessageText(lastAssistant);
    const assistantReasoning = getChatMessageReasoning(lastAssistant);
    const patch = extractContentPatch(assistantText);
    const kind = patch ? ASSISTANT_MESSAGE_KIND.CONTENT_PATCH : ASSISTANT_MESSAGE_KIND.CHAT;

    if (patch) {
      // patch 融在同一条 assistant 回复里（文案 + ```vertax-json content_patch```），不是单独一条消息
      console.log("[content-chat] 识别到回复 kind=content_patch（融合在本条 assistant 消息内）", {
        kind: ASSISTANT_MESSAGE_KIND.CONTENT_PATCH,
        messageId: lastAssistant.id,
        payload: patch,
        serialized: serializeVertaxJson(patch),
        fullAssistantText: assistantText,
      });
    }

    savedChatMessageIds.current.add(lastAssistant.id);
    setMessageKinds((prev) => ({ ...prev, [lastAssistant.id]: kind }));

    if (patch && !appliedPatchIdsRef.current.has(lastAssistant.id)) {
      appliedPatchIdsRef.current.add(lastAssistant.id);
      void applyContentPatchRef.current(patch);
    }

    if (!chatSessionId) return;

    const msgId = crypto.randomUUID();
    void saveAssistantMessage(chatSessionId, {
      id: msgId,
      role: "assistant",
      content: assistantText,
      reasoning: assistantReasoning || undefined,
      kind,
    }).then(() => {
      // Map DB id for reload kinds; live UI uses agent message id
      setMessageKinds((prev) => ({ ...prev, [msgId]: kind }));
    });
  }, [agentStatus, agentMessages, chatSessionId]);

  const handleNewChat = async () => {
    const relatedType = RelatedType.CONTENT;
    const relatedId = content.id;
    const storageKey = `assistant_session_content_${relatedId}`;

    setChatMessages([]);
    setAgentMessages([]);
    savedChatMessageIds.current.clear();
    setExpandedReasoning({});
    setMessageKinds({});
    lastSentContextRef.current = null;
    appliedPatchIdsRef.current.clear();

    try {
      const session = await createAssistantSession({ relatedType, relatedId });
      setChatSessionId(session.id);
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(storageKey, session.id);
      }
    } catch {
      setChatSessionId(null);
    }
  };

  const typeLabel = CONTENT_TYPE_LABELS[content.contentType] || content.contentType;
  const isPending = content.reviewStatus === 'pending';
  const isApproved = content.reviewStatus === 'approved';
  const isRejected = content.reviewStatus === 'rejected';

  // Pending state for save/revert pattern
  const [savedPlatforms, setSavedPlatforms] = useState<string[]>(content.platforms || []);
  const [pendingPlatforms, setPendingPlatforms] = useState<string[]>(content.platforms || []);
  const [savedScheduledAt, setSavedScheduledAt] = useState<string | null>(content.scheduledAt || null);
  const [pendingScheduledAt, setPendingScheduledAt] = useState<string | null>(content.scheduledAt || null);
  const [isSaving, setIsSaving] = useState(false);
  const [hoveredPlatform, setHoveredPlatform] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState(content.title || "");
  const [draftTextContent, setDraftTextContent] = useState(content.textContent || "");
  const [draftImageUrl, setDraftImageUrl] = useState(content.imageUrl || "");
  const [draftVideoUrl, setDraftVideoUrl] = useState(content.videoUrl || "");
  const [isSavingText, setIsSavingText] = useState(false);
  const [editingTextField, setEditingTextField] = useState<"title" | "text" | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const imageFileInputRef = useRef<HTMLInputElement | null>(null);
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [copyingField, setCopyingField] = useState<"title" | "text" | "image" | "video" | null>(null);
  const editBaselineRef = useRef({ title: content.title || "", text: content.textContent || "" });
  const lastSentContextRef = useRef<ContentSubjectSnapshot | null>(null);
  const [messageKinds, setMessageKinds] = useState<Record<string, string>>({});
  const appliedPatchIdsRef = useRef(new Set<string>());

  // Reset pending state when content changes
  useEffect(() => {
    setSavedPlatforms(content.platforms || []);
    setPendingPlatforms(content.platforms || []);
    setSavedScheduledAt(content.scheduledAt || null);
    setPendingScheduledAt(content.scheduledAt || null);
    setDraftTitle(content.title || "");
    setDraftTextContent(content.textContent || "");
    setDraftImageUrl(content.imageUrl || "");
    setDraftVideoUrl(content.videoUrl || "");
    setEditingTextField(null);
    editBaselineRef.current = { title: content.title || "", text: content.textContent || "" };
    lastSentContextRef.current = null;
    appliedPatchIdsRef.current.clear();
  }, [content.id]);

  useEffect(() => {
    if (editingTextField === "title") {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    } else if (editingTextField === "text") {
      textInputRef.current?.focus();
    }
  }, [editingTextField]);

  const titleDirty = draftTitle !== (content.title || "");
  const textDirty = draftTextContent !== (content.textContent || "");
  const imageDirty = draftImageUrl !== (content.imageUrl || "");
  const videoDirty = draftVideoUrl !== (content.videoUrl || "");

  const resolveMediaAbsolutePath = useCallback(async (mediaUrl: string | null | undefined): Promise<string> => {
    const url = (mediaUrl || "").trim();
    if (!url) return "";
    const assetId = extractAssetIdFromMediaUrl(url);
    if (!assetId) {
      console.warn("[content-chat] 无法从媒体 URL 解析 assetId，跳过本地路径", url);
      return "";
    }
    try {
      const result = await getSocialAssetFilePath(assetId);
      const filePath = (result.filePath || "").trim();
      if (!filePath) {
        console.warn("[content-chat] file-path 未返回路径", assetId);
        return "";
      }
      return filePath;
    } catch (err) {
      console.warn("[content-chat] 解析本地绝对路径失败", assetId, err);
      return "";
    }
  }, []);

  const handleCopyText = useCallback(async (text: string, label: string, field: "title" | "text") => {
    if (copyingField) return;
    setCopyingField(field);
    try {
      await copyTextToClipboard(text);
      toast.success(`${label}已复制`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `复制${label}失败`);
    } finally {
      setCopyingField(null);
    }
  }, [copyingField]);

  const handleCopyMedia = useCallback(async (kind: "image" | "video") => {
    if (copyingField) return;
    const mediaUrl = kind === "image"
      ? (draftImageUrl || content.imageUrl || "").trim()
      : (draftVideoUrl || content.videoUrl || "").trim();
    if (!mediaUrl) {
      toast.error(kind === "image" ? "暂无图片可复制" : "暂无视频可复制");
      return;
    }
    const label = kind === "image" ? "图片" : "视频";
    setCopyingField(kind);
    const loadingToast = toast.loading(`正在复制${label}…`);
    try {
      const fileName = mediaUrl.split(/[/\\]/).pop()?.split("?")[0] || undefined;
      await copyFileToClipboard(mediaUrl, fileName);
      toast.success(`${label}已复制到剪贴板`, { id: loadingToast });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `复制${label}失败`, { id: loadingToast });
    } finally {
      setCopyingField(null);
    }
  }, [content.imageUrl, content.videoUrl, copyingField, draftImageUrl, draftVideoUrl]);

  /** 仅基于已保存的 content（用户点保存后），用于隐藏 content_context */
  const buildCurrentSubjectSnapshot = useCallback(async (): Promise<ContentSubjectSnapshot> => {
    const [imagePath, videoPath] = await Promise.all([
      resolveMediaAbsolutePath(content.imageUrl),
      resolveMediaAbsolutePath(content.videoUrl),
    ]);
    const durationSec =
      content.contentType === "video_post" && content.durationSec != null && content.durationSec > 0
        ? content.durationSec
        : null;
    return {
      title: content.title || "",
      textContent: content.textContent || "",
      imagePath,
      videoPath,
      durationSec,
    };
  }, [
    content.title,
    content.textContent,
    content.imageUrl,
    content.videoUrl,
    content.contentType,
    content.durationSec,
    resolveMediaAbsolutePath,
  ]);

  const applyContentPatch = useCallback(async (patch: ContentPatchPayload) => {
    if (patch.title !== undefined) {
      setDraftTitle(patch.title);
    }
    if (patch.textContent !== undefined) {
      setDraftTextContent(patch.textContent);
    }
    if (patch.imageUrl !== undefined) {
      setDraftImageUrl(patch.imageUrl || "");
    } else if (patch.imagePath) {
      try {
        const imported = await importLocalSocialAsset(patch.imagePath, content.title || "generated-image");
        const nextUrl = (imported.publicUrl || "").trim();
        if (!nextUrl) {
          toast.error("图片导入失败：未返回可用地址");
        } else {
          setDraftImageUrl(nextUrl);
        }
      } catch {
        toast.error("图片导入失败");
      }
    }
    if (patch.videoUrl !== undefined) {
      setDraftVideoUrl(patch.videoUrl || "");
    } else if (patch.videoPath) {
      try {
        const imported = await importLocalSocialAsset(patch.videoPath, content.title || "generated-video");
        const nextUrl = (imported.publicUrl || "").trim();
        if (!nextUrl) {
          toast.error("视频导入失败：未返回可用地址");
        } else {
          setDraftVideoUrl(nextUrl);
        }
      } catch {
        toast.error("视频导入失败");
      }
    }
  }, [content.title]);
  applyContentPatchRef.current = applyContentPatch;

  // 与首页一致：发送后若本轮助手尚无正文/思考，立刻占位一条「...」气泡
  const chatBubbleItems = useMemo(() => {
    const isHiddenUserContextMessage = (msg: UIMessage) => {
      if (isContextMessageKind(messageKinds[msg.id])) return true;
      if (msg.role !== "user") return false;
      const text = getChatMessageText(msg);
      const blocks = parseVertaxJsonBlocks(text);
      return blocks.length === 1 && blocks[0].type === "content_context" && stripVertaxJsonFences(text) === "";
    };

    const lastUserMessageIndex = [...agentMessages].map((m) => m.role).lastIndexOf("user");
    const currentTurnMessages =
      lastUserMessageIndex >= 0 ? agentMessages.slice(lastUserMessageIndex + 1) : agentMessages;
    const hasAssistantActivity = currentTurnMessages.some((message) => {
      if (message.role !== "assistant") return false;
      return Boolean(
        getChatMessageText(message) ||
          getChatMessageReasoning(message) ||
          (message.parts?.length ?? 0) > 0,
      );
    });
    const shouldShowPendingAssistant = isAgentBusy && !hasAssistantActivity;

    const lastAssistantId = [...agentMessages].reverse().find((m) => m.role === "assistant")?.id;
    const items: Array<{
      key: string;
      role: "user" | "assistant";
      content: React.ReactNode;
      streaming?: boolean;
    }> = [];

    for (const msg of agentMessages) {
      if (isHiddenUserContextMessage(msg)) continue;

      const contentText = getChatMessageText(msg);
      const reasoning = getChatMessageReasoning(msg);
      if (msg.role === "assistant" && !contentText && !reasoning) continue;

      const isStreaming = isAgentBusy && msg.role === "assistant" && msg.id === lastAssistantId;
      const patch = msg.role === "assistant" ? extractContentPatch(contentText) : null;
      const prose = patch ? stripVertaxJsonFences(contentText) : contentText;

      items.push({
        key: msg.id,
        role: msg.role === "user" ? "user" : "assistant",
        streaming: isStreaming,
        content:
          msg.role === "assistant" ? (
            <div className="space-y-3">
              {reasoning ? (
                <Think
                  defaultExpanded={false}
                  expanded={expandedReasoning[msg.id] ?? false}
                  onExpand={(nextExpanded) => {
                    setExpandedReasoning((prev) => ({
                      ...prev,
                      [msg.id]: nextExpanded,
                    }));
                  }}
                  loading={isStreaming && !prose.trim()}
                  title={isStreaming ? "思考中" : "思考过程"}
                  className="rounded-[16px] border border-[rgba(212,175,55,0.16)] bg-[rgba(247,243,232,0.68)]"
                  styles={{
                    root: { padding: 12 },
                    status: { color: "#7A5B00", fontSize: 13 },
                    content: { color: "#5B6472", fontSize: 13, lineHeight: 1.75, whiteSpace: "pre-wrap" },
                  }}
                >
                  {reasoning}
                </Think>
              ) : null}
              {isStreaming && !prose.trim() ? (
                <p className="text-sm text-slate-500">正在处理…</p>
              ) : null}
              {prose ? (
                <div
                  className="assistant-markdown text-[13px] text-[#1B2433]"
                  dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(prose) }}
                />
              ) : null}
              {patch ? (
                <ContentPatchCard
                  patch={patch}
                  onApply={() => {
                    void applyContentPatchRef.current(patch);
                  }}
                />
              ) : null}
            </div>
          ) : (
            stripVertaxJsonFences(contentText) || contentText
          ),
      });
    }

    if (shouldShowPendingAssistant) {
      items.push({
        key: "assistant-pending",
        role: "assistant",
        streaming: true,
        content: <span className="tracking-[0.3em] text-[#526071]">...</span>,
      });
    }

    return items;
  }, [agentMessages, expandedReasoning, isAgentBusy, messageKinds]);

  // Get platforms for this campaign based on platformType
  const campaignPlatforms = useMemo(() => {
    if (!campaign?.platformType) {
      return [...PLATFORM_GROUPS.imageText.platforms, ...PLATFORM_GROUPS.video.platforms] as string[];
    }
    const group = PLATFORM_GROUPS[campaign.platformType as keyof typeof PLATFORM_GROUPS];
    return group?.platforms ? [...group.platforms] : [];
  }, [campaign?.platformType]);

  // Check if there are unsaved changes
  const hasChanges = useMemo(() => {
    const platformsChanged =
      pendingPlatforms.length !== savedPlatforms.length ||
      pendingPlatforms.some((p, i) => p !== savedPlatforms[i]);
    const timeChanged = pendingScheduledAt !== savedScheduledAt;
    return platformsChanged || timeChanged;
  }, [pendingPlatforms, savedPlatforms, pendingScheduledAt, savedScheduledAt]);

  // Handle platform checkbox toggle (no immediate save)
  const handlePlatformToggle = (platformId: string) => {
    if (!isPlatformConnected(integrationMode, activeStatuses, platformId)) return;
    setPendingPlatforms((prev) =>
      prev.includes(platformId)
        ? prev.filter((p) => p !== platformId)
        : [...prev, platformId]
    );
  };

  // Handle scheduledAt change
  const handleScheduledAtChange = (value: string) => {
    setPendingScheduledAt(value);
  };

  const startEditTextField = (field: "title" | "text") => {
    if (field === "title") {
      editBaselineRef.current.title = draftTitle;
    } else {
      editBaselineRef.current.text = draftTextContent;
    }
    setEditingTextField(field);
  };

  const cancelEditTextField = (field: "title" | "text") => {
    if (field === "title") {
      setDraftTitle(editBaselineRef.current.title);
    } else {
      setDraftTextContent(editBaselineRef.current.text);
    }
    setEditingTextField(null);
  };

  const finishEditTextField = () => {
    setEditingTextField(null);
  };

  const revertTextField = (field: "title" | "text") => {
    if (field === "title") {
      setDraftTitle(content.title || "");
      editBaselineRef.current.title = content.title || "";
    } else {
      setDraftTextContent(content.textContent || "");
      editBaselineRef.current.text = content.textContent || "";
    }
    if (editingTextField === field) setEditingTextField(null);
  };

  const handleSaveTextField = useCallback(async (field: "title" | "text" | "image" | "video") => {
    if (isSavingText) return;
    const titleChanged = draftTitle !== (content.title || "");
    const textChanged = draftTextContent !== (content.textContent || "");
    const imageChanged = draftImageUrl !== (content.imageUrl || "");
    const videoChanged = draftVideoUrl !== (content.videoUrl || "");
    if (field === "title" && !titleChanged) {
      setEditingTextField(null);
      return;
    }
    if (field === "text" && !textChanged) {
      setEditingTextField(null);
      return;
    }
    if (field === "image" && !imageChanged) return;
    if (field === "video" && !videoChanged) return;

    setIsSavingText(true);
    try {
      const updates: { title?: string; textContent?: string; imageUrl?: string; videoUrl?: string } =
        field === "title"
          ? { title: draftTitle }
          : field === "text"
            ? { textContent: draftTextContent }
            : field === "image"
              ? { imageUrl: draftImageUrl }
              : { videoUrl: draftVideoUrl };
      const updated = await updateGeneratedContentText(content.id, updates);
      onContentUpdate(updated);
      if (field === "title") {
        setDraftTitle(updated.title || "");
        editBaselineRef.current.title = updated.title || "";
      } else if (field === "text") {
        setDraftTextContent(updated.textContent || "");
        editBaselineRef.current.text = updated.textContent || "";
      } else if (field === "image") {
        setDraftImageUrl(updated.imageUrl || "");
      } else {
        setDraftVideoUrl(updated.videoUrl || "");
      }
      setEditingTextField(null);
      toast.success("已保存");
    } catch {
      toast.error("保存失败");
    } finally {
      setIsSavingText(false);
    }
  }, [isSavingText, draftTitle, draftTextContent, draftImageUrl, draftVideoUrl, content.id, content.title, content.textContent, content.imageUrl, content.videoUrl, onContentUpdate]);

  const revertMediaField = (field: "image" | "video") => {
    if (field === "image") setDraftImageUrl(content.imageUrl || "");
    else setDraftVideoUrl(content.videoUrl || "");
  };

  const handleLocalMediaUpload = async (field: "image" | "video", file: File | null | undefined) => {
    if (!file) return;
    setIsUploadingMedia(true);
    try {
      const uploaded = await uploadSocialAsset(file, file.name);
      const url = uploaded.publicUrl || "";
      if (!url) throw new Error("上传成功但未返回地址");
      if (field === "image") setDraftImageUrl(url);
      else setDraftVideoUrl(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "上传失败");
    } finally {
      setIsUploadingMedia(false);
    }
  };

  // Save changes
  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      let updated = content;
      // Save platforms if changed
      const platformsChanged =
        pendingPlatforms.length !== savedPlatforms.length ||
        pendingPlatforms.some((p, i) => p !== savedPlatforms[i]);
      if (platformsChanged) {
        updated = await updateGeneratedContentPlatforms(content.id, pendingPlatforms);
        onContentUpdate(updated);
      }
      // Save scheduledAt if changed
      if (pendingScheduledAt !== savedScheduledAt && pendingScheduledAt) {
        updated = await updateGeneratedContentScheduledAt(content.id, pendingScheduledAt);
        onContentUpdate(updated);
      }
      setSavedPlatforms([...pendingPlatforms]);
      setSavedScheduledAt(pendingScheduledAt);
      toast.success('已保存');
    } catch {
      toast.error('保存失败');
    } finally {
      setIsSaving(false);
    }
  };

  // Revert changes
  const handleRevert = () => {
    setPendingPlatforms([...savedPlatforms]);
    setPendingScheduledAt(savedScheduledAt);
  };

  // Navigation handlers
  const currentIndex = allContents.findIndex((gc) => gc.id === content.id);
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < allContents.length - 1;

  const handlePrev = () => {
    if (hasPrev) {
      onNavigate(allContents[currentIndex - 1]);
    }
  };

  const handleNext = () => {
    if (hasNext) {
      onNavigate(allContents[currentIndex + 1]);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col [&_button:not(:disabled)]:cursor-pointer [&_button:disabled]:cursor-not-allowed [&_label:has(input)]:cursor-pointer">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-[#E8E0D0] bg-white">
        {/* Left: Back button + content info */}
        <div className="flex items-center gap-3">
          <button
            onClick={onClose}
            className="cursor-pointer p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg"
          >
            <ArrowLeft size={20} />
          </button>
          <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-1 text-sm font-medium text-slate-600">
            {typeLabel}
          </span>
          <span className="text-sm text-slate-400">
            生成于 {content.createdAt ? new Date(content.createdAt).toLocaleString() : ''}
          </span>
        </div>

        {/* Center: Navigation + Review status/buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={handlePrev}
            disabled={!hasPrev}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-slate-500 hover:text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <ChevronDown size={14} className="rotate-90" /> 上一篇
          </button>
          {/* Fixed-width middle area to keep 上一篇/下一篇 position stable */}
          <div className="w-[176px] flex items-center justify-center gap-2">
            {/* "不发布" 按钮：pending 或 approved 时显示，rejected 时隐藏 */}
            {!isRejected && (
              <button
                onClick={() => void handleReview('rejected')}
                disabled={isPublishing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                不发布
              </button>
            )}
            {/* 状态标签：已通过后显示绿色标签，已拒绝时显示红色标签 */}
            {isApproved && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-4 py-1.5 text-sm font-medium text-green-700">
                <Check size={12} /> 已通过
              </span>
            )}
            {isRejected && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-4 py-1.5 text-sm font-medium text-red-700">
                <X size={12} /> 不发布
              </span>
            )}
            {/* "通过" 按钮：pending 或 rejected 时显示，approved 时隐藏 */}
            {!isApproved && (
              <button
                onClick={() => void handleReview('approved')}
                disabled={isPublishing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
              >
                通过
              </button>
            )}
          </div>
          <button
            onClick={handleNext}
            disabled={!hasNext}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-slate-500 hover:text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            下一篇 <ChevronDown size={14} className="-rotate-90" />
          </button>
        </div>

        {/* Right: Publish button */}
        <div className="flex items-center gap-2">
          {(() => {
            const validSelectedCount = pendingPlatforms.filter((p) =>
              isPlatformConnected(integrationMode, activeStatuses, p),
            ).length;
            const hasValidPlatform = hasPublishableSelection(integrationMode, pendingPlatforms, activeStatuses);
            const isPublished = content.publishStatus === 'published';
            const publishTime = content.publishedAt ? (() => {
              try {
                const d = new Date(content.publishedAt!);
                return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
              } catch { return null; }
            })() : null;
            const btnLabel = isPublishing ? '发布中...' : isPublished ? '重新发布' : '立即发布';
            return (
              <>
                {content.publishStatus && content.publishStatus !== 'unpublished' && (
                  <div className="flex items-center gap-1.5">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                      isPublished
                        ? 'bg-green-50 text-green-700'
                        : 'bg-red-50 text-red-700'
                    }`}>
                      {isPublished ? '已发布' : '发布失败'}
                      {publishTime && <span className="text-xs opacity-70">{publishTime}</span>}
                    </span>
                  </div>
                )}
                <span className="inline-flex items-center rounded-full border border-[#E8E0D0] bg-[#FAFAF8] px-2.5 py-1 text-xs font-medium text-slate-600">
                  {getIntegrationModeLabel(integrationMode)}
                </span>
                <button
                  onClick={() => void handlePublish(pendingPlatforms)}
                  disabled={isPublishing || isRejected || !hasValidPlatform}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1B2B] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#1a2d3f] disabled:opacity-50 disabled:cursor-not-allowed"
                  title={!hasValidPlatform ? (pendingPlatforms.length === 0 ? '请至少选择一个平台' : '所选平台均未连接，无法发布') : undefined}
                >
                  {isPublishing ? (
                    <><Loader2 size={14} className="animate-spin" /> 发布中...</>
                  ) : (
                    <><Upload size={14} /> {btnLabel}</>
                  )}
                </button>
              </>
            );
          })()}
        </div>
      </div>

      {/* Content: Three-column layout */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: AI Chat panel */}
        <div className="border-r border-[#E8E0D0] flex flex-col bg-[#FAFAF8] relative" style={{ width: panelWidth, minWidth: PANEL_MIN_WIDTH }}>
          {/* Resize handle */}
          <div
            className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize z-10 hover:bg-[#D4AF37]/20 transition-colors"
            onMouseDown={handleResizeMouseDown}
            title="拖动调整宽度"
          />
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#E8E0D0]">
            <div>
              <h4 className="text-sm font-medium text-[#0B1B2B]">AI 助手</h4>
              <p className="text-xs text-slate-400 mt-0.5">内容优化建议</p>
            </div>
            <button
              onClick={handleNewChat}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E8E0D0] bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              新对话
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {isLoadingChatHistory ? (
              <div className="flex items-center justify-center h-32">
                <Loader2 size={16} className="animate-spin text-slate-400" />
              </div>
            ) : agentMessages.filter((m) => !isContextMessageKind(messageKinds[m.id])).length === 0 ? (
              <div className="pt-2">
                <p className="text-sm font-medium text-[#1B2433] mb-3 px-1">
                  Vertax 可以通过以下方式改进这篇帖子：
                </p>
                <ul className="space-y-3 text-sm text-[#526071] mb-5 px-1">
                  {chatSuggestions.map((s, i) => (
                    <li key={i} className="flex gap-2 items-start">
                      <span className="shrink-0">{s.icon}</span>
                      <div>
                        <span className="font-medium text-[#1B2433]">{s.label}：</span>
                        <span>"{s.desc}"</span>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="text-sm font-medium text-[#1B2433] mb-3 px-1">你想怎么做？</p>
                {/* Quick suggestion buttons */}
                <div className="space-y-2 px-1">
                  {chatSuggestions.map((s, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        void handleChatSend(`${s.label}：${s.desc}`);
                      }}
                      className="w-full flex items-start gap-2 rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-left text-[13px] text-[#526071] transition hover:border-[#D4AF37]/40 hover:bg-[#D4AF37]/5"
                    >
                      <span className="shrink-0">{s.icon}</span>
                      <span>
                        <span className="font-medium text-[#1B2433]">{s.label}</span>
                        <span className="text-[#526071]"> — {s.desc}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <Bubble.List
                role={{
                  assistant: {
                    placement: "start",
                    variant: "shadow",
                    contentRender: (content: React.ReactNode) => (
                      <div className="whitespace-pre-wrap break-words text-[13px] leading-[1.75] text-[#1B2433]">{content}</div>
                    ),
                    styles: {
                      content: {
                        background: "#FFFCF7",
                        border: "1px solid rgba(232,224,208,0.92)",
                        boxShadow: "0 12px 28px -18px rgba(0,0,0,0.28)",
                      },
                    },
                  },
                  user: {
                    placement: "end",
                    variant: "shadow",
                    contentRender: (content: React.ReactNode) => (
                      <div className="whitespace-pre-wrap break-words text-[13px] leading-[1.75] text-[#F7F3E8]">{content}</div>
                    ),
                    styles: {
                      content: {
                        background: "linear-gradient(135deg, #0F1B2D 0%, #16263C 100%)",
                        border: "1px solid rgba(212,175,55,0.22)",
                        boxShadow: "0 12px 28px -18px rgba(0,0,0,0.34)",
                      },
                    },
                  },
                }}
                items={chatBubbleItems}
                autoScroll={false}
                style={{ paddingBottom: 4 }}
              />
            )}
          </div>
          <div className="p-3 border-t border-[#E8E0D0]">
            <div className="flex items-end gap-2">
              <textarea
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (chatInput.trim() && !isAgentBusy) {
                      void handleChatSend(chatInput);
                    }
                  }
                }}
                placeholder="输入消息..."
                rows={1}
                onInput={(e) => {
                  const target = e.currentTarget;
                  target.style.height = "auto";
                  const lineHeight = 20; // approximate
                  const maxHeight = lineHeight * 4; // max 4 rows
                  const newHeight = Math.min(target.scrollHeight, maxHeight);
                  target.style.height = `${newHeight}px`;
                  target.style.overflow = target.scrollHeight > maxHeight ? "auto" : "hidden";
                }}
                className="flex-1 rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none focus:border-[#D4AF37] resize-none min-h-[36px]"
                style={{ lineHeight: "20px" }}
              />
              <button
                type="button"
                title={isAgentBusy ? "停止生成" : "发送"}
                onClick={() => {
                  if (isAgentBusy) {
                    stopAgent();
                    return;
                  }
                  void handleChatSend(chatInput);
                }}
                disabled={!isAgentBusy && !chatInput.trim()}
                className="group relative p-2 rounded-lg bg-[#0B1B2B] text-white hover:bg-[#1a2d3f] disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
              >
                {isAgentBusy ? (
                  <>
                    <Loader2 size={14} className="animate-spin group-hover:hidden" />
                    <Square size={14} className="hidden fill-current group-hover:block" />
                  </>
                ) : (
                  <Upload size={14} />
                )}
              </button>
            </div>
            <div className="mt-1 text-[11px] text-slate-400 px-1">Enter 发送，Shift + Enter 换行</div>
          </div>
        </div>

        {/* Center: Content preview */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="max-w-2xl mx-auto space-y-6">
            {/* Title */}
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h5 className="text-sm font-medium text-slate-500">标题</h5>
                {editingTextField === "title" ? (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => cancelEditTextField("title")}
                    className="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                    title="取消编辑"
                  >
                    <X size={14} />
                  </button>
                ) : titleDirty ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => revertTextField("title")}
                      disabled={isSavingText}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E8E0D0] bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Undo2 size={12} /> 恢复
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveTextField("title")}
                      disabled={isSavingText}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#0B1B2B] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#10263B] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSavingText ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                      保存
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyText(draftTitle, "标题", "title")}
                      disabled={!draftTitle.trim() || copyingField !== null}
                      className="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                      title="复制标题"
                    >
                      {copyingField === "title" ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditTextField("title")}
                      className="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                      title="编辑标题"
                    >
                      <SquarePen size={14} />
                    </button>
                  </div>
                )}
              </div>
              {editingTextField === "title" ? (
                <div className="rounded-xl border border-[#D4AF37] bg-white p-3 ring-2 ring-[#D4AF37]/15">
                  <input
                    ref={titleInputRef}
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onBlur={finishEditTextField}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        (e.target as HTMLInputElement).blur();
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        cancelEditTextField("title");
                      }
                    }}
                    placeholder="输入标题..."
                    className="w-full bg-transparent text-base font-semibold text-[#0B1B2B] outline-none placeholder:text-slate-300"
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-[#E8E0D0] bg-white p-4">
                  {draftTitle ? (
                    <p className="text-base font-semibold text-[#0B1B2B]">{draftTitle}</p>
                  ) : (
                    <p className="text-sm text-slate-400">暂无标题，点击右上角编辑</p>
                  )}
                </div>
              )}
            </div>

            {/* Text content */}
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h5 className="text-sm font-medium text-slate-500">正文</h5>
                {editingTextField === "text" ? (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => cancelEditTextField("text")}
                    className="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                    title="取消编辑"
                  >
                    <X size={14} />
                  </button>
                ) : textDirty ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => revertTextField("text")}
                      disabled={isSavingText}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E8E0D0] bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Undo2 size={12} /> 恢复
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveTextField("text")}
                      disabled={isSavingText}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#0B1B2B] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#10263B] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSavingText ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                      保存
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyText(draftTextContent, "正文", "text")}
                      disabled={!draftTextContent.trim() || copyingField !== null}
                      className="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                      title="复制正文"
                    >
                      {copyingField === "text" ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditTextField("text")}
                      className="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                      title="编辑正文"
                    >
                      <SquarePen size={14} />
                    </button>
                  </div>
                )}
              </div>
              {editingTextField === "text" ? (
                <div className="rounded-xl border border-[#D4AF37] bg-white p-3 ring-2 ring-[#D4AF37]/15">
                  <textarea
                    ref={textInputRef}
                    value={draftTextContent}
                    onChange={(e) => setDraftTextContent(e.target.value)}
                    onBlur={finishEditTextField}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        cancelEditTextField("text");
                      }
                    }}
                    placeholder="输入正文..."
                    rows={Math.max(14, draftTextContent.split("\n").length + 2)}
                    className="min-h-[280px] w-full resize-y bg-transparent text-sm leading-relaxed text-[#0B1B2B] outline-none placeholder:text-slate-300 whitespace-pre-wrap"
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-[#E8E0D0] bg-white p-4">
                  {draftTextContent ? (
                    <p className="text-sm text-[#0B1B2B] leading-relaxed whitespace-pre-wrap">{draftTextContent}</p>
                  ) : (
                    <p className="text-sm text-slate-400">暂无正文，点击右上角编辑</p>
                  )}
                </div>
              )}
            </div>

            {/* Image */}
            {(content.contentType === "image_post" || draftImageUrl || content.imageUrl) && (
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h5 className="text-sm font-medium text-slate-500">图片</h5>
                  {imageDirty ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => revertMediaField("image")}
                        disabled={isSavingText || isUploadingMedia}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E8E0D0] bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Undo2 size={12} /> 恢复
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveTextField("image")}
                        disabled={isSavingText || isUploadingMedia}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#0B1B2B] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#10263B] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isSavingText ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                        保存
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyMedia("image")}
                        disabled={!(draftImageUrl || content.imageUrl) || copyingField !== null}
                        className="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                        title="复制图片"
                      >
                        {copyingField === "image" ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => imageFileInputRef.current?.click()}
                        disabled={isUploadingMedia}
                        className="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-50"
                        title="选择本地图片替换"
                      >
                        {isUploadingMedia ? <Loader2 size={14} className="animate-spin" /> : <SquarePen size={14} />}
                      </button>
                    </div>
                  )}
                </div>
                <input
                  ref={imageFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    void handleLocalMediaUpload("image", file);
                  }}
                />
                <div className={`rounded-xl border bg-white p-2 ${imageDirty ? "border-amber-300 ring-2 ring-amber-200/60" : "border-[#E8E0D0]"}`}>
                  {(draftImageUrl || content.imageUrl) ? (
                    <img src={draftImageUrl || content.imageUrl || ""} alt="" className="w-full rounded-lg" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => imageFileInputRef.current?.click()}
                      className="flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[#E8E0D0] bg-[#FAFAF8] px-4 py-10 text-sm text-slate-400 hover:bg-[#FCFAF7]"
                    >
                      <Upload size={18} />
                      点击上传图片
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Video */}
            {(content.contentType === "video_post" || draftVideoUrl || content.videoUrl) && (
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h5 className="text-sm font-medium text-slate-500">视频</h5>
                  {videoDirty ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => revertMediaField("video")}
                        disabled={isSavingText || isUploadingMedia}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E8E0D0] bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-[#FCFAF7] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Undo2 size={12} /> 恢复
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveTextField("video")}
                        disabled={isSavingText || isUploadingMedia}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#0B1B2B] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#10263B] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isSavingText ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                        保存
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyMedia("video")}
                        disabled={!(draftVideoUrl || content.videoUrl) || copyingField !== null}
                        className="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                        title="复制视频"
                      >
                        {copyingField === "video" ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => videoFileInputRef.current?.click()}
                        disabled={isUploadingMedia}
                        className="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-50"
                        title="选择本地视频替换"
                      >
                        {isUploadingMedia ? <Loader2 size={14} className="animate-spin" /> : <SquarePen size={14} />}
                      </button>
                    </div>
                  )}
                </div>
                <input
                  ref={videoFileInputRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    void handleLocalMediaUpload("video", file);
                  }}
                />
                <div className={`rounded-xl border bg-white p-2 ${videoDirty ? "border-amber-300 ring-2 ring-amber-200/60" : "border-[#E8E0D0]"}`}>
                  {(draftVideoUrl || content.videoUrl) ? (
                    <video src={draftVideoUrl || content.videoUrl || ""} controls className="w-full rounded-lg" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => videoFileInputRef.current?.click()}
                      className="flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[#E8E0D0] bg-[#FAFAF8] px-4 py-10 text-sm text-slate-400 hover:bg-[#FCFAF7]"
                    >
                      <Upload size={18} />
                      点击上传视频
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Platform selection + Scheduled time */}
        <div className="w-72 border-l border-[#E8E0D0] flex flex-col bg-[#FAFAF8]">
          {/* Scheduled time picker */}
          <div className="px-4 py-3 border-b border-[#E8E0D0]">
            <h4 className="text-sm font-medium text-slate-500 mb-2">发布于</h4>
            <DateTimePicker
              value={pendingScheduledAt ?? undefined}
              onChange={handleScheduledAtChange}
              mode="datetime"
              placeholder="未设置"
              className="w-full"
            />
          </div>

          {/* Platform list header */}
          <div className="px-4 py-3 border-b border-[#E8E0D0]">
            <h4 className="text-sm font-medium text-[#0B1B2B]">
              {(() => {
                const connectedCount = pendingPlatforms.filter((p) =>
                  isPlatformConnected(integrationMode, activeStatuses, p),
                ).length;
                const unconnectedCount = pendingPlatforms.filter(
                  (p) => !isPlatformConnected(integrationMode, activeStatuses, p) && !isPlatformUnsupported(integrationMode, p),
                ).length;
                const unsupportedCount = pendingPlatforms.filter((p) =>
                  isPlatformUnsupported(integrationMode, p),
                ).length;
                if (pendingPlatforms.length === 0) {
                  return <span className="text-slate-400">发布到 0 个平台</span>;
                }
                if (unconnectedCount > 0 || unsupportedCount > 0) {
                  return <>发布到 <span className="text-slate-500">{connectedCount} 个平台</span> <span className="text-slate-400">({unconnectedCount}个未连接{unsupportedCount > 0 ? `，${unsupportedCount}个未支持` : ""})</span></>;
                }
                return <>发布到 <span className="text-slate-500">{connectedCount} 个平台</span></>;
              })()}
            </h4>
          </div>

          {/* Platform list */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            {campaignPlatforms.map((platformId) => {
              const status = activeStatuses[platformId];
              const unsupported = isPlatformUnsupported(integrationMode, platformId);
              const isConnected = !unsupported && isPlatformConnected(integrationMode, activeStatuses, platformId);
              const isConnecting = connectingPlatforms[platformId];
              const isSelected = pendingPlatforms.includes(platformId);
              const platformLabel =
                SOCIAL_INTEGRATION_PLATFORM_LABELS[platformId] ||
                PUBLISH_CONFIG_PLATFORM_LABELS[platformId] ||
                platformId;
              const isHovered = hoveredPlatform === platformId;
              const publishError = platformPublishErrors[platformId];
              const isPublishingPlatform = publishingPlatformId === platformId;

              return (
                <div
                  key={platformId}
                  className={`flex items-center gap-3 rounded-lg border p-3 transition-colors ${
                    unsupported
                      ? 'border-[#E8E0D0] bg-slate-50'
                      : isConnected
                      ? isSelected
                        ? 'border-[#D4AF37] bg-[#D4AF37]/5'
                        : 'border-[#E8E0D0] bg-white'
                      : 'border-[#E8E0D0] bg-white'
                  }`}
                  onMouseEnter={() => !isConnected && !unsupported && setHoveredPlatform(platformId)}
                  onMouseLeave={() => setHoveredPlatform(null)}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => handlePlatformToggle(platformId)}
                    disabled={!isConnected || isSaving || unsupported}
                    className="w-4 h-4 rounded border-slate-300 text-[#D4AF37] focus:ring-[#D4AF37] disabled:opacity-40 disabled:cursor-not-allowed"
                  />
                  <PlatformIcon platform={platformId} size={24} />
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium truncate ${isConnected ? 'text-[#0B1B2B]' : 'text-slate-400'}`}>{platformLabel}</p>
                    {unsupported ? (
                      <p className="text-xs text-slate-400">未支持</p>
                    ) : isConnected ? (
                      <p className="text-xs text-green-600 flex items-center gap-1">
                        <Check size={10} />
                        {status?.accountName || '已连接'}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-400">未连接</p>
                    )}
                  </div>
                  {isPublishingPlatform && (
                    <TooltipProvider delayDuration={200}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex shrink-0 text-[#D4AF37]" aria-label="发布中">
                            <Loader2 size={16} className="animate-spin" />
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="left" className="text-xs">
                          发布中…
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                  {publishError && !isPublishingPlatform && (
                    <TooltipProvider delayDuration={200}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex shrink-0 cursor-help text-red-500" aria-label="发布失败">
                            <AlertCircle size={16} />
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="left" className="max-w-xs whitespace-pre-wrap break-words text-xs">
                          {publishError}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                  {!unsupported && !isConnected && isHovered && (
                    <button
                      onClick={(e) => { e.stopPropagation(); void handlePlatformConnect(platformId); }}
                      disabled={isConnecting}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E8E0D0] bg-white px-2.5 py-1 text-xs font-medium text-[#0B1B2B] hover:bg-slate-50 disabled:opacity-50"
                    >
                      {isConnecting ? (
                        <><Loader2 size={12} className="animate-spin" /> 连接中</>
                      ) : (
                        <>去连接 <ChevronRight size={12} /></>
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Campaign info */}
          {campaign && (
            <div className="px-4 py-3 border-t border-[#E8E0D0]">
              <p className="text-xs font-medium text-slate-400 mb-1">所属活动</p>
              <p className="text-sm font-medium text-[#0B1B2B] truncate">{campaign.name}</p>
              {strategy && (
                <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                  <Sparkles size={12} className="text-purple-500" />
                  {strategy.name}
                </p>
              )}
            </div>
          )}

          {/* Save / Revert buttons */}
          {hasChanges && (
            <div className="px-4 py-3 border-t border-[#E8E0D0] flex items-center gap-2">
              <button
                onClick={handleRevert}
                disabled={isSaving}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E8E0D0] bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                <Undo2 size={14} /> 恢复
              </button>
              <button
                onClick={handleSave}
                disabled={isSaving}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1B2B] px-3 py-2 text-sm font-medium text-white hover:bg-[#1a2d3f] disabled:opacity-50"
              >
                {isSaving ? (
                  <><Loader2 size={14} className="animate-spin" /> 保存中</>
                ) : (
                  <><Save size={14} /> 保存</>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Add Prompt Modal (for non-active campaigns)
function AddPromptModal({ onClose, onAdded }: { onClose: () => void; onAdded: (topic: string) => void }) {
  const [topic, setTopic] = useState("");

  const handleAdd = () => {
    if (!topic.trim()) {
      toast.warning("请输入主题内容");
      return;
    }
    onAdded(topic.trim());
    onClose();
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#0B1B2B]/30 px-4 backdrop-blur-[2px] [&_button:not(:disabled)]:cursor-pointer [&_button:disabled]:cursor-not-allowed">
      <div className="w-full max-w-lg rounded-2xl border border-[#E8E0D0] bg-white shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E8E0D0]">
          <h3 className="text-lg font-semibold text-[#0B1B2B]">添加提示词</h3>
          <button onClick={onClose} className="cursor-pointer rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X size={18} />
          </button>
        </div>
        <div className="px-6 py-5">
          <p className="text-sm text-slate-500 mb-4">
            添加帖子生成主题。主题将决定帖子的视觉风格与文案方向。
          </p>
          <textarea
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="描述您的帖子主题..."
            rows={4}
            className="w-full rounded-xl border border-[#E8E0D0] bg-white px-4 py-3 text-sm text-[#0B1B2B] placeholder:text-slate-500 outline-none transition-colors focus:border-[#D4AF37]"
          />
        </div>
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#E8E0D0]">
          <button onClick={onClose} className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl px-4 text-sm font-medium text-slate-600 hover:bg-[#FCFAF7]">
            取消
          </button>
          <button onClick={handleAdd} disabled={!topic.trim()} className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl bg-[#0B1B2B] px-5 text-sm font-medium text-white hover:bg-[#10263B] disabled:cursor-not-allowed disabled:opacity-50">
            添加提示词
          </button>
        </div>
      </div>
    </div>
  );
}