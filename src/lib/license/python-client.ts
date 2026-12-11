import type { ClientLicenseRecord, LicensePayload, LicensePeriod, LicenseStatus } from "./types";
import { getPythonServiceBaseUrl } from "@/lib/customer/python-client";

export class ClientLicenseApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface CheckLicenseApiResponse {
  status: LicenseStatus;
  id?: number | null;
  code?: string | null;
  customer_name?: string | null;
  modules?: string[] | null;
  period?: string | null;
  monthly_leads_limit?: number | null;
  expires_at?: string | null;
  activated_at?: string | null;
  updated_at?: string | null;
  payload?: LicensePayload | Record<string, unknown> | null;
}

function mapRecord(data: CheckLicenseApiResponse): ClientLicenseRecord | null {
  if (data.status === "none" || data.id == null) {
    return null;
  }
  return {
    id: data.id,
    code: data.code ?? "",
    customer_name: data.customer_name ?? "",
    modules: data.modules ?? [],
    period: (data.period ?? "custom") as LicensePeriod,
    monthly_leads_limit: data.monthly_leads_limit ?? -1,
    expires_at: data.expires_at ?? "",
    activated_at: data.activated_at ?? "",
    updated_at: data.updated_at ?? "",
    status: data.status,
    payload: data.payload ?? null,
  };
}

async function parseError(response: Response): Promise<string> {
  try {
    const body = await response.json();
    if (typeof body?.detail === "string") return body.detail;
    if (typeof body?.error === "string") return body.error;
  } catch {
    // ignore
  }
  return `Request failed: ${response.status}`;
}

/** Returns record + backend status. record is null when status is none. */
export async function checkLicense(): Promise<{
  status: LicenseStatus;
  record: ClientLicenseRecord | null;
}> {
  const response = await fetch(`${getPythonServiceBaseUrl()}/api/check-license`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new ClientLicenseApiError(await parseError(response), response.status);
  }
  const data = (await response.json()) as CheckLicenseApiResponse;
  const status = (data.status ?? "none") as LicenseStatus;
  return { status, record: mapRecord({ ...data, status }) };
}

/** @deprecated use checkLicense */
export async function getClientLicense(): Promise<ClientLicenseRecord | null> {
  const { record } = await checkLicense();
  return record;
}

/** 删除本地 client_license 并关闭获客相关开关。 */
export async function clearClientLicense(): Promise<{ status: LicenseStatus }> {
  const response = await fetch(`${getPythonServiceBaseUrl()}/api/check-license`, {
    method: "DELETE",
    cache: "no-store",
  });
  if (!response.ok) {
    throw new ClientLicenseApiError(await parseError(response), response.status);
  }
  const data = (await response.json()) as CheckLicenseApiResponse;
  return { status: (data.status ?? "none") as LicenseStatus };
}

export async function saveClientLicense(
  record: Omit<ClientLicenseRecord, "id" | "activated_at" | "updated_at" | "status">,
): Promise<ClientLicenseRecord> {
  const response = await fetch(`${getPythonServiceBaseUrl()}/api/check-license`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(record),
  });
  if (!response.ok) {
    throw new ClientLicenseApiError(await parseError(response), response.status);
  }
  const data = (await response.json()) as CheckLicenseApiResponse & {
    id: number;
    code: string;
    customer_name: string;
    modules: string[];
    period: string;
    monthly_leads_limit: number;
    expires_at: string;
    activated_at: string;
    updated_at: string;
    status: LicenseStatus;
    payload?: LicensePayload | Record<string, unknown> | null;
  };
  return {
    id: data.id,
    code: data.code,
    customer_name: data.customer_name,
    modules: data.modules,
    period: data.period as LicensePeriod,
    monthly_leads_limit: data.monthly_leads_limit,
    expires_at: data.expires_at,
    activated_at: data.activated_at,
    updated_at: data.updated_at,
    status: data.status ?? "active",
    payload: data.payload ?? record.payload ?? null,
  };
}
