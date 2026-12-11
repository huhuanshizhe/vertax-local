/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly NEXT_PUBLIC_BACKEND_URL?: string;
  readonly NEXT_PUBLIC_DESKTOP_MODE?: string;
  readonly NEXT_PUBLIC_VIEW_MODE?: string;
  readonly NEXT_PUBLIC_BASE_DOMAIN?: string;
  readonly NEXT_PUBLIC_CLIENT_LOGIN_RELAY_URL?: string;
  readonly NEXT_PUBLIC_DECISION_CENTER_ASSISTANT_MODEL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
