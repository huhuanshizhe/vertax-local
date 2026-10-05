import { getApiBaseUrl } from "@/lib/api-base";
import { BROWSER_INTEGRATION_PLATFORMS } from "@/lib/social/platforms";

const API = () => `${getApiBaseUrl()}/api/social`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API()}/${path.replace(/^\//, "")}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string; error?: string };
      message = body.message || body.error || message;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export type DonutBrowserConfig = {
  apiToken: string;
  binPath: string;
  hasToken: boolean;
  baseUrl: string;
};

export type DonutBrowserStatus = {
  running: boolean;
  configured?: boolean;
  /** null = 尚未探测（浏览器未运行） */
  tokenOk?: boolean | null;
  /** null = 尚未探测 */
  coreReady?: boolean | null;
  /** 已下载的浏览器核心版本列表 */
  versions?: string[];
  message?: string;
};

export type DonutProfile = {
  id: string;
  name: string;
  browser?: string;
  version?: string;
  proxyId?: string | null;
  remoteDebuggingPort?: number | null;
  isOpen: boolean;
};

export type SocialAccountGroup = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type SocialBrowserBinding = {
  id: string | null;
  groupId: string;
  platform: string;
  profileId: string | null;
  profileName: string | null;
  connected: boolean;
  accountName: string | null;
  accountMeta: Record<string, unknown>;
  lastCheckedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type SocialAccountGroupDetail = SocialAccountGroup & {
  platforms: SocialBrowserBinding[];
};

export const BROWSER_PLATFORM_DEFS = BROWSER_INTEGRATION_PLATFORMS;

export function getBrowserStatus(): Promise<DonutBrowserStatus> {
  return request("browser/status");
}

export function startBrowser(): Promise<DonutBrowserStatus> {
  return request("browser/start", { method: "POST", body: "{}" });
}

export function getBrowserConfig(): Promise<DonutBrowserConfig> {
  return request("browser/config");
}

export function saveBrowserConfig(input: { apiToken?: string; binPath?: string }): Promise<DonutBrowserConfig> {
  return request("browser/config", { method: "PUT", body: JSON.stringify(input) });
}

export function listBrowserProfiles(): Promise<{ total: number; profiles: DonutProfile[] }> {
  return request("browser/profiles");
}

export function listAccountGroups(): Promise<SocialAccountGroup[]> {
  return request("account-groups");
}

export function createAccountGroup(name: string): Promise<SocialAccountGroupDetail> {
  return request("account-groups", { method: "POST", body: JSON.stringify({ name }) });
}

export function getAccountGroup(groupId: string): Promise<SocialAccountGroupDetail> {
  return request(`account-groups/${encodeURIComponent(groupId)}`);
}

export function renameAccountGroup(groupId: string, name: string): Promise<SocialAccountGroupDetail> {
  return request(`account-groups/${encodeURIComponent(groupId)}`, {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

export function deleteAccountGroup(groupId: string): Promise<{ deleted: boolean }> {
  return request(`account-groups/${encodeURIComponent(groupId)}`, { method: "DELETE" });
}

export function upsertBrowserBinding(
  groupId: string,
  platform: string,
  input: { profileId: string; profileName?: string },
): Promise<SocialAccountGroupDetail> {
  return request(`account-groups/${encodeURIComponent(groupId)}/bindings/${encodeURIComponent(platform)}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

/** 取消 profile 绑定 */
export function clearBrowserBinding(groupId: string, platform: string): Promise<SocialAccountGroupDetail> {
  return request(`account-groups/${encodeURIComponent(groupId)}/bindings/${encodeURIComponent(platform)}`, {
    method: "DELETE",
  });
}

export function clearBrowserBindingConnection(groupId: string, platform: string): Promise<SocialAccountGroupDetail> {
  return request(
    `account-groups/${encodeURIComponent(groupId)}/bindings/${encodeURIComponent(platform)}/connection`,
    { method: "DELETE" },
  );
}

export function openBrowserBindingWindow(
  groupId: string,
  platform: string,
): Promise<{ ok: boolean; remoteDebuggingPort?: number | null; isOpen?: boolean }> {
  return request(
    `account-groups/${encodeURIComponent(groupId)}/bindings/${encodeURIComponent(platform)}/open-window`,
    { method: "POST", body: "{}" },
  );
}

export function loginBrowserBinding(groupId: string, platform: string): Promise<SocialAccountGroupDetail> {
  return request(
    `account-groups/${encodeURIComponent(groupId)}/bindings/${encodeURIComponent(platform)}/login`,
    { method: "POST", body: "{}" },
  );
}

export function whoamiBrowserBinding(groupId: string, platform: string): Promise<SocialAccountGroupDetail> {
  return request(
    `account-groups/${encodeURIComponent(groupId)}/bindings/${encodeURIComponent(platform)}/whoami`,
    { method: "POST", body: "{}" },
  );
}

/** 将分组绑定转为 IntegrationStatusMap 形状，供发布预览使用 */
export function bindingsToStatusMap(
  platforms: SocialBrowserBinding[],
): Record<string, { platform: string; platformLabel: string; connected: boolean; accountName: string | null; lastCheckedAt: string | null; message: string | null }> {
  const out: Record<string, { platform: string; platformLabel: string; connected: boolean; accountName: string | null; lastCheckedAt: string | null; message: string | null }> = {};
  for (const b of platforms) {
    out[b.platform] = {
      platform: b.platform,
      platformLabel: b.platform,
      connected: Boolean(b.connected),
      accountName: b.accountName,
      lastCheckedAt: b.lastCheckedAt,
      message: null,
    };
  }
  return out;
}
