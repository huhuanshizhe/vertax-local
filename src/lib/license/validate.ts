import {
  LICENSE_PERIODS,
  PAID_MODULES,
  PERIOD_CLIENT_LABELS,
  UNLIMITED_MONTHLY_LEADS_LIMIT,
  type ClientLicenseRecord,
  type LicensePayload,
  type LicensePeriod,
  type LicenseStatus,
  type PaidModule,
} from "./types";

/** 使用时限不限制（与签发端一致） */
export const UNLIMITED_USAGE_LIMIT_MONTHS = -1;

export function formatMonthlyLeadsLimit(limit: number): string {
  return limit === UNLIMITED_MONTHLY_LEADS_LIMIT ? "不限制" : String(limit);
}

export function periodClientLabel(period: string): string {
  return PERIOD_CLIENT_LABELS[period as LicensePeriod] ?? period;
}

export function isLicensePeriod(value: string): value is LicensePeriod {
  return (LICENSE_PERIODS as readonly string[]).includes(value);
}

export function isPaidModule(value: string): value is PaidModule {
  return (PAID_MODULES as readonly string[]).includes(value);
}

export function isLicenseExpired(expiresAt: string): boolean {
  return new Date(expiresAt).getTime() < Date.now();
}

export function isLicenseExpiredPayload(payload: Pick<LicensePayload, "expires_at">): boolean {
  return isLicenseExpired(payload.expires_at);
}

/** 有 usage_expires_at 且已过期 → 使用时限超时；缺失或未到 → 未超时 */
export function isLicenseUsageTimedOut(
  payload: Pick<LicensePayload, "usage_expires_at">,
  now = Date.now(),
): boolean {
  const usageExpiresAt = payload.usage_expires_at;
  if (!usageExpiresAt || typeof usageExpiresAt !== "string") return false;
  const ts = new Date(usageExpiresAt).getTime();
  if (Number.isNaN(ts)) return false;
  return ts < now;
}

export function formatUsageLimitLabel(payload: LicensePayload): string {
  if (payload.usage_expires_at) {
    return formatLicenseDate(payload.usage_expires_at);
  }
  if (
    payload.usage_limit_months === undefined ||
    payload.usage_limit_months === UNLIMITED_USAGE_LIMIT_MONTHS
  ) {
    return "不限制";
  }
  return `${payload.usage_limit_months} 个月`;
}

export function hasLicensedModules(modules: string[] | undefined): boolean {
  return Array.isArray(modules) && modules.length > 0;
}

export function getLicenseStatus(record: ClientLicenseRecord | null): LicenseStatus {
  if (!record) return "none";
  if (!hasLicensedModules(record.modules)) return "none";
  if (isLicenseExpired(record.expires_at)) return "expired";
  return "active";
}

export function formatLicenseDate(iso: string): string {
  return new Date(iso).toLocaleDateString("zh-CN");
}

export function formatLicenseDateTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN");
}

export function canUseModule(record: ClientLicenseRecord | null, module: PaidModule): boolean {
  if (!record) return false;
  const status = record.status ?? getLicenseStatus(record);
  if (status !== "active") return false;
  return record.modules.includes(module);
}

function readExtString(payload: LicensePayload, key: string): string | null {
  const ext = payload.ext;
  if (!ext || typeof ext !== "object" || Array.isArray(ext)) return null;
  const raw = (ext as Record<string, unknown>)[key];
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  return value || null;
}

function readBoundUserId(payload: LicensePayload): string | null {
  return readExtString(payload, "user_id");
}

export type LicenseIssueType = "customer" | "order";

export function readLicenseBinding(payload: LicensePayload): {
  licenseType: LicenseIssueType | null;
  licenseId: string | null;
} {
  const licenseTypeRaw = readExtString(payload, "license_type");
  const licenseId = readExtString(payload, "license_id");
  const licenseType =
    licenseTypeRaw === "customer" || licenseTypeRaw === "order" ? licenseTypeRaw : null;
  return { licenseType, licenseId };
}

export function validateLicensePayload(
  payload: LicensePayload,
  loggedInUserId?: string | null,
): string | null {
  if (!payload.customer_name?.trim()) {
    return "授权码缺少客户名称";
  }
  if (!hasLicensedModules(payload.modules)) {
    return "授权码未包含任何授权模块";
  }
  if (isLicenseExpiredPayload(payload)) {
    return "授权码已过期，无法使用";
  }
  if (isLicenseUsageTimedOut(payload)) {
    const deadline = formatLicenseDate(payload.usage_expires_at!);
    return `授权码已超过验证时限（截止：${deadline}），无法使用`;
  }
  if (!isLicensePeriod(String(payload.period))) {
    return "授权时长无效";
  }
  if (
    !Number.isInteger(payload.monthly_leads_limit) ||
    (payload.monthly_leads_limit !== UNLIMITED_MONTHLY_LEADS_LIMIT && payload.monthly_leads_limit < 1)
  ) {
    return "每月获客数量上限无效";
  }

  const currentUserId = String(loggedInUserId || "").trim();
  if (!currentUserId) {
    return "请先登录客户端账号后再应用授权码";
  }
  const boundUserId = readBoundUserId(payload);
  if (!boundUserId) {
    return "授权码缺少所属用户信息，无法应用";
  }
  if (boundUserId !== currentUserId) {
    return "授权码所属用户与当前登录用户不一致，无法应用";
  }

  const { licenseType, licenseId } = readLicenseBinding(payload);
  if (!licenseType || !licenseId) {
    return "授权码缺少类型或 ID 信息，无法应用（请使用包含核销信息的新授权码）";
  }

  return null;
}

/** 落库快照：去掉仅激活时校验的使用时限相关字段 */
export function stripRedeemOnlyFields(payload: LicensePayload): LicensePayload {
  const {
    issued_at: _issuedAt,
    usage_limit_months: _usageLimitMonths,
    usage_expires_at: _usageExpiresAt,
    ...rest
  } = payload;
  return rest;
}

export function payloadToClientRecord(
  code: string,
  payload: LicensePayload,
): Omit<ClientLicenseRecord, "id" | "activated_at" | "updated_at" | "status"> {
  return {
    code: code.trim(),
    customer_name: payload.customer_name.trim(),
    modules: [...payload.modules],
    period: payload.period,
    monthly_leads_limit: payload.monthly_leads_limit,
    expires_at: payload.expires_at,
    payload: stripRedeemOnlyFields(payload),
  };
}
