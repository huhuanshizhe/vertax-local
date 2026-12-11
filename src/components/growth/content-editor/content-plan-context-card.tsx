"use client";

import type { ContentPlan } from "@/lib/growth/python-client";

const INTENT_LABELS: Record<string, string> = {
  informational: "信息型",
  commercial: "商业调研",
  transactional: "交易型",
  navigational: "导航型",
};

interface ContentPlanContextCardProps {
  planTitle?: string | null;
  plan?: ContentPlan | null;
}

export function ContentPlanContextCard({ planTitle, plan }: ContentPlanContextCardProps) {
  if (!planTitle && !plan) return null;

  return (
    <div className="rounded-[28px] border border-[#EDE4D4] bg-[#FFFCF7] p-5">
      <p className="text-[11px] uppercase tracking-[0.14em] text-[#9A7B2E]">内容规划</p>
      <h3 className="mt-2 line-clamp-2 text-sm font-semibold leading-snug text-[#0B1B2B]">
        {plan?.title || planTitle}
      </h3>
      {plan ? (
        <div className="mt-3 space-y-2 text-xs text-slate-600">
          <p>搜索意图：{INTENT_LABELS[plan.intent] || plan.intent}</p>
          {plan.target_keywords.length > 0 ? (
            <p className="line-clamp-2">关键词：{plan.target_keywords.join(" · ")}</p>
          ) : null}
          {plan.notes ? <p className="line-clamp-3 text-slate-500">{plan.notes}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
