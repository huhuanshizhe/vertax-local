import type { APIRequestContext } from "@playwright/test";

export const NODE_BASE = process.env.BACKEND_URL || "http://127.0.0.1:18900";

export async function requireNest(request: APIRequestContext): Promise<void> {
  const health = await request.get(`${NODE_BASE}/health`).catch(() => null);
  if (!health?.ok()) {
    throw new Error(`Nest not reachable at ${NODE_BASE}/health`);
  }
}

/** Seed desktop login singleton so ClientAuthGate opens the app shell. */
export async function seedClientLogin(
  request: APIRequestContext,
  opts?: { userId?: string; name?: string; email?: string },
): Promise<void> {
  await requireNest(request);
  const res = await request.post(`${NODE_BASE}/api/auth/client-user/complete`, {
    data: {
      userId: opts?.userId || `pw-stack-${Date.now()}`,
      name: opts?.name || "Playwright Stack User",
      email: opts?.email || "pw-stack@vertax.test",
      company: "PW Stack Co",
    },
  });
  if (!res.ok()) {
    throw new Error(`client-user/complete failed: ${res.status()}`);
  }
}
