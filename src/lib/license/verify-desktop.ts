import type { LicensePayload } from "./types";
import { isDesktopMode } from "@/lib/runtime-mode";

export async function verifyLicenseCodeDesktop(code: string): Promise<LicensePayload> {
  if (!isDesktopMode() || !window.vertaxDesktop?.verifyLicense) {
    throw new Error("请在桌面客户端中验证授权码");
  }

  const result = await window.vertaxDesktop.verifyLicense(code);
  if (!result.ok || !result.payload) {
    throw new Error(result.error || "验签失败");
  }

  return result.payload as LicensePayload;
}
