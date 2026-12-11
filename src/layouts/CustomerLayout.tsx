"use client";

import { useEffect } from "react";
import { Outlet } from "react-router-dom";

import { CustomerHeader } from "@/components/customer/customer-header";
import { CustomerSidebar } from "@/components/customer/customer-sidebar";
import { LicenseModuleGuard } from "@/components/license/license-module-guard";
import { useClientLoginUser } from "@/contexts/client-login-context";
import { nameAbbreviation } from "@/lib/name-abbreviation";
import { warmupVertawCliProbe } from "@/lib/social/vertaw-cli";

export function CustomerLayout() {
  const { user } = useClientLoginUser();
  const displayName = (user?.name || "").trim() || "Vertax";
  const companyName = (user?.company || "").trim();
  /** 顶栏头像：用户名缩写 */
  const userMark = nameAbbreviation(displayName);
  /** 底栏头像：公司名缩写 */
  const brandMark = nameAbbreviation(companyName);

  // 界面载入后异步探测 vertaw-cli，供集成配置及其他页面复用
  useEffect(() => {
    if (typeof window === "undefined" || !window.vertaxDesktop?.runVertawCli) return;

    const run = () => {
      void warmupVertawCliProbe().catch((err) => {
        console.warn("[social] vertaw-cli probe failed", err);
      });
    };

    if ("requestIdleCallback" in window) {
      const idleId = window.requestIdleCallback(run, { timeout: 3000 });
      return () => {
        window.cancelIdleCallback(idleId);
      };
    }

    const timerId = window.setTimeout(run, 400);
    return () => {
      window.clearTimeout(timerId);
    };
  }, []);

  return (
    <div className="customer-theme fixed inset-0 flex min-h-0 overflow-hidden bg-[#F7F3EA] text-[#111827]">
      <CustomerSidebar
        projectName={displayName}
        userMark={userMark}
        brandMark={brandMark}
        companyName={companyName}
      />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <CustomerHeader projectName={displayName} />
        <section className="min-h-0 flex-1 overflow-hidden bg-[#F7F3EA]">
          <div className="flex h-full min-h-0">
            <div className="scrollbar-customer min-h-0 flex-1 overflow-y-auto p-4 lg:p-5">
              <div className="mx-auto max-w-[1720px]">
                <LicenseModuleGuard>
                  <Outlet />
                </LicenseModuleGuard>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
