"use client";

import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { useLicense } from "@/contexts/license-context";
import type { PaidModule } from "@/lib/license/types";
import { MODULE_LABELS } from "@/lib/license/types";

function moduleFromPath(pathname: string): PaidModule | null {
  if (pathname.startsWith("/customer/radar")) return "radar";
  if (pathname.startsWith("/customer/social")) return "social";
  if (pathname.startsWith("/customer/growth")) return "growth";
  return null;
}

interface LicenseModuleGuardProps {
  children: ReactNode;
}

export function LicenseModuleGuard({ children }: LicenseModuleGuardProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { hasModule, loading } = useLicense();

  const module = moduleFromPath(pathname);
  const blocked = !loading && module !== null && !hasModule(module);

  return (
    <div className="relative min-h-[320px]">
      {children}
      {blocked ? (
        <div
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 rounded-2xl bg-[#F7F3EA]/95 p-8 text-center backdrop-blur-sm"
          style={{ border: "1px solid rgba(212,175,55,0.2)" }}
        >
          <p className="text-lg font-semibold text-[#111827]">该模块未授权</p>
          <p className="max-w-md text-sm text-[#6B7280]">
            {MODULE_LABELS[module]} 需要有效授权后方可使用。请前往授权管理页激活或更新授权码。
          </p>
          <Button type="button" onClick={() => navigate("/customer/license")}>
            前往授权管理
          </Button>
        </div>
      ) : null}
    </div>
  );
}
