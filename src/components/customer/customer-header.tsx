"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, Shield } from "lucide-react";
import { usePythonServiceHealth } from "@/hooks/use-python-service-health";
import { NotificationBell } from "./notification-bell";
import { useDebugMode } from "@/contexts/debug-mode-context";
import { Switch } from "@/components/ui/switch";

interface CustomerHeaderProps {
  projectName?: string;
}

export function CustomerHeader({
  projectName = "Vertax",
}: CustomerHeaderProps) {
  const { isHealthy, isLoading } = usePythonServiceHealth();
  const { debugMode, loading: debugLoading, saving: debugSaving, setDebugMode } = useDebugMode();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const t = window.setTimeout(() => document.addEventListener("mousedown", onDoc), 0);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("mousedown", onDoc);
    };
  }, [menuOpen]);

  const engineLabel = isLoading ? "引擎检测中" : isHealthy ? "引擎运行中" : "引擎未连接";
  const engineColor = isHealthy ? "#22C55E" : isLoading ? "#F59E0B" : "#EF4444";
  const engineBackground = isHealthy
    ? "rgba(34,197,94,0.08)"
    : isLoading
      ? "rgba(245,158,11,0.08)"
      : "rgba(239,68,68,0.08)";
  const engineBorder = isHealthy
    ? "1px solid rgba(34,197,94,0.15)"
    : isLoading
      ? "1px solid rgba(245,158,11,0.18)"
      : "1px solid rgba(239,68,68,0.18)";

  return (
    <header
      className="h-14 px-5 flex items-center justify-between shrink-0 z-20"
      style={{
        background: "rgba(11,18,32,0.92)",
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
        borderBottom: "1px solid rgba(212,175,55,0.12)",
        boxShadow: "0 1px 0 rgba(255,255,255,0.03), 0 4px 24px -4px rgba(0,0,0,0.3)",
      }}
    >
      {/* 左侧：项目标识 */}
      <div className="flex items-center gap-2">
        <div
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm"
          style={{
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <span
            className="text-[10px] font-bold uppercase tracking-widest"
            style={{ color: "rgba(255,255,255,0.3)" }}
          >
            用户
          </span>
          <span
            className="max-w-[160px] truncate font-semibold text-white text-[13px]"
            title={projectName}
          >
            {projectName}
          </span>
          <span
            className="text-[10px] px-1.5 py-0.5 rounded font-mono"
            style={{
              background: "rgba(212,175,55,0.1)",
              color: "#D4AF37",
              border: "1px solid rgba(212,175,55,0.2)",
            }}
          >
            local.desktop
          </span>
        </div>

        {/* AI 引擎状态指示 */}
        <div
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg"
          style={{ background: engineBackground, border: engineBorder }}
        >
          <div
            className="w-1.5 h-1.5 rounded-full animate-pulse"
            style={{ backgroundColor: engineColor }}
          />
          <span className="text-[10px] font-medium" style={{ color: engineColor }}>
            {engineLabel}
          </span>
        </div>
        {debugMode && (
          <div
            className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-lg"
            style={{
              background: "rgba(245,158,11,0.12)",
              border: "1px solid rgba(245,158,11,0.25)",
            }}
            title="调试模式已开启：帖子发布走 dry-run"
          >
            <span className="text-[10px] font-semibold text-amber-400">调试</span>
          </div>
        )}
      </div>

      {/* 右侧：通知 + 身份胶囊 */}
      <div className="flex items-center gap-2.5">
        <NotificationBell />

        {/* 身份胶囊热区 → 下拉（调试模式） */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl select-none cursor-pointer transition-colors hover:brightness-110"
            style={{
              background:
                "linear-gradient(135deg, rgba(212,175,55,0.12) 0%, rgba(212,175,55,0.06) 100%)",
              border: menuOpen
                ? "1px solid rgba(212,175,55,0.55)"
                : "1px solid rgba(212,175,55,0.3)",
            }}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
          >
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-bold shrink-0"
              style={{ background: "#D4AF37", color: "#0B1220" }}
            >
              决
            </div>
            <div className="hidden sm:flex items-center gap-1">
              <Shield size={9} style={{ color: "#D4AF37" }} />
              <span className="text-[11px] font-bold" style={{ color: "#D4AF37" }}>
                决策者
              </span>
            </div>
            <ChevronDown
              size={12}
              className={`shrink-0 transition-transform ${menuOpen ? "rotate-180" : ""}`}
              style={{ color: "rgba(212,175,55,0.8)" }}
            />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-2 z-50 w-56 rounded-xl border border-[#E8E0D0] bg-white py-2 shadow-[0_12px_32px_rgba(0,0,0,0.18)]"
            >
              <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                <p className="text-sm font-medium text-[#0B1B2B]">调试模式</p>
                <Switch
                  checked={debugMode}
                  disabled={debugLoading || debugSaving}
                  onCheckedChange={(checked) => {
                    void setDebugMode(checked);
                  }}
                  aria-label="调试模式"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
