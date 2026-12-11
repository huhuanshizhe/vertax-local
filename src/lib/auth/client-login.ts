import { getApiBaseUrl } from "@/lib/api-base";

export type ClientLoginUser = {
  authenticated: boolean;
  userId: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  loggedInAt: string | null;
  updatedAt: string | null;
};

export type ClientLoginCompletePayload = {
  userId: string;
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
};

const emptyUser: ClientLoginUser = {
  authenticated: false,
  userId: null,
  name: null,
  email: null,
  phone: null,
  company: null,
  loggedInAt: null,
  updatedAt: null,
};

/** Nest API 基址（桌面登录）；开发默认 :18900，生产同源 */
export function getNodeServiceBaseUrl(): string {
  return getApiBaseUrl() || "http://127.0.0.1:18900";
}

function authUrl(path: string): string {
  return `${getNodeServiceBaseUrl()}${path}`;
}

export async function fetchClientLoginUser(): Promise<ClientLoginUser> {
  try {
    const response = await fetch(authUrl("/api/auth/client-user"), {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      return emptyUser;
    }
    const data = (await response.json()) as ClientLoginUser;
    return {
      authenticated: Boolean(data.authenticated),
      userId: data.userId ?? null,
      name: data.name ?? null,
      email: data.email ?? null,
      phone: data.phone ?? null,
      company: data.company ?? null,
      loggedInAt: data.loggedInAt ?? null,
      updatedAt: data.updatedAt ?? null,
    };
  } catch {
    return emptyUser;
  }
}

export async function completeClientLogin(payload: ClientLoginCompletePayload): Promise<ClientLoginUser> {
  const response = await fetch(authUrl("/api/auth/client-user/complete"), {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      userId: payload.userId,
      name: payload.name || "",
      email: payload.email || "",
      phone: payload.phone || "",
      company: payload.company || "",
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || "登录写入失败");
  }
  return (await response.json()) as ClientLoginUser;
}

export async function logoutClientLogin(): Promise<void> {
  await fetch(authUrl("/api/auth/client-user/logout"), {
    method: "POST",
    headers: { Accept: "application/json" },
  });
}

export function getClientLoginRelayUrlFallback(): string {
  const fromEnv = String(import.meta.env.NEXT_PUBLIC_CLIENT_LOGIN_RELAY_URL || "").trim();
  return fromEnv || "https://www.vertax.work/desktop-login";
}
