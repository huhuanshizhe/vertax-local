import type { LicensePayload } from "@/lib/license/types";
import { readLicenseBinding } from "@/lib/license/validate";

export function getLicenseRedeemUrl(): string {
  return String(import.meta.env.NEXT_PUBLIC_LICENSE_REDEEM_URL || "").trim();
}

/**
 * Mark a license as used on vertax.work before local apply.
 * Throws with a Chinese message on failure / already used.
 */
export async function redeemLicenseOnSite(
  code: string,
  payload: LicensePayload,
): Promise<void> {
  const url = getLicenseRedeemUrl();
  if (!url) {
    throw new Error("未配置授权码核销地址（NEXT_PUBLIC_LICENSE_REDEEM_URL）");
  }

  const { licenseType, licenseId } = readLicenseBinding(payload);
  if (!licenseType || !licenseId) {
    throw new Error("授权码缺少类型或 ID 信息，无法核销");
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        licenseType,
        licenseId,
        code: code.trim(),
      }),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      detail && detail !== "Failed to fetch"
        ? `无法核销授权码：${detail}`
        : "无法核销授权码，请检查网络后重试",
    );
  }

  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
    ok?: boolean;
  };

  if (response.status === 409 || data.code === "already_used") {
    throw new Error(data.error || "授权码已被使用过");
  }

  if (!response.ok) {
    throw new Error(
      data.error || `无法核销授权码（HTTP ${response.status}），请检查网络后重试`,
    );
  }

  if (!data.ok) {
    throw new Error(data.error || "核销失败，无法应用授权码");
  }
}
