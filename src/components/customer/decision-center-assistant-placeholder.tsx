import { Loader2, Sparkles } from "lucide-react";

import { decisionCenterSnapshot } from "@/lib/decision-center-static";

export function DecisionCenterAssistantPlaceholder() {
  return (
    <section className="module-card decision-assistant-shell flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-[28px] border border-[rgba(232,224,208,0.92)]">
      <div className="module-header-bar flex items-start justify-between gap-4 px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium text-[rgba(247,243,232,0.78)]">
            <Sparkles className="h-4 w-4 text-[#D4AF37]" />
            <span>VertaX AI 出海助理</span>
          </div>
          <p className="mt-1 text-xs text-[rgba(247,243,232,0.56)]">
            {decisionCenterSnapshot.assistantSubtitle}
          </p>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-5 pb-6">
        <Loader2 className="h-6 w-6 animate-spin text-[#D4AF37]" />
        <p className="text-sm text-[rgba(247,243,232,0.56)]">助理模块加载中...</p>
      </div>
    </section>
  );
}
