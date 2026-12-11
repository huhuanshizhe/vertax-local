import { fetchPythonJson, getPythonServiceUrl } from "@/lib/knowledge/python-client";

import type {
  DecisionCenterBriefingPayload,
  DecisionCenterCorePayload,
} from "@/lib/decision-center/types";

const DECISION_CENTER_TIMEOUT_MS = 20000;
const DECISION_CENTER_AI_BRIEFING_TIMEOUT_MS = 90000;

async function requestDecisionCenter<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = DECISION_CENTER_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetchPythonJson<T>(
      path,
      {
        ...init,
        signal: controller.signal,
      },
      "加载决策中心数据失败",
    );
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function getDecisionCenterCore() {
  return requestDecisionCenter<DecisionCenterCorePayload>("/api/decision-center/core");
}

export function getDecisionCenterBriefing(mode: "rules" | "ai" = "rules") {
  const timeoutMs = mode === "ai" ? DECISION_CENTER_AI_BRIEFING_TIMEOUT_MS : DECISION_CENTER_TIMEOUT_MS;
  return requestDecisionCenter<DecisionCenterBriefingPayload>(
    `/api/decision-center/briefing?mode=${mode}`,
    undefined,
    timeoutMs,
  );
}

export function getDecisionCenterCoreUrl() {
  return getPythonServiceUrl("/api/decision-center/core");
}
