export type {
  DecisionAction,
  DecisionCapabilityRow,
  DecisionMetricCard,
  DecisionMetricTone,
  DecisionPriority,
  DecisionSystemRow,
} from "@/lib/decision-center/types";

import type {
  DecisionAction,
  DecisionCapabilityRow,
  DecisionMetricCard,
  DecisionMetricTone,
  DecisionSystemRow,
} from "@/lib/decision-center/types";

export interface DecisionQuickPrompt {
  label: string;
  prompt: string;
}

/** AI 简报生成中的占位文案（core 已就绪、简报尚未返回时） */
export const decisionCenterBriefingLoading = {
  summary: "正在汇总今日经营简报，请稍候…",
  highlights: ["AI 正在结合知识、增长、雷达与社媒数据生成判断。"],
  recommendations: ["生成完成后将自动展示优势与下一步建议。"],
};

export const decisionCenterQuickPrompts: DecisionQuickPrompt[] = [
  {
    label: "生成今日简报",
    prompt: "请基于当前决策中心快照，给我一版今日经营简报和三条下一步动作。",
  },
  {
    label: "回顾本周推进",
    prompt: "请回顾本周已经推进的事项，并指出哪些已经形成明显成果。",
  },
  {
    label: "聚焦高意向客户",
    prompt: "现在最值得优先推进的高意向客户和市场动作是什么？",
  },
  {
    label: "需要我拍板什么",
    prompt: "有哪些事项已经到了需要我拍板或明确方向的阶段？",
  },
  {
    label: "识别增长阻塞",
    prompt: "请基于当前决策中心快照，判断目前增长推进的主要阻塞点，并给出优先处理顺序。",
  },
];

/** API 失败时的静态降级快照 */
export const decisionCenterFallbackSnapshot = {
  updatedLabel: "--:--",
  assistantSubtitle: "在线 · 决策中心助理",
  heroTitle: "把零散出海尝试，变成持续运转的海外增长系统。",
  heroDescription:
    "VertaX 会把当天的出海推进、客户信号和待决事项，压缩成你可以直接拍板的判断与动作。",
  stage: {
    label: "出海启动期",
    status: "数据加载中",
    detail: "正在连接本地服务并汇总各模块进展，请稍候。",
    tone: "neutral" as DecisionMetricTone,
  },
  summary: decisionCenterBriefingLoading.summary,
  highlights: [...decisionCenterBriefingLoading.highlights],
  recommendations: [
    "系统正在拉取知识、增长、雷达与社媒模块数据。",
    ...decisionCenterBriefingLoading.recommendations,
  ],
  metrics: [
    {
      label: "出海准备度",
      value: "—",
      detail: "等待数据同步",
      href: "/customer/knowledge/company",
      tone: "neutral" as DecisionMetricTone,
    },
    {
      label: "高意向线索",
      value: "—",
      detail: "等待数据同步",
      href: "/customer/radar/candidates?tier=A",
      tone: "neutral" as DecisionMetricTone,
    },
    {
      label: "待推进表达",
      value: "—",
      detail: "等待数据同步",
      href: "/customer/growth/contents",
      tone: "neutral" as DecisionMetricTone,
    },
    {
      label: "待决事项",
      value: "—",
      detail: "等待数据同步",
      href: "/customer/home",
      tone: "neutral" as DecisionMetricTone,
    },
  ] satisfies DecisionMetricCard[],
  capabilityRows: [
    {
      label: "市场表达基础",
      value: "—",
      detail: "等待数据同步",
      status: "neutral" as DecisionMetricTone,
    },
    {
      label: "市场声量成果",
      value: "—",
      detail: "等待数据同步",
      status: "neutral" as DecisionMetricTone,
    },
    {
      label: "主动触达通路",
      value: "—",
      detail: "等待数据同步",
      status: "neutral" as DecisionMetricTone,
    },
    {
      label: "商机推进",
      value: "—",
      detail: "等待数据同步",
      status: "neutral" as DecisionMetricTone,
    },
  ] satisfies DecisionCapabilityRow[],
  actions: [] satisfies DecisionAction[],
  systemRows: [
    {
      label: "发布准备",
      value: "—",
      status: "neutral" as DecisionMetricTone,
      href: "/customer/social/integrations",
    },
    {
      label: "表达基础",
      value: "—",
      status: "neutral" as DecisionMetricTone,
      href: "/customer/knowledge/company",
    },
    {
      label: "线索跟进",
      value: "—",
      status: "neutral" as DecisionMetricTone,
      href: "/customer/radar/candidates?tier=A",
    },
    {
      label: "市场表达",
      value: "—",
      status: "neutral" as DecisionMetricTone,
      href: "/customer/growth/contents",
    },
  ] satisfies DecisionSystemRow[],
  workbenchRows: [
    {
      label: "待拍板事项",
      value: "—",
      status: "neutral" as DecisionMetricTone,
      href: "/customer/home",
    },
    {
      label: "内容库存",
      value: "—",
      status: "neutral" as DecisionMetricTone,
      href: "/customer/growth/contents",
    },
    {
      label: "待处理任务",
      value: "—",
      status: "neutral" as DecisionMetricTone,
      href: "/customer/radar",
    },
    {
      label: "当前工作区",
      value: "VertaX 决策中心",
      status: "neutral" as DecisionMetricTone,
      href: "/customer/home",
    },
  ] satisfies DecisionSystemRow[],
  assistantSignals: [
    { label: "准备度", value: "—" },
    { label: "内容", value: "—" },
    { label: "商机", value: "—" },
    { label: "事项", value: "—" },
  ],
};

/** @deprecated 使用 live snapshot；保留别名避免遗漏引用 */
export const decisionCenterSnapshot = decisionCenterFallbackSnapshot;

export function buildDecisionCenterContext() {
  return {
    stage: decisionCenterFallbackSnapshot.stage,
    summary: decisionCenterFallbackSnapshot.summary,
    highlights: decisionCenterFallbackSnapshot.highlights,
    recommendations: decisionCenterFallbackSnapshot.recommendations,
    metrics: decisionCenterFallbackSnapshot.metrics,
    actions: decisionCenterFallbackSnapshot.actions,
    systemRows: decisionCenterFallbackSnapshot.systemRows,
    workbenchRows: decisionCenterFallbackSnapshot.workbenchRows,
  };
}
