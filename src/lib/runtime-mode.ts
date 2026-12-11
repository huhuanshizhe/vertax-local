import { getApiBaseUrl } from "@/lib/api-base";

const TRUE_VALUES = new Set(["1", "true", "yes", "on"]);

export type LocalViewMode = "operations" | "customer";

function isTruthy(value: string | undefined): boolean {
  return TRUE_VALUES.has((value || "").toLowerCase());
}

export function isDesktopMode(): boolean {
  if (typeof window !== "undefined" && typeof window.vertaxDesktop?.desktopMode === "boolean") {
    return window.vertaxDesktop.desktopMode;
  }

  return isTruthy(import.meta.env.NEXT_PUBLIC_DESKTOP_MODE);
}

export function isDesktopShell(): boolean {
  if (typeof window !== "undefined" && typeof window.vertaxDesktop?.desktopMode === "boolean") {
    return window.vertaxDesktop.desktopMode;
  }

  return isDesktopMode();
}

export function getBaseDomain(): string {
  if (import.meta.env.NEXT_PUBLIC_BASE_DOMAIN) {
    return import.meta.env.NEXT_PUBLIC_BASE_DOMAIN;
  }

  return isDesktopMode() ? "localhost" : "vertax.top";
}

export function getLocalViewMode(): LocalViewMode {
  const configured = import.meta.env.NEXT_PUBLIC_VIEW_MODE;
  return configured === "operations" ? "operations" : "customer";
}

/** @deprecated prefer getApiBaseUrl from @/lib/api-base */
export function getPythonServiceBaseUrl(): string | null {
  const configured = import.meta.env.NEXT_PUBLIC_BACKEND_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }

  if (!isDesktopMode()) {
    return null;
  }

  return getApiBaseUrl();
}