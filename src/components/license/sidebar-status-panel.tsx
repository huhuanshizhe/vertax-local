"use client";

import { useNavigate } from "react-router-dom";
import { ChevronRight, LogOut, ShieldAlert, ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";

import { useClientLoginUser } from "@/contexts/client-login-context";
import { useLicense } from "@/contexts/license-context";
import { formatLicenseDate } from "@/lib/license/validate";

interface SidebarStatusPanelProps {
  projectName?: string;
  brandMark?: string;
  companyName?: string;
  collapsed?: boolean;
}

function licenseMeta(status: "none" | "active" | "expired", loading: boolean) {
  if (loading) {
    return {
      label: "检测中",
      Icon: ShieldOff,
      pillClass: "border-[rgba(245,158,11,0.28)] bg-[rgba(245,158,11,0.1)] text-[#FBBF24]",
      dot: "#FBBF24",
    };
  }
  if (status === "active") {
    return {
      label: "已授权",
      Icon: ShieldCheck,
      pillClass: "border-[rgba(34,197,94,0.3)] bg-[rgba(34,197,94,0.1)] text-[#4ADE80]",
      dot: "#22C55E",
    };
  }
  if (status === "expired") {
    return {
      label: "已过期",
      Icon: ShieldAlert,
      pillClass: "border-[rgba(239,68,68,0.32)] bg-[rgba(239,68,68,0.1)] text-[#F87171]",
      dot: "#EF4444",
    };
  }
  return {
    label: "未授权",
    Icon: ShieldOff,
    pillClass: "border-[rgba(251,191,36,0.28)] bg-[rgba(251,191,36,0.08)] text-[#FBBF24]",
    dot: "#F59E0B",
  };
}

export function SidebarStatusPanel({
  projectName = "Vertax",
  brandMark = "V",
  companyName = "",
  collapsed = false,
}: SidebarStatusPanelProps) {
  const navigate = useNavigate();
  const { status, record, loading: licenseLoading } = useLicense();
  const { user, logout } = useClientLoginUser();

  const license = licenseMeta(status, licenseLoading);
  const customerName = record?.customer_name;
  const expiry = record?.expires_at ? formatLicenseDate(record.expires_at) : null;
  const brand = (brandMark || "V").trim() || "V";
  const primaryLabel = (companyName || user?.company || "").trim() || "VertaX";
  const secondaryLabel = (user?.email || user?.name || projectName || "").trim();
  // VERTAX_ENFORCE_AUTH_LICENSE=false → mock 登录/授权；退出无意义且会立刻被旁路写回
  const isDevMock =
    user?.userId === "vertax-dev-mock-user" ||
    record?.code === "VERTAX-DEV-MOCK-LICENSE" ||
    Boolean(record?.payload && typeof record.payload === "object" && (record.payload as { mock?: unknown }).mock);
  const showLogout = Boolean(user?.authenticated) && !isDevMock;

  const goLicense = () => navigate("/customer/license");

  const handleLogout = async () => {
    if (!window.confirm("确认退出当前登录账号？")) return;
    try {
      await logout();
      toast.success("已退出登录");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "退出失败");
    }
  };

  if (collapsed) {
    return (
      <div className="flex flex-col items-center gap-2 py-1">
        <button
          type="button"
          title={[license.label, customerName, expiry ? `至 ${expiry}` : ""].filter(Boolean).join(" · ")}
          onClick={goLicense}
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)] transition-colors hover:bg-[rgba(255,255,255,0.06)]"
        >
          <license.Icon size={14} style={{ color: license.dot }} />
        </button>
        {showLogout ? (
          <button
            type="button"
            title="退出登录"
            onClick={() => void handleLogout()}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.03)] text-[rgba(255,255,255,0.45)] transition-colors hover:bg-[rgba(255,255,255,0.06)] hover:text-white"
          >
            <LogOut size={13} />
          </button>
        ) : null}
      </div>
    );
  }

  const hint =
    status === "active" && expiry
      ? `有效至 ${expiry}`
      : status === "expired"
        ? "请更新授权码"
        : status === "none" && !licenseLoading
          ? "点击配置授权码"
          : null;

  return (
    <div className="w-full overflow-hidden rounded-xl border border-[rgba(255,255,255,0.08)] bg-[linear-gradient(165deg,rgba(255,255,255,0.05)_0%,rgba(255,255,255,0.02)_100%)]">
      <div className="flex items-center gap-2.5 px-2.5 pt-2.5 pb-2">
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[rgba(212,175,55,0.28)] bg-[rgba(212,175,55,0.12)] text-[10px] font-bold tracking-wide text-gold shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
          title={companyName || brand}
        >
          {brand}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-semibold tracking-wide text-[rgba(232,210,140,0.92)]" title={primaryLabel}>
            {primaryLabel}
          </p>
          {secondaryLabel ? (
            <p className="mt-1 truncate text-[10px] font-medium text-[rgba(255,255,255,0.62)]" title={secondaryLabel}>
              {secondaryLabel}
            </p>
          ) : null}
        </div>
        {showLogout ? (
          <button
            type="button"
            title="退出登录"
            onClick={() => void handleLogout()}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-[rgba(255,255,255,0.08)] text-[rgba(255,255,255,0.4)] transition-colors hover:bg-[rgba(255,255,255,0.06)] hover:text-white"
          >
            <LogOut size={12} />
          </button>
        ) : null}
      </div>

      <button
        type="button"
        onClick={goLicense}
        title="查看授权信息"
        className="group mx-2 mb-2 flex w-[calc(100%-1rem)] cursor-pointer items-center gap-2 rounded-lg border border-[rgba(255,255,255,0.06)] bg-[rgba(0,0,0,0.22)] px-2 py-1.5 text-left transition-colors hover:border-[rgba(212,175,55,0.28)] hover:bg-[rgba(0,0,0,0.32)]"
      >
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${license.pillClass}`}
        >
          <license.Icon size={11} strokeWidth={2.25} />
          {license.label}
        </span>
        <div className="min-w-0 flex-1">
          {customerName && status === "active" ? (
            <p className="truncate text-[10px] text-[rgba(255,255,255,0.55)]">{customerName}</p>
          ) : hint ? (
            <p className="truncate text-[10px] text-[rgba(255,255,255,0.38)] group-hover:text-[rgba(255,255,255,0.52)]">
              {hint}
            </p>
          ) : null}
          {customerName && status === "active" && expiry ? (
            <p className="truncate text-[9px] text-[rgba(255,255,255,0.32)]">有效至 {expiry}</p>
          ) : null}
        </div>
        <ChevronRight
          size={12}
          className="shrink-0 text-[rgba(255,255,255,0.22)] transition-transform group-hover:translate-x-0.5 group-hover:text-[rgba(212,175,55,0.65)]"
        />
      </button>
    </div>
  );
}
