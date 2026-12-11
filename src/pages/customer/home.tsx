"use client";
import { Link } from "react-router-dom";

import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  BriefcaseBusiness,
  ChevronRight,
  CircleAlert,
  Clock3,
  Compass,
  Loader2,
  Orbit,
  Radar,
  RefreshCw,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";

import { DecisionCenterAssistantPlaceholder } from "@/components/customer/decision-center-assistant-placeholder";
import { mapCoreToSnapshot } from "@/lib/decision-center/map-core-to-snapshot";
import { getDecisionCenterBriefing, getDecisionCenterCore } from "@/lib/decision-center/python-client";
import type { DecisionBriefing, DecisionCenterSnapshot } from "@/lib/decision-center/types";
import {
  decisionCenterBriefingLoading,
  decisionCenterFallbackSnapshot,
  type DecisionAction,
  type DecisionMetricCard,
  type DecisionMetricTone,
  type DecisionSystemRow,
} from "@/lib/decision-center-static";
import { fetchClientLoginUser } from "@/lib/auth/client-login";

const DecisionCenterAssistant = lazy(() =>
  import("@/components/customer/decision-center-assistant").then((module) => ({
    default: module.DecisionCenterAssistant,
  })),
);

const topActions = [
  "先判断，再推进模块动作",
  "优先处理 P0 和待拍板事项",
  "让市场表达与商机推进并行",
];

function journeyToneClasses(tone: DecisionMetricTone) {
  switch (tone) {
    case "success":
      return "border-[rgba(34,197,94,0.18)] bg-[rgba(34,197,94,0.12)] text-[#166534]";
    case "warning":
      return "border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[#9A5A00]";
    case "accent":
      return "border-[rgba(212,175,55,0.24)] bg-[rgba(212,175,55,0.12)] text-[#7A5B00]";
    case "neutral":
      return "border-[rgba(11,18,32,0.12)] bg-[rgba(11,18,32,0.06)] text-[#334155]";
  }
}

function toneClasses(tone: DecisionMetricTone) {
  switch (tone) {
    case "accent":
      return "border-[rgba(212,175,55,0.3)] bg-[rgba(212,175,55,0.12)] text-[#7A5B00]";
    case "success":
      return "border-[rgba(34,197,94,0.2)] bg-[rgba(34,197,94,0.12)] text-[#166534]";
    case "warning":
      return "border-[rgba(245,158,11,0.24)] bg-[rgba(245,158,11,0.1)] text-[#9A5A00]";
    case "neutral":
      return "border-[rgba(11,18,32,0.12)] bg-[rgba(11,18,32,0.05)] text-[#334155]";
  }
}

function MetricCard({ item }: { item: DecisionMetricCard }) {
  return (
    <Link
      to={item.href}
      className="module-card animate-slide-up min-w-0 rounded-[24px] p-4 transition hover:-translate-y-0.5 sm:rounded-[26px] sm:p-5"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-sm text-dark-muted">{item.label}</div>
          <div className="mt-2 text-[24px] font-semibold tracking-tight text-dark sm:mt-3 sm:text-[28px]">{item.value}</div>
        </div>
        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${toneClasses(item.tone)}`}>
          {item.tone === "success"
            ? "稳定"
            : item.tone === "warning"
              ? "需推进"
              : item.tone === "accent"
                ? "重点"
                : "待决"}
        </span>
      </div>
      <p className="mt-2 text-sm leading-6 text-dark-secondary sm:mt-3 sm:leading-7">{item.detail}</p>
      <div className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-[#7A5B00] sm:mt-4">
        进入模块
        <ArrowRight className="h-4 w-4" />
      </div>
    </Link>
  );
}

function BriefingBlock({
  title,
  tone,
  items,
}: {
  title: string;
  tone: DecisionMetricTone;
  items: string[];
}) {
  const iconTone =
    tone === "warning"
      ? "text-[#C2410C]"
      : tone === "success"
        ? "text-[#15803D]"
        : "text-[#7A5B00]";

  return (
    <div className="module-surface rounded-[22px] p-3.5 sm:rounded-[24px] sm:p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-dark">
        {tone === "warning" ? (
          <CircleAlert className={`h-4 w-4 ${iconTone}`} />
        ) : (
          <TrendingUp className={`h-4 w-4 ${iconTone}`} />
        )}
        {title}
      </div>
      <div className="mt-2.5 space-y-2.5 text-sm leading-6 text-dark-secondary sm:mt-3 sm:leading-7">
        {items.map((item) => (
          <p key={item}>{item}</p>
        ))}
      </div>
    </div>
  );
}

function CapabilityRow({
  label,
  value,
  detail,
  status: _status,
}: {
  label: string;
  value: string;
  detail: string;
  status: DecisionMetricTone;
}) {
  return (
    <div className="module-surface min-w-0 rounded-[18px] p-3 sm:rounded-[20px] sm:p-3.5">
      <div className="min-w-0">
        <div className="text-sm leading-5 text-dark-muted">{label}</div>
        <div className="mt-1 text-lg font-semibold text-dark sm:mt-1.5 sm:text-xl">{value}</div>
      </div>
      <p className="mt-2 text-sm leading-6 text-dark-secondary sm:mt-2.5 sm:leading-7">{detail}</p>
    </div>
  );
}

function DecisionActionCard({ action }: { action: DecisionAction }) {
  return (
    <div className="module-card rounded-[24px] p-5">
      <div className="flex flex-col gap-4 min-[1380px]:flex-row min-[1380px]:items-start min-[1380px]:justify-between">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                action.priority === "P0"
                  ? "bg-[rgba(220,38,38,0.12)] text-[#B42318]"
                  : "bg-[rgba(245,158,11,0.12)] text-[#9A5A00]"
              }`}
            >
              {action.priority}
            </span>
            <span className="rounded-full border border-[rgba(11,18,32,0.08)] bg-[rgba(11,18,32,0.04)] px-2.5 py-1 text-[11px] text-dark-secondary">
              {action.module}
            </span>
          </div>
          <div>
            <h3 className="text-base font-semibold text-dark">{action.title}</h3>
            <p className="mt-2 text-sm leading-7 text-dark-secondary">{action.description}</p>
          </div>
        </div>
        <Link
          to={action.actionLink}
          className="btn-navy-gold inline-flex w-fit shrink-0 rounded-full px-4 py-2 text-sm"
        >
          {action.action}
        </Link>
      </div>
    </div>
  );
}

function SystemRow({ row }: { row: DecisionSystemRow }) {
  return (
    <Link
      to={row.href}
      className="group module-surface flex min-w-0 items-center justify-between gap-4 px-4 py-3 transition hover:border-[rgba(212,175,55,0.3)]"
    >
      <div className="min-w-0">
        <div className="text-sm text-dark-secondary">{row.label}</div>
        <div className="mt-1 text-base font-medium text-dark">{row.value}</div>
      </div>
      <div className="flex items-center gap-2">
        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${toneClasses(row.status)}`}>
          {row.status === "success"
            ? "稳定"
            : row.status === "warning"
              ? "需处理"
              : row.status === "accent"
                ? "重点"
                : "跟进"}
        </span>
        <ChevronRight className="h-4 w-4 text-dark-muted transition group-hover:text-[#7A5B00]" />
      </div>
    </Link>
  );
}

const EMPTY_ACTION_MESSAGE =
  "当前没有明显阻塞项。可以继续向 AI 助理追问：哪些市场动作或客户信号值得放大。";

function toBriefingLoading(): DecisionBriefing {
  return {
    summary: decisionCenterBriefingLoading.summary,
    highlights: [...decisionCenterBriefingLoading.highlights],
    recommendations: [...decisionCenterBriefingLoading.recommendations],
    mode: "rules",
  };
}

export default function CustomerWorkbenchPage() {
  const [assistantExpanded, setAssistantExpanded] = useState(false);
  const [snapshot, setSnapshot] = useState<DecisionCenterSnapshot>(decisionCenterFallbackSnapshot);
  const [isLoading, setIsLoading] = useState(true);
  const [isBriefingLoading, setIsBriefingLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [assistantSubtitle, setAssistantSubtitle] = useState("在线 · 决策中心助理");

  const loadSnapshot = useCallback(async () => {
    setIsLoading(true);
    setIsBriefingLoading(true);
    setLoadError(null);
    try {
      const [core, loginUser] = await Promise.all([getDecisionCenterCore(), fetchClientLoginUser()]);
      const workspaceName =
        core.tenantInfo.companyName?.trim() ||
        loginUser.name?.trim() ||
        loginUser.company?.trim() ||
        core.tenantInfo.workspaceName;
      const rulesBriefing = core.rulesBriefing;

      setAssistantSubtitle(
        workspaceName ? `在线 · 正在跟进 ${workspaceName} 的出海进展` : "在线 · 决策中心助理",
      );
      setSnapshot(mapCoreToSnapshot(core, workspaceName, toBriefingLoading()));
      setIsLoading(false);

      try {
        const { briefing } = await getDecisionCenterBriefing("ai");
        const resolvedBriefing = briefing.mode === "ai" ? briefing : rulesBriefing;
        setSnapshot((previous) => ({
          ...previous,
          summary: resolvedBriefing.summary,
          highlights: resolvedBriefing.highlights,
          recommendations: resolvedBriefing.recommendations,
        }));
      } catch {
        setSnapshot((previous) => ({
          ...previous,
          summary: rulesBriefing.summary,
          highlights: rulesBriefing.highlights,
          recommendations: rulesBriefing.recommendations,
        }));
      } finally {
        setIsBriefingLoading(false);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "加载决策中心数据失败";
      setLoadError(message);
      setSnapshot(decisionCenterFallbackSnapshot);
      setIsLoading(false);
      setIsBriefingLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  return (
    <div className="min-h-full bg-cream pb-8">
      <div className="mx-auto max-w-[1720px] space-y-5">
        <section className="cockpit-container-v2 cockpit-container-fixed p-4 sm:p-5 lg:p-6">
          <div className="relative z-10 flex flex-col gap-3.5 sm:gap-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 max-w-[920px]">
                <div className="inline-flex items-center gap-2 rounded-full border border-[rgba(212,175,55,0.16)] bg-[rgba(212,175,55,0.08)] px-3 py-1 text-xs font-medium text-[#D4AF37]">
                  <Compass className="h-3.5 w-3.5" />
                  决策中心
                </div>
                <h1 className="mt-2.5 max-w-4xl text-[24px] font-semibold leading-[1.12] tracking-[-0.04em] text-[#F7F3E8] sm:mt-3 sm:text-[32px] lg:text-[42px]">
                  {snapshot.heroTitle}
                </h1>
                <p className="mt-2.5 max-w-3xl text-[14px] leading-7 text-[rgba(247,243,232,0.72)] sm:mt-3 sm:text-[15px] sm:leading-8">
                  {snapshot.heroDescription}
                </p>
              </div>

              <div className="rounded-2xl border border-[rgba(212,175,55,0.14)] bg-[rgba(255,255,255,0.04)] px-4 py-3 text-left sm:text-right">
                <div className="flex items-center justify-end gap-2 text-xs text-[rgba(247,243,232,0.56)]">
                  <button
                    type="button"
                    onClick={() => void loadSnapshot()}
                    disabled={isLoading}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(212,175,55,0.18)] px-2.5 py-1 text-[11px] text-[rgba(247,243,232,0.72)] transition hover:border-[rgba(212,175,55,0.34)] disabled:opacity-60"
                  >
                    {isLoading ? (
                      <Loader2 className="h-3 w-3 animate-spin text-[#D4AF37]" />
                    ) : (
                      <RefreshCw className="h-3 w-3 text-[#D4AF37]" />
                    )}
                    刷新
                  </button>
                  <Clock3 className="h-3.5 w-3.5 text-[#D4AF37]" />
                  {snapshot.updatedLabel} 更新
                </div>
                <div className="mt-2 text-sm font-medium text-[#F7F3E8]">{snapshot.stage.status}</div>
                {loadError ? (
                  <p className="mt-1 text-xs text-[rgba(252,165,165,0.88)]">{loadError}</p>
                ) : null}
              </div>
            </div>

            <div
              className={`grid gap-4 ${
                assistantExpanded
                  ? "grid-cols-1"
                  : "grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_410px] 2xl:grid-cols-[minmax(0,1.14fr)_450px]"
              }`}
            >
              <div
                className={`min-w-0 ${
                  assistantExpanded ? "hidden" : "order-1"
                }`}
              >
                <div className="space-y-3.5">
                  <div className="grid gap-2.5 xl:grid-cols-[minmax(280px,0.74fr)_minmax(0,1.26fr)]">
                    <section className="report-card-v2 min-w-0 p-4 sm:p-[18px]">
                      <div className="flex items-center gap-2 text-sm font-semibold text-dark">
                        <Orbit className="h-4.5 w-4.5 text-[#7A5B00]" />
                        阶段判断
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-semibold tracking-tight text-dark sm:text-2xl">
                          {snapshot.stage.label}
                        </h2>
                        <span
                          className={`rounded-full border px-3 py-1 text-xs font-medium ${journeyToneClasses(
                            snapshot.stage.tone,
                          )}`}
                        >
                          {snapshot.stage.status}
                        </span>
                      </div>
                      <p className="mt-2 text-sm leading-6 text-dark-secondary sm:mt-2.5 sm:leading-7">
                        {snapshot.stage.detail}
                      </p>

                      <div className="mt-2.5 space-y-2 sm:mt-3">
                        {topActions.map((item) => (
                          <div
                            key={item}
                            className="rounded-2xl border border-[rgba(11,18,32,0.08)] bg-[rgba(11,18,32,0.03)] px-3 py-2 text-sm text-dark-secondary sm:py-2.5"
                          >
                            {item}
                          </div>
                        ))}
                      </div>
                    </section>

                    <section className="report-card-v2 min-w-0 p-4 sm:p-[18px]">
                      <div className="flex items-center gap-2 text-sm font-semibold text-dark">
                        <Radar className="h-4.5 w-4.5 text-[#7A5B00]" />
                        基础能力地图
                      </div>
                      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-2">
                        {snapshot.capabilityRows.map((item) => (
                          <CapabilityRow key={item.label} {...item} />
                        ))}
                      </div>
                    </section>
                  </div>

                  <section className="report-card-v2 min-w-0 p-4 sm:p-[18px] lg:p-5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-dark">
                      <Sparkles className="h-4.5 w-4.5 text-[#D4AF37]" />
                      今日经营简报
                      {isBriefingLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A7B2E]" aria-hidden />
                      ) : null}
                    </div>
                    <p
                      className={`mt-2 text-[16px] leading-7 sm:mt-2.5 sm:text-[18px] sm:leading-8 ${
                        isBriefingLoading ? "text-dark-secondary" : "text-dark"
                      }`}
                    >
                      {snapshot.summary}
                    </p>

                    <div className="mt-2.5 grid gap-2.5 xl:grid-cols-2">
                      <BriefingBlock title="已形成的优势" tone="success" items={snapshot.highlights} />
                      <BriefingBlock title="接下来要做的事" tone="warning" items={snapshot.recommendations} />
                    </div>
                  </section>
                </div>
              </div>

              <aside
                className={`order-2 min-w-0 overflow-hidden ${
                  assistantExpanded
                    ? "min-h-[640px]"
                    : "min-h-[420px] lg:h-0 lg:min-h-full"
                }`}
              >
                <div className="h-full min-h-0 overflow-hidden">
                  <Suspense fallback={<DecisionCenterAssistantPlaceholder />}>
                    <DecisionCenterAssistant
                      expanded={assistantExpanded}
                      onToggleExpand={() => setAssistantExpanded((value) => !value)}
                      assistantSubtitle={assistantSubtitle}
                    />
                  </Suspense>
                </div>
              </aside>
            </div>
          </div>
        </section>

        <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-5">
            <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
              {snapshot.metrics.map((item) => (
                <MetricCard key={item.label} item={item} />
              ))}
            </div>

            <div className="module-card animate-slide-up rounded-[24px] p-4 sm:rounded-[28px] sm:p-5 lg:p-6">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-semibold text-dark">
                    <Target className="h-4.5 w-4.5 text-[#0B1220]" />
                    待你拍板的关键动作
                  </div>
                  <p className="mt-2 text-sm leading-6 text-dark-secondary sm:leading-7">
                    根据知识、增长、雷达与社媒模块的实时状态，汇总当前最需要你拍板的动作。
                  </p>
                </div>
                <span className="rounded-full border border-[rgba(11,18,32,0.08)] bg-[rgba(11,18,32,0.04)] px-3 py-1.5 text-xs text-dark-secondary">
                  共 {snapshot.actions.length} 项
                </span>
              </div>

              <div className="mt-5 space-y-4">
                {snapshot.actions.length > 0 ? (
                  snapshot.actions.map((action) => <DecisionActionCard key={action.id} action={action} />)
                ) : (
                  <p className="rounded-[20px] border border-[rgba(11,18,32,0.08)] bg-[rgba(11,18,32,0.03)] px-4 py-4 text-sm leading-7 text-dark-secondary">
                    {EMPTY_ACTION_MESSAGE}
                  </p>
                )}
              </div>
            </div>

          </div>

          <div className="space-y-5">
            <div className="module-card animate-slide-up rounded-[24px] p-4 sm:rounded-[28px] sm:p-5 lg:p-6">
              <div className="flex items-center gap-2 text-sm font-semibold text-dark">
                <Sparkles className="h-4.5 w-4.5 text-[#D4AF37]" />
                系统脉冲
              </div>
              <div className="mt-5 space-y-3">
                {snapshot.systemRows.map((row) => (
                  <SystemRow key={row.label} row={row} />
                ))}
              </div>
            </div>

            <div className="module-card animate-slide-up-delay-1 rounded-[24px] p-4 sm:rounded-[28px] sm:p-5 lg:p-6">
              <div className="flex items-center gap-2 text-sm font-semibold text-dark">
                <BriefcaseBusiness className="h-4.5 w-4.5 text-[#0B1220]" />
                工作台摘要
              </div>
              <div className="mt-5 space-y-3">
                {snapshot.workbenchRows.map((row) => (
                  <SystemRow key={row.label} row={row} />
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
