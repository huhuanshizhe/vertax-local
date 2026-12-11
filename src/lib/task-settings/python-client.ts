import { getPythonServiceBaseUrl } from "@/lib/customer/python-client";

import type { TaskSettingsPatch, TaskSettingsPayload, TaskSettingsPurgeResult } from "./types";

export const TASK_SETTINGS_UNLOCK_STORAGE_KEY = "vertax.task_settings.unlock";

export class TaskSettingsApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function getStoredUnlockToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const token = sessionStorage.getItem(TASK_SETTINGS_UNLOCK_STORAGE_KEY);
    return token && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

export function setStoredUnlockToken(token: string): void {
  sessionStorage.setItem(TASK_SETTINGS_UNLOCK_STORAGE_KEY, token);
}

export function clearStoredUnlockToken(): void {
  try {
    sessionStorage.removeItem(TASK_SETTINGS_UNLOCK_STORAGE_KEY);
  } catch {
    // ignore
  }
}

async function parseError(response: Response): Promise<string> {
  try {
    const data = await response.json();
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map((item: { msg?: string }) => item.msg).filter(Boolean).join("; ") || "请求失败";
    }
    return data?.message || "请求失败";
  } catch {
    return "请求失败";
  }
}

function authHeaders(extra?: HeadersInit): HeadersInit {
  const headers: Record<string, string> = {};
  if (extra) {
    const init = new Headers(extra);
    init.forEach((value, key) => {
      headers[key] = value;
    });
  }
  const token = getStoredUnlockToken();
  if (token) {
    headers["X-Task-Settings-Token"] = token;
  }
  return headers;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${getPythonServiceBaseUrl()}${path}`, {
    ...init,
    cache: "no-store",
    headers: authHeaders(init?.headers),
  });
  if (!response.ok) {
    if (response.status === 401) {
      clearStoredUnlockToken();
    }
    throw new TaskSettingsApiError(await parseError(response), response.status);
  }
  return response.json() as Promise<T>;
}

export async function unlockTaskSettings(code: string): Promise<{ token: string }> {
  const response = await fetch(`${getPythonServiceBaseUrl()}/api/task-settings/unlock`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!response.ok) {
    throw new TaskSettingsApiError(await parseError(response), response.status);
  }
  const data = (await response.json()) as { token?: string };
  if (!data.token) {
    throw new TaskSettingsApiError("解锁失败：未返回令牌", 500);
  }
  setStoredUnlockToken(data.token);
  return { token: data.token };
}

export async function getTaskSettings(): Promise<TaskSettingsPayload> {
  return requestJson<TaskSettingsPayload>("/api/task-settings");
}

export async function patchTaskSettings(patch: TaskSettingsPatch): Promise<TaskSettingsPayload> {
  return requestJson<TaskSettingsPayload>("/api/task-settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export async function purgeTaskSettingsGroup(
  group: "discovery" | "discovery_info" | "kb" | "growth" | "all",
): Promise<TaskSettingsPurgeResult> {
  return requestJson<TaskSettingsPurgeResult>("/api/task-settings/purge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ group }),
  });
}

/** 空字符串表示不限制（写入 -1） */
export async function resetMonthlyLeadsRemaining(
  monthlyLeadsRemaining: string,
): Promise<TaskSettingsPayload> {
  const trimmed = monthlyLeadsRemaining.trim();
  return requestJson<TaskSettingsPayload>("/api/task-settings/monthly-leads-remaining", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      monthly_leads_remaining: trimmed === "" ? null : trimmed,
    }),
  });
}

/** 超级管理员：发现间隔可任意设置（服务端最少 1 分钟） */
export async function updateDiscoveryIntervalMinutes(
  discoveryIntervalMinutes: number,
): Promise<TaskSettingsPayload> {
  return requestJson<TaskSettingsPayload>("/api/task-settings/discovery-interval", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      discovery_interval_minutes: discoveryIntervalMinutes,
    }),
  });
}

/** 超级管理员：切换获客发现通道 local | online */
export async function updateDiscoveryProvider(
  discoveryProvider: string,
): Promise<TaskSettingsPayload> {
  return requestJson<TaskSettingsPayload>("/api/task-settings/discovery-provider", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      discovery_provider: discoveryProvider,
    }),
  });
}
