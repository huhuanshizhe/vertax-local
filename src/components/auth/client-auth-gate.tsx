"use client";

import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Loader2, LogIn, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { useClientLoginUser } from "@/contexts/client-login-context";
import { getClientLoginRelayUrlFallback } from "@/lib/auth/client-login";

const WAIT_HINT_MS = 10_000;

export function ClientAuthGate() {
  const location = useLocation();
  const { user, loading, completeLogin } = useClientLoginUser();
  const [waiting, setWaiting] = useState(false);
  const [showReopen, setShowReopen] = useState(false);
  const [busy, setBusy] = useState(false);
  const waitTimerRef = useRef<number | null>(null);
  const isAdminRoute = location.pathname.startsWith("/admin");

  useEffect(() => {
    const desktop = typeof window !== "undefined" ? window.vertaxDesktop : undefined;
    if (!desktop?.onAccountLogin) return;

    const unsubscribe = desktop.onAccountLogin((payload) => {
      if (payload.error) {
        toast.error(payload.errorDescription || payload.error || "登录授权失败");
        setWaiting(false);
        setShowReopen(true);
        return;
      }
      const userId = String(payload.userId || "").trim();
      if (!userId) {
        toast.error("未收到有效的用户 ID");
        setWaiting(false);
        setShowReopen(true);
        return;
      }
      setBusy(true);
      void completeLogin({
        userId,
        name: payload.name,
        email: payload.email,
        phone: payload.phone,
        company: payload.company,
      })
        .then(() => {
          toast.success("登录成功");
          setWaiting(false);
          setShowReopen(false);
        })
        .catch((err) => {
          toast.error(err instanceof Error ? err.message : "登录写入失败");
          setShowReopen(true);
        })
        .finally(() => {
          setBusy(false);
        });
    });

    return () => {
      unsubscribe();
    };
  }, [completeLogin]);

  useEffect(() => {
    return () => {
      if (waitTimerRef.current) {
        window.clearTimeout(waitTimerRef.current);
      }
    };
  }, []);

  // /admin/* 视为本地超级管理入口，不拦登录态
  if (isAdminRoute || loading || user?.authenticated) {
    return null;
  }

  const startAuthorize = async () => {
    const desktop = window.vertaxDesktop;
    setBusy(true);
    try {
      let url = getClientLoginRelayUrlFallback();
      if (desktop?.getClientLoginUrl) {
        const result = await desktop.getClientLoginUrl();
        if (!result.ok || !result.url) {
          throw new Error(result.error || "登录授权地址未配置");
        }
        url = result.url;
      }
      if (desktop?.openExternal) {
        const opened = await desktop.openExternal(url);
        if (!opened.ok) {
          throw new Error(opened.error || "无法打开浏览器");
        }
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
      }
      setWaiting(true);
      setShowReopen(false);
      if (waitTimerRef.current) {
        window.clearTimeout(waitTimerRef.current);
      }
      waitTimerRef.current = window.setTimeout(() => {
        setShowReopen(true);
      }, WAIT_HINT_MS);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "打开授权页失败");
      setShowReopen(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[rgba(11,27,43,0.72)] px-4 backdrop-blur-[2px]">
      <div className="w-full max-w-[420px] rounded-[28px] border border-[#E8E0D0] bg-[#FCFAF7] p-7 shadow-[0_28px_80px_-36px_rgba(11,27,43,0.65)]">
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0B1B2B] text-sm font-bold text-[#D4AF37]">
          Vx
        </div>
        <h2 className="text-xl font-semibold tracking-tight text-[#0B1B2B]">登录 VertaX 客户端</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          需使用 vertax.work 账号完成授权登录。未注册可在授权页进入注册；注册完成后请回到这里重新打开授权。
        </p>

        <button
          type="button"
          disabled={busy || waiting}
          onClick={() => void startAuthorize()}
          className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#0B1B2B] text-sm font-medium text-white transition-opacity disabled:opacity-70"
        >
          {busy || waiting ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
          {waiting ? "等待授权回调…" : "前往 vertax.work 登录授权"}
        </button>

        {waiting ? (
          <p className="mt-3 text-center text-xs leading-5 text-slate-400">
            请在浏览器完成确认。授权成功后会自动返回本客户端。
          </p>
        ) : null}

        {showReopen ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void startAuthorize()}
            className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[#D7C8A6] bg-[#FFF8E8] text-xs font-medium text-[#8B6A1C] transition-colors hover:bg-[#FFF2CF] disabled:opacity-60"
          >
            <RefreshCw size={14} />
            重新打开授权页面
          </button>
        ) : null}
      </div>
    </div>
  );
}
