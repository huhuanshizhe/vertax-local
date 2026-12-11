import { expect, test } from "@playwright/test";

const NODE_BASE = process.env.BACKEND_URL || "http://127.0.0.1:18900";

/**
 * Knowledge module UI — assert MAIN content (not just sidebar "企业知识").
 * Previous ui-routes smoke matched sidebar text and missed EngineHeader crash.
 */
test.describe("Knowledge UI (main content)", () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${NODE_BASE}/health`).catch(() => null);
    if (!health?.ok()) test.skip(true, "Nest not running");

    const header = await request.get(`${NODE_BASE}/api/kb/header-status`);
    expect(header.ok()).toBeTruthy();
    const body = await header.json();
    expect(Array.isArray(body.steps)).toBeTruthy();
    expect(body.steps.length).toBeGreaterThanOrEqual(4);

    await request.post(`${NODE_BASE}/api/auth/client-user/complete`, {
      data: {
        userId: `pw-kb-${Date.now()}`,
        name: "KB UI User",
        email: "pw-kb@vertax.test",
      },
    });
  });

  test("资料库 shows EngineHeader title", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/customer/knowledge/assets", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("资料库", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("上传资料").first()).toBeVisible({ timeout: 10_000 });
    expect(pageErrors.filter((m) => m.includes("map")).length).toBe(0);
  });

  test("证据库 shows EngineHeader title", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/customer/knowledge/evidence", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/证据库|证据/).first()).toBeVisible({ timeout: 20_000 });
    expect(pageErrors.filter((m) => /Cannot read properties of undefined/.test(m)).length).toBe(0);
  });

  test("企业档案 shows main content or loading then content", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/customer/knowledge/company", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/企业档案|企业画像|生成企业档案/).first()).toBeVisible({
      timeout: 25_000,
    });
    expect(pageErrors.filter((m) => m.includes("map")).length).toBe(0);
  });
});
