"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useChat } from "@ai-sdk/react";
import { type UIMessage } from "ai";

import { OpenAIAgentChatTransport } from "@/lib/customer/openai-agent-chat-transport";
import {
  ArrowsAltOutlined,
  CompressOutlined,
  DeleteOutlined,
  ReloadOutlined,
  RobotOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Bubble, Sender, Think } from "@ant-design/x";
import { Button, ConfigProvider, Space } from "antd";
import {
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CircleCheckBig,
  FileText,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";

import { renderAssistantMarkdown } from "@/lib/customer/assistant-markdown";
import { decisionCenterQuickPrompts } from "@/lib/decision-center-static";
import {
  createAssistantSession,
  getAssistantMessages,
  saveAssistantMessage,
  RelatedType,
  type AssistantMessage,
} from "@/lib/assistant/python-client";

// 首页 AI 助理的二级关联 ID 写死为 "1"
const HOME_RELATED_ID = "1";

const SESSION_STORAGE_KEY = "assistant_session_id";

function generateMessageId(): string {
  return crypto.randomUUID();
}

/** Convert stored AssistantMessage[] to UIMessage[] for replay */
function storedMessagesToUIMessages(messages: AssistantMessage[]): UIMessage[] {
  return messages.map((msg) => ({
    id: msg.id,
    role: msg.role,
    parts: [
      ...(msg.reasoning ? [{ type: "reasoning" as const, text: msg.reasoning }] : []),
      { type: "text" as const, text: msg.content },
    ],
  }));
}

function getMessageText(message: UIMessage) {
  return (message.parts ?? [])
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("")
    .trim();
}

function getMessageReasoning(message: UIMessage) {
  return (message.parts ?? [])
    .map((part) => (part.type === "reasoning" ? part.text : ""))
    .join("\n")
    .trim();
}

function formatErrorText(message: string) {
  const normalized = message.trim();

  if (!normalized) {
    return "对话暂时失败，请稍后重试。";
  }

  if (/timeout|timed out|超时/i.test(normalized)) {
    return "请求超时，请缩短问题后再试。";
  }

  return normalized;
}

type DecisionCenterAssistantProps = {
  expanded: boolean;
  onToggleExpand: () => void;
  assistantSubtitle?: string;
};

type DecisionBubbleItem = {
  key: string;
  role: "user" | "assistant" | "error";
  content: string | ReactNode;
  streaming: boolean;
};

export function DecisionCenterAssistant({
  expanded,
  onToggleExpand,
  assistantSubtitle = "在线 · 决策中心助理",
}: DecisionCenterAssistantProps) {
  const [input, setInput] = useState("");
  const [quickPromptsExpanded, setQuickPromptsExpanded] = useState(false);
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({});
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const savedMessageIds = useRef(new Set<string>());
  const prevStatusRef = useRef<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const transport = useMemo(
    () => new OpenAIAgentChatTransport(),
    [],
  );
  const { messages, sendMessage, setMessages, status, stop, error, clearError } = useChat({
    transport,
  });

  // Load session on mount
  useEffect(() => {
    let cancelled = false;

    async function loadSession() {
      const storedId = typeof localStorage !== "undefined" ? localStorage.getItem(SESSION_STORAGE_KEY) : null;

      if (storedId) {
        // Load messages from stored session
        try {
          const storedMessages = await getAssistantMessages(storedId);
          if (!cancelled) {
            setSessionId(storedId);
            savedMessageIds.current = new Set(storedMessages.map((m) => m.id));
            if (storedMessages.length > 0) {
              setMessages(storedMessagesToUIMessages(storedMessages));
            }
          }
        } catch {
          if (!cancelled) {
            setSessionId(storedId);
          }
        } finally {
          if (!cancelled) setIsLoadingHistory(false);
        }
        return;
      }

      // No stored session — create one
      try {
        const session = await createAssistantSession({
          relatedType: RelatedType.HOME,
          relatedId: HOME_RELATED_ID,
        });
        if (!cancelled) {
          setSessionId(session.id);
          setIsLoadingHistory(false);
          if (typeof localStorage !== "undefined") {
            localStorage.setItem(SESSION_STORAGE_KEY, session.id);
          }
        }
      } catch {
        if (!cancelled) setIsLoadingHistory(false);
      }
    }

    loadSession();
    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const element = scrollerRef.current;

    if (!element || isLoadingHistory) {
      return;
    }

    // 切回首页恢复历史时不要平滑滚动，直接落到底部
    const jumpToBottom = () => {
      element.scrollTop = element.scrollHeight;
    };
    jumpToBottom();
    const rafId = requestAnimationFrame(jumpToBottom);
    return () => cancelAnimationFrame(rafId);
  }, [messages, status, error, isLoadingHistory]);

  // Save assistant message when streaming finishes (status: streaming → ready)
  useEffect(() => {
    const prevStatus = prevStatusRef.current;
    prevStatusRef.current = status;

    if (prevStatus !== "streaming" && prevStatus !== "submitted") return;
    if (status !== "ready" && status !== "error") return;
    if (!sessionId) return;

    // Find the last assistant message that hasn't been saved yet
    const lastAssistant = [...messages].reverse().find((m) => {
      if (m.role !== "assistant") return false;
      if (savedMessageIds.current.has(m.id)) return false;
      const content = getMessageText(m);
      const reasoning = getMessageReasoning(m);
      return Boolean(content || reasoning);
    });

    if (!lastAssistant) return;

    const msgId = generateMessageId();
    savedMessageIds.current.add(lastAssistant.id);
    void saveAssistantMessage(sessionId, {
      id: msgId,
      role: "assistant",
      content: getMessageText(lastAssistant),
      reasoning: getMessageReasoning(lastAssistant) || undefined,
    });
  }, [status, messages, sessionId]);

  const isBusy = status === "submitted" || status === "streaming";
  const hasConversation = messages.length > 0;
  const lastAssistantMessage = [...messages].reverse().find((message) => message.role === "assistant");
  const lastUserMessageIndex = [...messages].map((message) => message.role).lastIndexOf("user");
  const currentTurnMessages = lastUserMessageIndex >= 0 ? messages.slice(lastUserMessageIndex + 1) : messages;
  const hasAssistantActivity = currentTurnMessages.some((message) => {
    if (message.role !== "assistant") {
      return false;
    }

    const content = getMessageText(message);
    const reasoning = getMessageReasoning(message);
    return Boolean(content || reasoning || (message.parts?.length ?? 0) > 0);
  });
  const shouldShowPendingAssistant = isBusy && !hasAssistantActivity;

  const bubbleItems = useMemo<DecisionBubbleItem[]>(() => {
    const baseItems: DecisionBubbleItem[] = [];

    for (const message of messages) {
        const content = getMessageText(message);
        const reasoning = getMessageReasoning(message);

        if (!content && !reasoning) {
          continue;
        }

        const isStreaming =
          isBusy &&
          message.role === "assistant" &&
          message.id === lastAssistantMessage?.id;

        const renderedContent =
          message.role === "assistant" ? (
            <div className="space-y-3">
              {reasoning ? (
                <Think
                  defaultExpanded={false}
                  expanded={expandedReasoning[message.id] ?? false}
                  onExpand={(nextExpanded) => {
                    setExpandedReasoning((previous) => ({
                      ...previous,
                      [message.id]: nextExpanded,
                    }));
                  }}
                  loading={isStreaming && !content}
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
              {content ? (
                <div
                  className="assistant-markdown text-[14px] text-[#1B2433]"
                  dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(content) }}
                />
              ) : null}
            </div>
          ) : (
            content
          );

        baseItems.push({
          key: message.id,
          role: message.role === "user" ? "user" : "assistant",
          content: renderedContent,
          streaming: isStreaming,
        });
    }

    if (shouldShowPendingAssistant) {
      baseItems.push({
        key: "assistant-pending",
        role: "assistant",
        content: <span className="tracking-[0.3em] text-[#526071]">...</span>,
        streaming: true,
      });
    }

    if (error) {
      baseItems.push({
        key: `error-${error.message}`,
        role: "error",
        content: formatErrorText(error.message),
        streaming: false,
      });
    }

    return baseItems;
  }, [error, expandedReasoning, isBusy, lastAssistantMessage?.id, messages, shouldShowPendingAssistant]);

  const emptyPromptItems = useMemo(
    () => [
      {
        label: "生成今日简报",
        prompt: decisionCenterQuickPrompts[0]?.prompt ?? "请基于当前决策中心快照，给我一版今日经营简报和三条下一步动作。",
        icon: FileText,
      },
      {
        label: "回顾本周推进",
        prompt: decisionCenterQuickPrompts[1]?.prompt ?? "请回顾本周已经推进的事项，并指出哪些已经形成明显成果。",
        icon: TrendingUp,
      },
      {
        label: "聚焦高意向客户",
        prompt: decisionCenterQuickPrompts[2]?.prompt ?? "现在最值得优先推进的高意向客户和市场动作是什么？",
        icon: Target,
      },
      {
        label: "需要我拍板什么",
        prompt: decisionCenterQuickPrompts[3]?.prompt ?? "有哪些事项已经到了需要我拍板或明确方向的阶段？",
        icon: CircleCheckBig,
      },
      {
        label: "识别增长阻塞",
        prompt: decisionCenterQuickPrompts[4]?.prompt ?? "请基于当前决策中心快照，判断目前增长推进的主要阻塞点，并给出优先处理顺序。",
        icon: CircleAlert,
      },
    ],
    [],
  );

  const roleConfig = useMemo(
    () => ({
      assistant: {
        placement: "start" as const,
        variant: "shadow" as const,
        avatar: (
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0F1B2D] text-[#D4AF37]">
            <RobotOutlined />
          </div>
        ),
        contentRender: (content: React.ReactNode) => (
          <div className="whitespace-pre-wrap break-words text-[14px] leading-7 text-[#1B2433]">{content}</div>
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
        placement: "end" as const,
        variant: "shadow" as const,
        avatar: (
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#D4AF37] text-[#0B1220]">
            <UserOutlined />
          </div>
        ),
        contentRender: (content: React.ReactNode) => (
          <div className="whitespace-pre-wrap break-words text-[14px] leading-7 text-[#F7F3E8]">{content}</div>
        ),
        styles: {
          content: {
            background: "linear-gradient(135deg, #0F1B2D 0%, #16263C 100%)",
            border: "1px solid rgba(212,175,55,0.22)",
            boxShadow: "0 12px 28px -18px rgba(0,0,0,0.34)",
          },
        },
      },
      error: {
        placement: "start" as const,
        variant: "outlined" as const,
        avatar: (
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#7F1D1D] text-[#FDE7E7]">
            <ReloadOutlined />
          </div>
        ),
        contentRender: (content: React.ReactNode) => (
          <div className="whitespace-pre-wrap break-words text-[14px] leading-7 text-[#FDE7E7]">{content}</div>
        ),
        styles: {
          content: {
            background: "rgba(127,29,29,0.92)",
            border: "1px solid rgba(239,68,68,0.24)",
          },
        },
      },
    }),
    [],
  );

  async function handleSubmit(nextValue: string) {
    const prompt = nextValue.trim();

    if (!prompt || status !== "ready" || !sessionId) {
      return;
    }

    clearError();
    setInput("");

    // Save user message
    const userMsgId = generateMessageId();
    savedMessageIds.current.add(userMsgId);
    void saveAssistantMessage(sessionId, {
      id: userMsgId,
      role: "user",
      content: prompt,
    });

    await sendMessage({ text: prompt });
  }

  return (
    <ConfigProvider
      theme={{
        token: {
          colorPrimary: "#D4AF37",
          colorText: "#1B2433",
          colorTextSecondary: "#526071",
          colorBgBase: "#F7F3E8",
          colorBgContainer: "#FFFCF7",
          colorBorder: "#E8E0D0",
          borderRadius: 18,
          borderRadiusLG: 22,
          fontFamily: "var(--font-inter)",
        },
      }}
    >
      <section className="module-card animate-slide-up-delay-1 decision-assistant-shell flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-[28px] border border-[rgba(232,224,208,0.92)]">
        <div className="module-header-bar flex items-start justify-between gap-4 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-[rgba(247,243,232,0.78)]">
              <Sparkles className="h-4 w-4 text-[#D4AF37]" />
              <span>VertaX AI 出海助理</span>
            </div>
            <p className="mt-1 text-xs text-[rgba(247,243,232,0.56)]">
              {assistantSubtitle}
            </p>
          </div>

          <Space size={8}>
            <Button
              type="default"
              icon={expanded ? <CompressOutlined /> : <ArrowsAltOutlined />}
              onClick={onToggleExpand}
              className="!rounded-full !border-[rgba(212,175,55,0.24)] !bg-[rgba(212,175,55,0.08)] !text-[#F7F3E8] shadow-none"
            />
            <Button
              type="default"
              icon={<DeleteOutlined />}
              onClick={async () => {
                setMessages([]);
                setExpandedReasoning({});
                setQuickPromptsExpanded(false);
                clearError();
                savedMessageIds.current.clear();

                // Create new session
                try {
                  const session = await createAssistantSession({
                    relatedType: RelatedType.HOME,
                    relatedId: HOME_RELATED_ID,
                  });
                  setSessionId(session.id);
                  if (typeof localStorage !== "undefined") {
                    localStorage.setItem(SESSION_STORAGE_KEY, session.id);
                  }
                } catch {
                  setSessionId(null);
                }
              }}
              className="!rounded-full !border-[rgba(212,175,55,0.24)] !bg-[rgba(212,175,55,0.08)] !text-[#F7F3E8] shadow-none"
            >
              新对话
            </Button>
          </Space>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 bg-[linear-gradient(180deg,#F4EFE5_0%,#EFE8DB_100%)] p-4 md:p-5">
          <div
            ref={scrollerRef}
            className="scrollbar-customer decision-assistant-scroll flex-1 min-h-0 overflow-y-auto rounded-[24px] border border-[rgba(11,18,32,0.08)] bg-[rgba(255,252,247,0.82)] p-3 sm:p-4"
          >
            {isLoadingHistory ? (
              <div className="flex h-full min-h-0 items-center justify-center">
                <span className="text-sm text-slate-400">加载中...</span>
              </div>
            ) : bubbleItems.length === 0 ? (
              <div className="flex h-full min-h-0 flex-col items-center justify-center rounded-[20px] bg-[linear-gradient(180deg,rgba(255,252,247,0.92)_0%,rgba(247,243,232,0.82)_100%)] px-5 py-6 text-center sm:px-8">
                <div className="relative flex h-[72px] w-[72px] items-center justify-center rounded-[24px] border border-[rgba(212,175,55,0.16)] bg-[linear-gradient(180deg,rgba(255,250,239,1)_0%,rgba(248,239,216,0.96)_100%)] text-[#8B6A16] shadow-[0_14px_30px_-22px_rgba(122,91,0,0.5),inset_0_1px_0_rgba(255,255,255,0.85)]">
                  <span className="absolute inset-x-3 top-0 h-px bg-[rgba(255,255,255,0.88)]" />
                  <span className="absolute right-2.5 top-2.5 h-1.5 w-1.5 rounded-full bg-[rgba(212,175,55,0.32)]" />
                  <Sparkles className="h-8 w-8" strokeWidth={1.95} />
                </div>

                <div className="mt-5 text-[18px] font-semibold tracking-tight text-[#1B2433] sm:text-[20px]">
                  可以开始推进
                </div>
                <p className="mt-3 max-w-[620px] text-sm leading-7 text-[#526071] sm:text-[15px]">
                  我会把当前进展整理成清晰判断和可推进动作，帮助你把出海节奏往前推。
                </p>

                <div className="mt-7 grid w-full max-w-[620px] grid-cols-2 gap-3">
                  {emptyPromptItems.map((item) => {
                    const Icon = item.icon;
                    const isLastOddItem = emptyPromptItems.length % 2 === 1 && item.label === emptyPromptItems[emptyPromptItems.length - 1]?.label;

                    return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        void handleSubmit(item.label);
                      }}
                      className={`inline-flex h-12 items-center justify-start gap-2 whitespace-nowrap rounded-[14px] border border-[rgba(212,175,55,0.24)] bg-[rgba(255,252,247,0.92)] px-5 text-[13px] text-[#526071] transition hover:border-[rgba(212,175,55,0.38)] hover:bg-[rgba(212,175,55,0.08)] ${isLastOddItem ? "col-span-2 w-[calc(50%-0.375rem)] justify-self-center" : "w-full min-w-0"}`}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-[#526071]" />
                      <span className="block min-w-0">{item.label}</span>
                    </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <Bubble.List
                items={bubbleItems}
                role={roleConfig}
                autoScroll={false}
                style={{ paddingBottom: 4 }}
              />
            )}
          </div>

          <div className="rounded-[24px] border border-[rgba(212,175,55,0.18)] bg-[#FFFCF7] p-3 shadow-[0_20px_32px_-28px_rgba(0,0,0,0.42)]">
            {hasConversation ? (
              <div className="mb-2">
                <button
                  type="button"
                  onClick={() => setQuickPromptsExpanded((previous) => !previous)}
                  className="flex w-full items-center justify-between gap-2 rounded-[12px] px-1 py-1 text-left text-[12px] text-[#6B7280] transition hover:text-[#526071]"
                >
                  <span className="font-medium text-[#526071]">快捷提问</span>
                  {quickPromptsExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                  )}
                </button>
                {quickPromptsExpanded ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {emptyPromptItems.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.label}
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            void handleSubmit(item.label);
                          }}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[rgba(212,175,55,0.22)] bg-[rgba(255,252,247,0.96)] px-2.5 py-1 text-[11px] text-[#526071] transition hover:border-[rgba(212,175,55,0.38)] hover:bg-[rgba(212,175,55,0.08)] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Icon className="h-3 w-3 shrink-0 opacity-70" />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
            <Sender
              value={input}
              loading={isBusy}
              submitType="enter"
              autoSize={{ minRows: 1, maxRows: 8 }}
              placeholder="例如：现在最值得我今天拍板的三件事是什么？"
              onChange={(value) => setInput(value)}
              onSubmit={(value) => {
                void handleSubmit(value);
              }}
              onCancel={stop}
              className="decision-assistant-sender"
              footer={
                <div className="flex items-center px-1 text-[12px] text-[#6B7280]">
                  <span>Enter 发送，Shift + Enter 换行</span>
                </div>
              }
            />
          </div>
        </div>
      </section>
    </ConfigProvider>
  );
}