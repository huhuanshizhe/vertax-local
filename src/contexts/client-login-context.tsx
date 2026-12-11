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
  completeClientLogin,
  fetchClientLoginUser,
  logoutClientLogin,
  type ClientLoginUser,
} from "@/lib/auth/client-login";

type ClientLoginContextValue = {
  user: ClientLoginUser | null;
  loading: boolean;
  refresh: () => Promise<ClientLoginUser | null>;
  completeLogin: (payload: {
    userId: string;
    name?: string;
    email?: string;
    phone?: string;
    company?: string;
  }) => Promise<ClientLoginUser>;
  logout: () => Promise<void>;
};

const ClientLoginContext = createContext<ClientLoginContextValue | null>(null);

export function ClientLoginProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ClientLoginUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const next = await fetchClientLoginUser();
    setUser(next.authenticated ? next : null);
    setLoading(false);
    return next.authenticated ? next : null;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const completeLogin = useCallback(
    async (payload: {
      userId: string;
      name?: string;
      email?: string;
      phone?: string;
      company?: string;
    }) => {
      const next = await completeClientLogin(payload);
      setUser(next.authenticated ? next : null);
      setLoading(false);
      return next;
    },
    [],
  );

  const logout = useCallback(async () => {
    await logoutClientLogin();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      refresh,
      completeLogin,
      logout,
    }),
    [user, loading, refresh, completeLogin, logout],
  );

  return <ClientLoginContext.Provider value={value}>{children}</ClientLoginContext.Provider>;
}

export function useClientLoginUser() {
  const ctx = useContext(ClientLoginContext);
  if (!ctx) {
    throw new Error("useClientLoginUser must be used within ClientLoginProvider");
  }
  return ctx;
}
