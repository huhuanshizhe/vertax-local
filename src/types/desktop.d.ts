export {};

declare global {
  interface Window {
    vertaxDesktop?: {
      platform: string;
      desktopMode: boolean;
      openPath: (targetPath: string) => Promise<{ ok: boolean; error?: string }>;
      showItemInFolder: (targetPath: string) => Promise<{ ok: boolean; error?: string }>;
      copyFileToClipboard: (payload: { sourceUrl: string; fileName?: string }) => Promise<{ ok: boolean; error?: string }>;
      fetchUrlBinary: (payload: { sourceUrl: string }) => Promise<{ ok: boolean; data?: string; contentType?: string; error?: string }>;
      openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>;
      getFacebookOAuthUrl: () => Promise<{ ok: boolean; url?: string; error?: string }>;
      getLinkedInOAuthUrl: () => Promise<{ ok: boolean; url?: string; error?: string }>;
      getTikTokOAuthUrl: () => Promise<{ ok: boolean; url?: string; error?: string }>;
      getTwitterOAuthUrl: () => Promise<{ ok: boolean; url?: string; error?: string }>;
      getYouTubeOAuthUrl: () => Promise<{ ok: boolean; url?: string; error?: string }>;
      getClientLoginUrl: () => Promise<{ ok: boolean; url?: string; error?: string }>;
      runVertawCli: (
        platform: string,
        action: "login" | "whoami" | "help" | "publish" | string,
        cliArgs?: string[],
      ) => Promise<{
        ok: boolean;
        exit_code?: number | null;
        stdout?: string;
        stderr?: string;
        error?: string;
      }>;
      stageUrlToTemp: (payload: {
        sourceUrl: string;
        fileName?: string;
      }) => Promise<{ ok: boolean; path?: string; error?: string }>;
      stageTextToTemp: (payload: {
        text: string;
        fileName?: string;
      }) => Promise<{ ok: boolean; path?: string; error?: string }>;
      onFacebookOAuth: (
        callback: (payload: {
          accessToken?: string;
          expiresIn?: string;
          error?: string;
          errorDescription?: string;
        }) => void,
      ) => () => void;
      onAccountLogin: (
        callback: (payload: {
          userId?: string;
          name?: string;
          email?: string;
          phone?: string;
          company?: string;
          issuedAt?: string;
          error?: string;
          errorDescription?: string;
        }) => void,
      ) => () => void;
      onLinkedInOAuth: (
        callback: (payload: {
          accessToken?: string;
          expiresIn?: string;
          error?: string;
          errorDescription?: string;
        }) => void,
      ) => () => void;
      onTikTokOAuth: (
        callback: (payload: {
          accessToken?: string;
          refreshToken?: string;
          openId?: string;
          expiresIn?: string;
          error?: string;
          errorDescription?: string;
        }) => void,
      ) => () => void;
      onTwitterOAuth: (
        callback: (payload: {
          accessToken?: string;
          refreshToken?: string;
          expiresIn?: string;
          error?: string;
          errorDescription?: string;
        }) => void,
      ) => () => void;
      onYouTubeOAuth: (
        callback: (payload: {
          accessToken?: string;
          refreshToken?: string;
          expiresIn?: string;
          error?: string;
          errorDescription?: string;
        }) => void,
      ) => () => void;
      removeFacebookOAuthListener: (callback: (...args: unknown[]) => void) => void;
      removeAccountLoginListener: (callback: (...args: unknown[]) => void) => void;
      removeLinkedInOAuthListener: (callback: (...args: unknown[]) => void) => void;
      removeTikTokOAuthListener: (callback: (...args: unknown[]) => void) => void;
      removeTwitterOAuthListener: (callback: (...args: unknown[]) => void) => void;
      removeYouTubeOAuthListener: (callback: (...args: unknown[]) => void) => void;
      getPathForFile: (file: File) => string;
      verifyLicense: (code: string) => Promise<{
        ok: boolean;
        payload?: {
          v: number;
          salt: string;
          customer_name: string;
          modules: string[];
          period: string;
          expires_at: string;
          monthly_leads_limit: number;
          ext?: Record<string, unknown>;
          [key: string]: unknown;
        };
        error?: string;
      }>;
    };
  }
}