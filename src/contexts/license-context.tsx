"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useClientLoginUser } from "@/contexts/client-login-context";
import { checkLicense, saveClientLicense } from "@/lib/license/python-client";
import { redeemLicenseOnSite } from "@/lib/license/redeem";
import type { ClientLicenseRecord, LicensePayload, LicenseStatus, PaidModule } from "@/lib/license/types";
import { payloadToClientRecord, validateLicensePayload } from "@/lib/license/validate";
import { verifyLicenseCodeDesktop } from "@/lib/license/verify-desktop";

const POLL_INTERVAL_MS = 5 * 60 * 1000;

interface LicenseContextValue {
  record: ClientLicenseRecord | null;
  status: LicenseStatus;
  loading: boolean;
  error: string;
  refresh: () => Promise<void>;
  hasModule: (module: PaidModule) => boolean;
  verifyCode: (code: string) => Promise<LicensePayload>;
  applyVerifiedPayload: (code: string, payload: LicensePayload) => Promise<ClientLicenseRecord>;
}

const LicenseContext = createContext<LicenseContextValue | null>(null);

export function LicenseProvider({ children }: { children: ReactNode }) {
  const { user } = useClientLoginUser();
  const [record, setRecord] = useState<ClientLicenseRecord | null>(null);
  const [status, setStatus] = useState<LicenseStatus>("none");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    setError("");
    try {
      const next = await checkLicense();
      setRecord(next.record);
      setStatus(next.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载授权信息失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
    }
    pollRef.current = setInterval(() => {
      void refresh();
    }, POLL_INTERVAL_MS);
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [refresh]);

  const hasModule = useCallback(
    (module: PaidModule) => {
      if (status !== "active" || !record) return false;
      return record.modules.includes(module);
    },
    [record, status],
  );

  const verifyCode = useCallback(async (code: string) => {
    const payload = await verifyLicenseCodeDesktop(code);
    const validationError = validateLicensePayload(payload, user?.userId ?? null);
    if (validationError) {
      throw new Error(validationError);
    }
    return payload;
  }, [user?.userId]);

  const applyVerifiedPayload = useCallback(async (code: string, payload: LicensePayload) => {
    await redeemLicenseOnSite(code, payload);
    const saved = await saveClientLicense(payloadToClientRecord(code, payload));
    setRecord(saved);
    setStatus(saved.status ?? "active");
    return saved;
  }, []);

  const value = useMemo(
    () => ({
      record,
      status,
      loading,
      error,
      refresh,
      hasModule,
      verifyCode,
      applyVerifiedPayload,
    }),
    [record, status, loading, error, refresh, hasModule, verifyCode, applyVerifiedPayload],
  );

  return <LicenseContext.Provider value={value}>{children}</LicenseContext.Provider>;
}

export function useLicense() {
  const context = useContext(LicenseContext);
  if (!context) {
    throw new Error("useLicense must be used within LicenseProvider");
  }
  return context;
}
