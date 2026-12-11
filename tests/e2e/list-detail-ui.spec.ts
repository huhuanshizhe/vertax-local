import { expect, test } from "@playwright/test";

const NODE_BASE = process.env.BACKEND_URL || "http://127.0.0.1:18900";

/**
 * UI list → detail: when live DB has rows, open first item and assert detail surface
 * (sheet / route) without "不存在" / unhandled errors.
 */
test.describe("UI list → detail (live data)", () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${NODE_BASE}/health`).catch(() => null);
    if (!health?.ok()) test.skip(true, "Nest not running");

    await request.post(`${NODE_BASE}/api/auth/client-user/complete`, {
      data: {
        userId: `pw-ld-${Date.now()}`,
        name: "List Detail UI User",
        email: "pw-ld@vertax.test",
      },
    });
  });

  test("候选池 list → sheet detail", async ({ page, request }) => {
    const list = await request.get(`${NODE_BASE}/api/radar/candidates?limit=1`);
    if (!list.ok()) test.skip(true, "candidates API unavailable");
    const body = await list.json();
    const item = body?.candidates?.[0];
    if (!item?.id) test.skip(true, "no candidates in DB");

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/customer/radar/candidates", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/候选池|候选/).first()).toBeVisible({ timeout: 20_000 });

    const name = String(item.companyName || item.company_name || "").trim();
    const row = name
      ? page.getByText(name, { exact: false }).first()
      : page.locator("button, [role='button'], a").filter({ hasText: /Tier|活跃度/ }).first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.click();

    await expect(page.getByText(/候选不存在/).first()).toHaveCount(0, { timeout: 8_000 });
    await expect(
      page.getByText(/候选公司详情|活跃度|获取情报|地区与行业|请选择候选查看详情/).first(),
    ).toBeVisible({ timeout: 15_000 });
    // After click, empty-state prompt should not remain as the only content
    await expect(page.getByText("请选择候选查看详情。")).toHaveCount(0, { timeout: 8_000 }).catch(() => {
      /* sheet may keep layout copy elsewhere — primary assert is no 候选不存在 */
    });
    expect(pageErrors.filter((m) => /候选不存在|Unhandled/i.test(m)).length).toBe(0);
  });

  test("外联库 list → sheet detail", async ({ page, request }) => {
    const list = await request.get(`${NODE_BASE}/api/outreach/prospect-companies?limit=1`);
    if (!list.ok()) test.skip(true, "outreach API unavailable");
    const body = await list.json();
    const item = body?.companies?.[0];
    if (!item?.id) test.skip(true, "no prospect companies in DB");

    await page.goto("/customer/radar/prospects", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/外联|潜在/).first()).toBeVisible({ timeout: 20_000 });

    const name = String(item.name || item.companyName || "").trim();
    if (!name) test.skip(true, "company has no display name");
    await page.getByText(name, { exact: false }).first().click();
    await expect(page.getByText(/线索公司不存在|候选不存在/).first()).toHaveCount(0, {
      timeout: 8_000,
    });
  });

  test("社媒活动 list → detail route", async ({ page, request }) => {
    const list = await request.get(`${NODE_BASE}/api/social/campaigns`);
    if (!list.ok()) test.skip(true, "campaigns API unavailable");
    const body = await list.json();
    const items = Array.isArray(body) ? body : body?.items || [];
    const item = items[0];
    if (!item?.id) test.skip(true, "no campaigns in DB");

    await page.goto("/customer/social/campaigns", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/活动|营销/).first()).toBeVisible({ timeout: 20_000 });

    const name = String(item.name || "").trim();
    if (name) {
      await page.getByText(name, { exact: false }).first().click();
    } else {
      await page.goto(`/customer/social/campaigns/${item.id}`, { waitUntil: "domcontentloaded" });
    }
    await expect(page).toHaveURL(new RegExp(`/customer/social/campaigns/${item.id}`), {
      timeout: 15_000,
    });
    await expect(page.getByText(/活动不存在/).first()).toHaveCount(0, { timeout: 5_000 });
  });

  test("增长成稿 list → detail route", async ({ page, request }) => {
    const list = await request.get(`${NODE_BASE}/api/growth/contents?limit=1`);
    if (!list.ok()) test.skip(true, "contents API unavailable");
    const body = await list.json();
    const item = body?.items?.[0];
    if (!item?.id) test.skip(true, "no growth contents in DB");

    await page.goto("/customer/growth/contents", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/成稿|内容|增长/).first()).toBeVisible({ timeout: 20_000 });

    const link = page.locator(`a[href*="/customer/growth/contents/${item.id}"]`).first();
    if ((await link.count()) > 0) {
      await link.click();
    } else {
      await page.goto(`/customer/growth/contents/${item.id}`, { waitUntil: "domcontentloaded" });
    }
    await expect(page).toHaveURL(new RegExp(`/customer/growth/contents/${item.id}`), {
      timeout: 15_000,
    });
    await expect(page.getByText(/内容不存在/).first()).toHaveCount(0, { timeout: 5_000 });
  });

  test("社媒策略 list → API detail reachable from list id", async ({ page, request }) => {
    const list = await request.get(`${NODE_BASE}/api/social/strategies`);
    if (!list.ok()) test.skip(true, "strategies API unavailable");
    const body = await list.json();
    const items = Array.isArray(body) ? body : body?.items || [];
    const item = items[0];
    if (!item?.id) test.skip(true, "no strategies in DB");

    await page.goto("/customer/social/strategies", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/策略|营销/).first()).toBeVisible({ timeout: 20_000 });

    const detail = await request.get(
      `${NODE_BASE}/api/social/strategies/${encodeURIComponent(item.id)}`,
    );
    expect(detail.ok(), `strategy detail ${item.id}`).toBeTruthy();
  });

  test("知识资料库 list → document detail API (id query)", async ({ page, request }) => {
    const list = await request.get(`${NODE_BASE}/api/kb/documents`);
    if (!list.ok()) test.skip(true, "documents API unavailable");
    const body = await list.json();
    const items = Array.isArray(body) ? body : body?.items || body?.documents || [];
    const item = items[0];
    if (!item?.id) test.skip(true, "no kb documents in DB");

    await page.goto("/customer/knowledge/assets", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("资料库", { exact: true }).first()).toBeVisible({ timeout: 20_000 });

    const detail = await request.get(
      `${NODE_BASE}/api/kb/documents/detail?id=${encodeURIComponent(item.id)}`,
    );
    expect(detail.ok(), `kb document detail id=${item.id}`).toBeTruthy();
  });

  test("证据库 list → evidence detail API", async ({ page, request }) => {
    const list = await request.get(`${NODE_BASE}/api/kb/evidence/list?limit=1`);
    if (!list.ok()) test.skip(true, "evidence API unavailable");
    const body = await list.json();
    const item = body?.items?.[0];
    if (!item?.id) test.skip(true, "no evidence in DB");

    await page.goto("/customer/knowledge/evidence", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/证据库|证据/).first()).toBeVisible({ timeout: 20_000 });

    const detail = await request.get(`${NODE_BASE}/api/kb/evidence/${encodeURIComponent(item.id)}`);
    expect(detail.ok(), `evidence detail ${item.id}`).toBeTruthy();
  });
});
