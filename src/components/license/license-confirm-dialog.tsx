"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { LicensePayload } from "@/lib/license/types";
import {
  formatLicenseDate,
  formatMonthlyLeadsLimit,
  formatUsageLimitLabel,
  periodClientLabel,
} from "@/lib/license/validate";
import { formatModuleLabel } from "@/lib/license/types";

interface LicenseConfirmDialogProps {
  open: boolean;
  payload: LicensePayload | null;
  saving?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function LicenseConfirmDialog({
  open,
  payload,
  saving = false,
  onClose,
  onConfirm,
}: LicenseConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>确认应用授权</DialogTitle>
          <DialogDescription>验签通过，请确认以下授权信息后将覆盖当前授权。</DialogDescription>
        </DialogHeader>

        {payload ? (
          <div className="grid gap-3 text-sm">
            <Row label="客户名称" value={payload.customer_name} />
            <Row label="授权时长" value={periodClientLabel(String(payload.period))} />
            <Row label="授权到期日" value={formatLicenseDate(payload.expires_at)} />
            <div className="grid grid-cols-[112px_1fr] gap-3 items-start">
              <span className="text-muted-foreground pt-0.5">授权模块</span>
              <ModuleTags modules={payload.modules} />
            </div>
            <Row label="每月获客上限" value={formatMonthlyLeadsLimit(payload.monthly_leads_limit)} />
            <Row label="验证时限" value={formatUsageLimitLabel(payload)} />
            {payload.ext && Object.keys(payload.ext).length > 0 ? (
              <Row label="扩展信息" value={JSON.stringify(payload.ext)} mono />
            ) : null}
          </div>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button type="button" onClick={onConfirm} disabled={saving || !payload}>
            {saving ? "应用中..." : "确认应用"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ModuleTags({ modules }: { modules: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {modules.map((mod) => (
        <span
          key={mod}
          className="inline-flex items-center rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1 text-xs font-medium text-[#1D4ED8]"
        >
          {formatModuleLabel(mod)}
        </span>
      ))}
    </div>
  );
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[112px_1fr] gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={mono ? "font-mono text-xs break-all" : ""}>{value}</span>
    </div>
  );
}
