"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { LicenseConfirmDialog } from "@/components/license/license-confirm-dialog";
import { useLicense } from "@/contexts/license-context";
import type { LicensePayload } from "@/lib/license/types";
import {
  formatLicenseDate,
  formatMonthlyLeadsLimit,
  periodClientLabel,
} from "@/lib/license/validate";
import { formatModuleLabel } from "@/lib/license/types";
import { isDesktopMode } from "@/lib/runtime-mode";

const STATUS_LABEL = {
  none: "未授权",
  active: "已授权",
  expired: "已过期",
} as const;

export default function LicensePage() {
  const { record, status, loading, error, verifyCode, applyVerifiedPayload, refresh } = useLicense();
  const [code, setCode] = useState("");
  const [formError, setFormError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingCode, setPendingCode] = useState("");
  const [pendingPayload, setPendingPayload] = useState<LicensePayload | null>(null);

  async function handleVerify() {
    const trimmed = code.trim();
    if (!trimmed) {
      setFormError("请输入授权码");
      return;
    }
    if (!isDesktopMode()) {
      setFormError("请在桌面客户端中验证并应用授权码");
      return;
    }

    setVerifying(true);
    setFormError("");
    try {
      const payload = await verifyCode(trimmed);
      setPendingCode(trimmed);
      setPendingPayload(payload);
      setConfirmOpen(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "验签失败");
    } finally {
      setVerifying(false);
    }
  }

  async function handleConfirmApply() {
    if (!pendingPayload || !pendingCode) return;
    setSaving(true);
    try {
      await applyVerifiedPayload(pendingCode, pendingPayload);
      setConfirmOpen(false);
      setCode("");
      setPendingCode("");
      setPendingPayload(null);
      toast.success("授权已更新");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存授权失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">授权管理</h1>
        <p className="mt-1 text-sm text-[#6B7280]">查看当前授权状态，或粘贴新的授权码更新授权信息。</p>
      </div>

      <section className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-[#111827]">当前授权</h2>
        {loading ? <p className="mt-4 text-sm text-[#6B7280]">加载中...</p> : null}
        {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}

        {!loading && !record ? (
          <p className="mt-4 text-sm text-[#6B7280]">尚未配置授权，请在下方粘贴授权码。</p>
        ) : null}

        {record ? (
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <Info label="授权状态" value={STATUS_LABEL[status]} />
            <Info label="客户名称" value={record.customer_name} />
            <Info
              label="授权时长"
              value={`${periodClientLabel(record.period)}（${record.period}）`}
            />
            <Info label="每月获客上限" value={formatMonthlyLeadsLimit(record.monthly_leads_limit)} />
            <Info label="授权到期日" value={formatLicenseDate(record.expires_at)} />
            <div className="sm:col-span-2">
              <dt className="text-[#6B7280]">授权模块</dt>
              <dd className="mt-2 flex flex-wrap gap-2">
                {record.modules.map((mod) => (
                  <span
                    key={mod}
                    className="inline-flex items-center rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1 text-xs font-medium text-[#1D4ED8]"
                  >
                    {formatModuleLabel(mod)}
                  </span>
                ))}
              </dd>
            </div>
            {record.payload &&
            typeof record.payload === "object" &&
            "ext" in record.payload &&
            record.payload.ext &&
            typeof record.payload.ext === "object" &&
            Object.keys(record.payload.ext as object).length > 0 ? (
              <Info
                label="扩展信息"
                value={JSON.stringify(record.payload.ext)}
                className="sm:col-span-2"
              />
            ) : null}
          </dl>
        ) : null}
      </section>

      <section className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-[#111827]">更新授权码</h2>
        <p className="mt-1 text-sm text-[#6B7280]">
          粘贴由授权签发后台生成的完整授权码。验签通过且未过期、包含授权模块后，可确认应用。
        </p>
        <textarea
          className="mt-4 min-h-[120px] w-full rounded-xl border border-[#D1D5DB] px-3 py-2 text-sm font-mono text-[#111827] placeholder:text-slate-500"
          placeholder="VERTAX1...."
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        {formError ? <p className="mt-2 text-sm text-red-600">{formError}</p> : null}
        <div className="mt-4 flex justify-end">
          <Button type="button" onClick={handleVerify} disabled={verifying}>
            {verifying ? "验证中..." : "验证并应用"}
          </Button>
        </div>
      </section>

      <LicenseConfirmDialog
        open={confirmOpen}
        payload={pendingPayload}
        saving={saving}
        onClose={() => {
          if (saving) return;
          setConfirmOpen(false);
        }}
        onConfirm={handleConfirmApply}
      />
    </div>
  );
}

function Info({
  label,
  value,
  className = "",
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <dt className="text-[#6B7280]">{label}</dt>
      <dd className="mt-1 font-medium text-[#111827]">{value}</dd>
    </div>
  );
}
