import { expect, type APIRequestContext, type APIResponse } from "@playwright/test";

/** Pull first item id from common Nest list response shapes. */
export function firstItemId(body: unknown, keys: string[] = ["items", "candidates", "companies", "documents", "groups"]): string | null {
  if (!body || typeof body !== "object") return null;
  const obj = body as Record<string, unknown>;
  if (typeof obj.id === "string" && obj.id) return obj.id;
  for (const key of keys) {
    const arr = obj[key];
    if (Array.isArray(arr) && arr.length > 0) {
      const id = (arr[0] as { id?: string }).id;
      if (typeof id === "string" && id) return id;
    }
  }
  if (Array.isArray(body) && body.length > 0) {
    const id = (body[0] as { id?: string }).id;
    if (typeof id === "string" && id) return id;
  }
  return null;
}

/**
 * Live DB: list must succeed; when non-empty, detail must succeed and echo id.
 * Empty list is OK (skip detail) — Nest e2e seeds cover empty-DB cases.
 */
export async function assertListThenDetail(
  request: APIRequestContext,
  opts: {
    listUrl: string;
    detailUrl: (id: string) => string;
    listKeys?: string[];
    extraDetailUrls?: (id: string) => string[];
  },
): Promise<void> {
  const listRes = await request.get(opts.listUrl);
  expect(listRes.ok(), `list ${opts.listUrl} → ${listRes.status()}`).toBeTruthy();
  const body = await listRes.json();
  const id = firstItemId(body, opts.listKeys);
  if (!id) return;

  const detailRes = await request.get(opts.detailUrl(id));
  expect(detailRes.ok(), `detail ${opts.detailUrl(id)} → ${detailRes.status()}`).toBeTruthy();
  const detail = await detailRes.json();
  const detailId = typeof detail?.id === "string" ? detail.id : detail?.group?.id;
  if (detailId) expect(detailId).toBe(id);

  for (const url of opts.extraDetailUrls?.(id) || []) {
    const extra: APIResponse = await request.get(url);
    expect(extra.ok(), `extra ${url} → ${extra.status()}`).toBeTruthy();
  }
}
