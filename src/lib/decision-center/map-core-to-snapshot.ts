import type {
  DecisionBriefing,
  DecisionCenterCorePayload,
  DecisionCenterSnapshot,
} from "@/lib/decision-center/types";

const HERO_TITLE = "把零散出海尝试，变成持续运转的海外增长系统。";
const HERO_DESCRIPTION =
  "VertaX 会把当天的出海推进、客户信号和待决事项，压缩成你可以直接拍板的判断与动作。";

function formatUpdatedLabel(generatedAt: string) {
  const date = new Date(generatedAt);
  if (Number.isNaN(date.getTime())) {
    return new Date().toLocaleTimeString("zh-CN", { hour12: false });
  }
  return date.toLocaleTimeString("zh-CN", { hour12: false });
}

export function mapCoreToSnapshot(
  core: DecisionCenterCorePayload,
  workspaceName?: string | null,
  briefing?: DecisionBriefing,
): DecisionCenterSnapshot {
  const resolvedBriefing = briefing ?? core.rulesBriefing;
  const workbenchRows = core.workbenchRows.map((row) =>
    row.label === "当前工作区" && workspaceName
      ? { ...row, value: workspaceName }
      : row,
  );

  return {
    updatedLabel: formatUpdatedLabel(core.generatedAt),
    heroTitle: HERO_TITLE,
    heroDescription: HERO_DESCRIPTION,
    stage: core.stage,
    summary: resolvedBriefing.summary,
    highlights: resolvedBriefing.highlights,
    recommendations: resolvedBriefing.recommendations,
    metrics: core.metrics,
    capabilityRows: core.capabilityRows,
    actions: core.actions,
    systemRows: core.systemRows,
    workbenchRows,
  };
}
