export type PaidModule = "radar" | "social" | "growth";

export type LicensePeriod = "month" | "quarter" | "half" | "year" | "custom";

export const UNLIMITED_MONTHLY_LEADS_LIMIT = -1;

/** Known modules for UI gating. License wire format accepts any valid module slug. */
export const PAID_MODULES: PaidModule[] = ["radar", "social", "growth"];

export const LICENSE_PERIODS: LicensePeriod[] = ["month", "quarter", "half", "year", "custom"];

export interface LicensePayload {
  v: number;
  salt: string;
  customer_name: string;
  modules: string[];
  period: LicensePeriod | string;
  expires_at: string;
  monthly_leads_limit: number;
  /** 签发时刻 ISO；旧码可能缺失 */
  issued_at?: string;
  /** 使用时限（月）；-1 不限制；旧码可能缺失 */
  usage_limit_months?: number;
  /** 使用时限截止 ISO；不限制时省略 */
  usage_expires_at?: string;
  /** Forward-compatible optional claims; ignored by older clients. */
  ext?: Record<string, unknown>;
}

export interface ClientLicenseRecord {
  id: number;
  code: string;
  customer_name: string;
  modules: string[];
  period: LicensePeriod | string;
  monthly_leads_limit: number;
  expires_at: string;
  activated_at: string;
  updated_at: string;
  status: LicenseStatus;
  /** Full verified payload snapshot when available. */
  payload?: LicensePayload | Record<string, unknown> | null;
}

export type LicenseStatus = "none" | "active" | "expired";

export const PERIOD_CLIENT_LABELS: Record<LicensePeriod, string> = {
  month: "月付",
  quarter: "季付",
  half: "半年付",
  year: "年付",
  custom: "自定义",
};

export const MODULE_LABELS: Record<PaidModule, string> = {
  radar: "获客雷达",
  social: "社媒营销",
  growth: "内容增长",
};

export function formatModuleLabel(mod: string): string {
  return MODULE_LABELS[mod as PaidModule] ?? mod;
}
