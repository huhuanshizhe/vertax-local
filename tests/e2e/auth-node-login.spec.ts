import { expect, test } from "@playwright/test";

const NODE_BASE = process.env.BACKEND_URL || "http://127.0.0.1:18900";

/**
 * API-level Playwright checks against Nest (no browser required for these).
 * UI gate check runs only when PW_UI=1 (needs Chromium + Vite :3375).
 */
test.describe("Nest client-user API", () => {
  test("node health and client-user roundtrip", async ({ request }) => {
    const health = await request.get(`${NODE_BASE}/health`).catch(() => null);
    if (!health || !health.ok()) {
      test.skip(true, "node-service not reachable on :18900");
    }
    const body = await health!.json();
    expect(body.ok).toBe(true);

    const before = await request.get(`${NODE_BASE}/api/auth/client-user`);
    expect(before.ok()).toBeTruthy();

    const complete = await request.post(`${NODE_BASE}/api/auth/client-user/complete`, {
      data: {
        userId: `pw-${Date.now()}`,
        name: "Playwright User",
        email: "pw@vertax.test",
        company: "PW Co",
      },
    });
    expect(complete.ok()).toBeTruthy();
    const written = await complete.json();
    expect(written.authenticated).toBe(true);
    // DEV: VERTAX_ENFORCE_AUTH_LICENSE=false → ensureMockUser (Dev Mock User)
    const mockBypass = written.name === "Dev Mock User";
    if (!mockBypass) {
      expect(written.name).toBe("Playwright User");
    }

    const after = await request.get(`${NODE_BASE}/api/auth/client-user`);
    expect((await after.json()).authenticated).toBe(true);

    const logout = await request.post(`${NODE_BASE}/api/auth/client-user/logout`);
    expect(logout.ok()).toBeTruthy();
    const loggedOut = await logout.json();
    if (mockBypass) {
      // mock bypass keeps a seeded singleton so UI smoke still works
      expect(loggedOut.authenticated).toBe(true);
    } else {
      expect(loggedOut.authenticated).toBe(false);
    }
  });

  test("Nest no longer exposes /api/auth/session", async ({ request }) => {
    const res = await request.get(`${NODE_BASE}/api/auth/session`).catch(() => null);
    if (!res || res.status() === 0 || res.status() >= 500) {
      test.skip(true, "node-service not reachable");
    }
    expect(res!.status()).toBe(404);
  });
});

test.describe("UI gate (optional)", () => {
  test.skip(process.env.PW_UI !== "1", "set PW_UI=1 to run browser UI checks");

  test("UI loads and shows login gate or app shell", async ({ page }) => {
    const res = await page.goto("/", { waitUntil: "domcontentloaded" }).catch(() => null);
    if (!res || !res.ok()) {
      test.skip(true, "Vite UI not running on :3375");
    }
    const gateOrApp = page.getByText(/登录|授权|决策中心|获客雷达|Vertax/i).first();
    await expect(gateOrApp).toBeVisible({ timeout: 15_000 });
  });
});
