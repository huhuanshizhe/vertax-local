const TRUE_VALUES = new Set(["1", "true", "yes", "on"]);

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
