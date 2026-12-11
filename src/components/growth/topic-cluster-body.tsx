"use client";

import { useMemo, useState } from "react";
import {
  BarChart3,
  BookOpen,
  ChevronRight,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  Target,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { resolveBuyerPersonaLabel, type BuyerPersona } from "@/lib/growth/buyer-personas";
import type { ContentMapItem, TopicClusterPayload } from "@/lib/growth/python-client";

const FUNNEL_COLORS: Record<string, { bg: string; text: string }> = {
  TOFU: { bg: "bg-sky-50", text: "text-sky-700" },
  MOFU: { bg: "bg-amber-50", text: "text-amber-700" },
  BOFU: { bg: "bg-emerald-50", text: "text-emerald-700" },
};

const CONTENT_TYPE_COLORS: Record<string, { bg: string; text: string }> = {
  BuyingGuide: { bg: "bg-[#F7F1E6]", text: "text-[#8B6F2E]" },
  Whitepaper: { bg: "bg-slate-100", text: "text-slate-700" },
  FAQ: { bg: "bg-violet-50", text: "text-violet-700" },
  Comparison: { bg: "bg-blue-50", text: "text-blue-700" },
  CaseStudy: { bg: "bg-emerald-50", text: "text-emerald-700" },
  TechnicalDoc: { bg: "bg-slate-100", text: "text-slate-700" },
};

type TopicClusterData = NonNullable<TopicClusterPayload["content"]["topicCluster"]>;

type PillarCluster = NonNullable<TopicClusterData["clusters"]>[number];

type QuestionDirection = {
  persona?: string;
  role?: string;
  question?: string;
  stage?: string;
  intent?: string;
  whyThisQuestion?: string;
};

type PublishingDirection = {
  mode?: string;
  canAutoPublish?: boolean;
  channel?: string;
  purpose?: string;
  reason?: string;
  contentTypes?: string[];
};

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function asQuestionDirections(value: unknown): QuestionDirection[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is QuestionDirection => Boolean(item) && typeof item === "object");
}

function asPublishingDirections(value: unknown): PublishingDirection[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is PublishingDirection => Boolean(item) && typeof item === "object");
}

function getPillarName(cluster: PillarCluster): string {
  return String(cluster.pillar || cluster.clusterName || "未命名主题");
}

function getContentMap(cluster: PillarCluster): ContentMapItem[] {
  if (!Array.isArray(cluster.contentMap)) return [];
  return cluster.contentMap.filter((item) => item && typeof item === "object" && item.title);
}

function confidenceLabel(confidence: number | null | undefined): { text: string; className: string } {
  const value = typeof confidence === "number" ? confidence : 0;
  if (value >= 0.8) return { text: "数据充分", className: "bg-emerald-50 text-emerald-700" };
  if (value >= 0.5) return { text: "建议补充知识", className: "bg-amber-50 text-amber-700" };
  return { text: "知识不足", className: "bg-slate-100 text-slate-600" };
}

function ContentTypeIcon({ type }: { type?: string }) {
  const className = "h-3.5 w-3.5";
  const color = CONTENT_TYPE_COLORS[type || ""]?.text || "text-slate-600";
  switch (type) {
    case "BuyingGuide":
      return <BookOpen className={cn(className, color)} />;
    case "Whitepaper":
    case "TechnicalDoc":
      return <FileText className={cn(className, color)} />;
    case "FAQ":
      return <HelpCircle className={cn(className, color)} />;
    case "Comparison":
      return <BarChart3 className={cn(className, color)} />;
    case "CaseStudy":
      return <Target className={cn(className, color)} />;
    default:
      return <FileText className={cn(className, color)} />;
  }
}

function resolveTargetRoleLabel(item: ContentMapItem, buyerPersonas: BuyerPersona[]): string | null {
  if (item.targetRole) {
    return resolveBuyerPersonaLabel(buyerPersonas, item.targetRole) || item.targetRole;
  }
  return null;
}

function ContentMapCard({ item, buyerPersonas }: { item: ContentMapItem; buyerPersonas: BuyerPersona[] }) {
  const typeColor = CONTENT_TYPE_COLORS[item.type || ""] || { bg: "bg-slate-100", text: "text-slate-600" };
  const funnelColor = FUNNEL_COLORS[item.funnel || ""] || { bg: "bg-slate-100", text: "text-slate-700" };
  const evidenceCount = Array.isArray(item.mustUseEvidenceIds) ? item.mustUseEvidenceIds.length : 0;
  const targetRoleLabel = resolveTargetRoleLabel(item, buyerPersonas);

  return (
    <div className="flex items-start gap-3 rounded-2xl border border-[#EDE4D4] bg-white p-4 transition-colors hover:border-[#D4AF37]/35">
      <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", typeColor.bg)}>
        <ContentTypeIcon type={item.type} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
          {item.type ? (
            <span className={cn("rounded px-2 py-0.5 text-[10px] font-medium", typeColor.bg, typeColor.text)}>
              {item.type}
            </span>
          ) : null}
          {item.funnel ? (
            <span className={cn("rounded px-2 py-0.5 text-[10px] font-medium", funnelColor.bg, funnelColor.text)}>
              {item.funnel}
            </span>
          ) : null}
          {item.intent ? (
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">{item.intent}</span>
          ) : null}
          {item.icpCoverageFill ? (
            <span className="rounded bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">系统补全</span>
          ) : null}
        </div>
        <h4 className="text-sm font-medium text-[#0B1B2B]">{item.title}</h4>
        {item.briefGoal ? <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.briefGoal}</p> : null}
        {(targetRoleLabel || item.targetQuestion) && (
          <div className="mt-2 space-y-0.5">
            {targetRoleLabel ? (
              <p className="text-[11px] text-slate-500">
                面向角色：<span className="text-[#0B1B2B]">{targetRoleLabel}</span>
              </p>
            ) : null}
            {item.targetQuestion ? <p className="text-[11px] text-slate-500">优先回答：{item.targetQuestion}</p> : null}
          </div>
        )}
        {evidenceCount > 0 ? (
          <p className="mt-2 text-[11px] text-emerald-700">引用 {evidenceCount} 条证据</p>
        ) : null}
      </div>
    </div>
  );
}

function PillarClusterCard({
  cluster,
  index,
  buyerPersonas,
}: {
  cluster: PillarCluster;
  index: number;
  buyerPersonas: BuyerPersona[];
}) {
  const [expanded, setExpanded] = useState(index === 0);
  const pillarName = getPillarName(cluster);
  const contentMap = getContentMap(cluster);
  const intent = typeof cluster.intent === "string" ? cluster.intent : "informational";

  return (
    <div className="overflow-hidden rounded-[20px] border border-[#EDE4D4] bg-[#FFFCF7]">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        className="flex w-full items-center gap-4 p-5 text-left transition-colors hover:bg-white"
      >
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/20 bg-[#FBF6EC]">
          <Layers className="h-5 w-5 text-[#9A7B2E]" strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-[#0B1B2B]">{pillarName}</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {intent} · {contentMap.length} 个内容方向
          </p>
        </div>
        <ChevronRight
          className={cn("h-5 w-5 shrink-0 text-slate-400 transition-transform", expanded && "rotate-90")}
        />
      </button>

      {expanded ? (
        <div className="space-y-3 border-t border-[#EDE4D4] bg-white/60 p-5">
          {contentMap.length === 0 ? (
            <p className="text-sm text-slate-500">该主题下暂无内容方向</p>
          ) : (
            contentMap.map((item, itemIndex) => (
              <ContentMapCard key={`${index}-${itemIndex}`} item={item} buyerPersonas={buyerPersonas} />
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

export interface TopicClusterBodyProps {
  content: TopicClusterPayload["content"];
  buyerPersonas?: BuyerPersona[];
  isLoading?: boolean;
  isSyncing?: boolean;
  syncLabel?: string;
}

export function TopicClusterBody({
  content,
  buyerPersonas = [],
  isLoading,
  isSyncing,
  syncLabel,
}: TopicClusterBodyProps) {
  const topicCluster = content?.topicCluster;
  const pillars = useMemo(() => {
    if (!topicCluster || !Array.isArray(topicCluster.clusters)) return [];
    return topicCluster.clusters.filter((item) => item && typeof item === "object");
  }, [topicCluster]);

  const contentDirectionCount = useMemo(
    () => pillars.reduce((total, pillar) => total + getContentMap(pillar).length, 0),
    [pillars]
  );

  const customerUnderstanding = asStringList(topicCluster?.customerUnderstanding);
  const buyerUnderstanding = asStringList(topicCluster?.buyerUnderstanding);
  const questionDirections = asQuestionDirections(topicCluster?.questionDirections);
  const publishingDirections = asPublishingDirections(topicCluster?.publishingDirections);
  const confidence = typeof content?.confidence === "number" ? content.confidence : null;
  const confidenceBadge = confidenceLabel(confidence);
  const hasInsights =
    customerUnderstanding.length > 0 ||
    buyerUnderstanding.length > 0 ||
    questionDirections.length > 0 ||
    publishingDirections.length > 0;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center rounded-[28px] border border-white/60 bg-white/90 py-16 text-muted-foreground shadow-sm">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        加载中…
      </div>
    );
  }

  if (isSyncing && pillars.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[28px] border border-white/60 bg-white/90 py-16 text-muted-foreground shadow-sm">
        <Loader2 className="mb-3 h-8 w-8 animate-spin text-[#9A7B2E]" />
        <p className="text-sm font-medium text-[#0B1B2B]">{syncLabel || "正在生成主题"}</p>
        <p className="mt-1 text-xs text-slate-500">AI 正在读取企业档案与证据库，请稍候…</p>
      </div>
    );
  }

  if (pillars.length === 0) {
    return (
      <div className="rounded-[28px] border border-white/60 bg-white/90 p-6 shadow-sm">
        <div className="rounded-2xl border border-dashed border-[#D4C4A8] bg-[#FFFCF7] p-12 text-center">
          <p className="text-base font-medium text-[#0B1B2B]">还没有主题集群</p>
          <p className="mt-2 text-sm text-slate-500">完善企业档案后，点击右上角「生成主题」，让 AI 帮你画出增长地图。</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-[24px] border border-[#0B1B2B]/10 bg-[#0B1B2B] p-6 text-white shadow-[0_16px_40px_-24px_rgba(11,27,43,0.65)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-[0.16em] text-[#D4AF37]/80 uppercase">Topic Cluster</p>
            <h2 className="mt-1 text-xl font-semibold">{topicCluster?.name || "主题集群"}</h2>
            <p className="mt-1 text-sm text-slate-300">
              {pillars.length} 个主题 · {contentDirectionCount} 个内容方向
            </p>
          </div>
          {confidence !== null ? (
            <span className={cn("rounded-full px-3 py-1 text-xs font-medium", confidenceBadge.className)}>
              {confidenceBadge.text}
            </span>
          ) : null}
        </div>
      </div>

      {hasInsights ? (
        <div className="grid gap-4 md:grid-cols-2">
          {customerUnderstanding.length > 0 ? (
            <div className="rounded-[20px] border border-[#EDE4D4] bg-white/90 p-4 shadow-sm">
              <h4 className="text-sm font-semibold text-[#0B1B2B]">客户认知</h4>
              <ul className="mt-2 space-y-1.5">
                {customerUnderstanding.map((item, index) => (
                  <li key={index} className="flex items-start gap-2 text-xs leading-relaxed text-slate-600">
                    <span className="text-[#9A7B2E]">•</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {buyerUnderstanding.length > 0 ? (
            <div className="rounded-[20px] border border-[#EDE4D4] bg-white/90 p-4 shadow-sm">
              <h4 className="text-sm font-semibold text-[#0B1B2B]">目标买家认知</h4>
              <ul className="mt-2 space-y-1.5">
                {buyerUnderstanding.map((item, index) => (
                  <li key={index} className="flex items-start gap-2 text-xs leading-relaxed text-slate-600">
                    <span className="text-[#9A7B2E]">•</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {questionDirections.length > 0 ? (
            <div className="rounded-[20px] border border-[#EDE4D4] bg-white/90 p-4 shadow-sm md:col-span-2">
              <h4 className="text-sm font-semibold text-[#0B1B2B]">全局问题地图</h4>
              <div className="mt-3 grid gap-2">
                {questionDirections.slice(0, 6).map((item, index) => (
                  <div key={index} className="rounded-xl border border-[#F0E8DA] bg-[#FFFCF7] px-3 py-2.5">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      {item.stage ? (
                        <span
                          className={cn(
                            "rounded px-2 py-0.5 text-[10px] font-medium",
                            FUNNEL_COLORS[item.stage]?.bg || "bg-slate-100",
                            FUNNEL_COLORS[item.stage]?.text || "text-slate-700"
                          )}
                        >
                          {item.stage}
                        </span>
                      ) : null}
                      {item.role || item.persona ? (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                          {resolveBuyerPersonaLabel(buyerPersonas, item.role || item.persona) || item.role || item.persona}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-sm font-medium text-[#0B1B2B]">{item.question}</p>
                    {item.whyThisQuestion ? (
                      <p className="mt-1 text-xs text-slate-500">{item.whyThisQuestion}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {publishingDirections.length > 0 ? (
            <div className="rounded-[20px] border border-[#EDE4D4] bg-white/90 p-4 shadow-sm md:col-span-2">
              <h4 className="text-sm font-semibold text-[#0B1B2B]">建议发布方向</h4>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {publishingDirections.map((item, index) => (
                  <div key={index} className="rounded-xl border border-[#F0E8DA] bg-[#FFFCF7] p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-[#0B1B2B]">{item.channel || "未命名渠道"}</p>
                      {item.mode ? (
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-medium",
                            item.mode === "integrated"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-[#FBF6EC] text-[#8B6F2E]"
                          )}
                        >
                          {item.mode === "integrated" ? "可执行主发布" : "建议分发"}
                        </span>
                      ) : null}
                    </div>
                    {item.purpose ? <p className="mt-1 text-xs text-slate-500">{item.purpose}</p> : null}
                    {item.reason ? <p className="mt-1 text-xs text-slate-500">{item.reason}</p> : null}
                    {Array.isArray(item.contentTypes) && item.contentTypes.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {item.contentTypes.map((type) => (
                          <span key={type} className="rounded bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">
                            {type}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 px-1">
          <h3 className="text-sm font-semibold text-[#0B1B2B]">主题</h3>
          <p className="text-xs text-slate-500">展开查看各主题下的内容方向</p>
        </div>
        {pillars.map((pillar, index) => (
          <PillarClusterCard key={index} cluster={pillar} index={index} buyerPersonas={buyerPersonas} />
        ))}
      </div>
    </div>
  );
}
