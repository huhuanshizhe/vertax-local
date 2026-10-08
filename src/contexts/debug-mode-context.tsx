"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEBUG_MODE_KEY,
  getAppSettings,
  patchAppSettings,
  readDebugMode,
} from "@/lib/app-settings/python-client";

interface DebugModeContextValue {
  /** 调试模式是否开启（来自 DB app.debug_mode） */
  debugMode: boolean;
  /** 首次拉取中 */
  loading: boolean;
  /** 切换中 */
  saving: boolean;
  setDebugMode: (next: boolean) => Promise<void>;
}

const DebugModeContext = createContext<DebugModeContextValue | null>(null);

export function DebugModeProvider({ children }: { children: ReactNode }) {
  const [debugMode, setDebugModeState] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const map = await getAppSettings();
        if (!cancelled) setDebugModeState(readDebugMode(map));
      } catch {
        if (!cancelled) setDebugModeState(false);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setDebugMode = useCallback(async (next: boolean) => {
    setSaving(true);
    const prev = debugMode;
    setDebugModeState(next);
    try {
      const map = await patchAppSettings({ [DEBUG_MODE_KEY]: next });
      setDebugModeState(readDebugMode(map));
    } catch {
      setDebugModeState(prev);
    } finally {
      setSaving(false);
    }
  }, [debugMode]);

  const value = useMemo(
    () => ({ debugMode, loading, saving, setDebugMode }),
    [debugMode, loading, saving, setDebugMode],
  );

  return <DebugModeContext.Provider value={value}>{children}</DebugModeContext.Provider>;
}

export function useDebugMode(): DebugModeContextValue {
  const ctx = useContext(DebugModeContext);
  if (!ctx) {
    return {
      debugMode: false,
      loading: false,
      saving: false,
      setDebugMode: async () => {},
    };
  }
  return ctx;
}
