import { getApiBaseUrl } from '@/lib/api-base';
export type SocialIntegrationMode = "browser" | "api";

export const SOCIAL_INTEGRATION_MODE_KEY = "social.integration_mode";
/** 全局调试模式（DB appConfig，后端 job/API 同读） */
export const DEBUG_MODE_KEY = "app.debug_mode";

export type AppSettingsMap = Record<string, unknown>;

function getAppSettingsUrl(path = ""): string {
  const suffix = path ? `/${path.replace(/^\//, "")}` : "";
  return `${getApiBaseUrl()}/api/app-settings${suffix}`;
}

async function readError(response: Response): Promise<string> {
  try {
    const data = await response.json();
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map((item: { msg?: string }) => item?.msg || String(item)).join("; ");
    }
    return JSON.stringify(data);
  } catch {
    return response.statusText || `HTTP ${response.status}`;
  }
}

export async function getAppSettings(): Promise<AppSettingsMap> {
  const response = await fetch(getAppSettingsUrl(), { cache: "no-store" });
  if (!response.ok) {
    throw new Error(await readError(response));
  }
  return response.json() as Promise<AppSettingsMap>;
}

export async function patchAppSettings(patch: AppSettingsMap): Promise<AppSettingsMap> {
  const response = await fetch(getAppSettingsUrl(), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await readError(response));
  }
  return response.json() as Promise<AppSettingsMap>;
}

export function readSocialIntegrationMode(settings: AppSettingsMap): SocialIntegrationMode {
  const raw = settings[SOCIAL_INTEGRATION_MODE_KEY];
  return raw === "api" ? "api" : "browser";
}

export function readDebugMode(settings: AppSettingsMap): boolean {
  const raw = settings[DEBUG_MODE_KEY];
  return raw === true || raw === 1 || raw === "1" || String(raw).toLowerCase() === "true";
}
