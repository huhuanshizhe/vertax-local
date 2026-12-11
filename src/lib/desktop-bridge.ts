import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

type OAuthPayload = {
  accessToken?: string;
  refreshToken?: string;
  openId?: string;
  expiresIn?: string;
  error?: string;
  errorDescription?: string;
};

type AccountLoginPayload = {
  userId?: string;
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  issuedAt?: string;
  error?: string;
  errorDescription?: string;
};

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function okInvoke(cmd: string, args?: Record<string, unknown>) {
  return invoke<{ ok: boolean; error?: string }>(cmd, args);
}

export function installVertaxDesktopBridge(): void {
  if (typeof window === "undefined") return;
  if (window.vertaxDesktop) return;
  if (!isTauriRuntime()) {
    // Non-desktop (pure web) — leave undefined so existing gates fall back.
    return;
  }

  const listenerCleanups = new Map<string, Set<UnlistenFn>>();

  const attach = <T>(channel: string, callback: (payload: T) => void) => {
    let cancelled = false;
    let unlisten: UnlistenFn | undefined;
    void listen<T>(channel, (event) => {
      callback(event.payload);
    }).then((fn) => {
      if (cancelled) {
        fn();
        return;
      }
      unlisten = fn;
      if (!listenerCleanups.has(channel)) listenerCleanups.set(channel, new Set());
      listenerCleanups.get(channel)!.add(fn);
    });
    return () => {
      cancelled = true;
      if (unlisten) {
        unlisten();
        listenerCleanups.get(channel)?.delete(unlisten);
      }
    };
  };

  window.vertaxDesktop = {
    platform: navigator.platform.toLowerCase().includes("win") ? "win32" : navigator.platform,
    desktopMode: true,
    openPath: async (targetPath) => okInvoke("open_path", { targetPath }),
    showItemInFolder: async (targetPath) =>
      okInvoke("show_item_in_folder", { targetPath }),
    copyFileToClipboard: async (payload) =>
      invoke("copy_file_to_clipboard", {
        sourceUrl: payload.sourceUrl,
        fileName: payload.fileName,
      }),
    fetchUrlBinary: async (payload) =>
      invoke("fetch_url_binary", { sourceUrl: payload.sourceUrl }),
    openExternal: async (url) => okInvoke("open_external", { url }),
    getFacebookOAuthUrl: async () => invoke("get_facebook_oauth_url"),
    getLinkedInOAuthUrl: async () => invoke("get_linkedin_oauth_url"),
    getTikTokOAuthUrl: async () => invoke("get_tiktok_oauth_url"),
    getTwitterOAuthUrl: async () => invoke("get_twitter_oauth_url"),
    getYouTubeOAuthUrl: async () => invoke("get_youtube_oauth_url"),
    getClientLoginUrl: async () => invoke("get_client_login_url"),
    runVertawCli: async (platform, action, cliArgs) =>
      invoke("run_vertaw_cli", { platform, action, cliArgs: cliArgs ?? null }),
    stageUrlToTemp: async (payload) =>
      invoke<{ ok: boolean; path?: string; error?: string }>("stage_url_to_temp", {
        sourceUrl: payload.sourceUrl,
        fileName: payload.fileName,
      }),
    stageTextToTemp: async (payload) =>
      invoke<{ ok: boolean; path?: string; error?: string }>("stage_text_to_temp", {
        text: payload.text,
        fileName: payload.fileName,
      }),
    onFacebookOAuth: (callback) => attach<OAuthPayload>("deep-link:facebook-oauth", callback),
    onAccountLogin: (callback) =>
      attach<AccountLoginPayload>("deep-link:account-login", callback),
    onLinkedInOAuth: (callback) => attach<OAuthPayload>("deep-link:linkedin-oauth", callback),
    onTikTokOAuth: (callback) => attach<OAuthPayload>("deep-link:tiktok-oauth", callback),
    onTwitterOAuth: (callback) => attach<OAuthPayload>("deep-link:twitter-oauth", callback),
    onYouTubeOAuth: (callback) => attach<OAuthPayload>("deep-link:youtube-oauth", callback),
    removeFacebookOAuthListener: () => undefined,
    removeAccountLoginListener: () => undefined,
    removeLinkedInOAuthListener: () => undefined,
    removeTikTokOAuthListener: () => undefined,
    removeTwitterOAuthListener: () => undefined,
    removeYouTubeOAuthListener: () => undefined,
    getPathForFile: (file) => {
      // Best-effort sync shim: return empty; async cache is filled via drag-drop.
      // Callers already tolerate empty string.
      void invoke<string>("get_path_for_file", { fileName: file?.name ?? "" });
      return (file as File & { path?: string })?.path || "";
    },
    verifyLicense: async (code) => invoke("verify_license", { code }),
  };
}
