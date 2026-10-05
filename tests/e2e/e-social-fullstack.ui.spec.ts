import { expect, test } from "@playwright/test";
import { waitSocialGeneratedCompleted, waitSocialPromptCompleted } from "./helpers/api-jobs";
import { NODE_BASE, seedClientLogin } from "./helpers/auth";
import { clickSidebarNav, dismissOverlays } from "./helpers/nav";
import { assertPageHealthy, trackPageErrors } from "./helpers/page-health";
import { DEFAULT_JOB_TIMEOUT_MS } from "./helpers/wait";

test.describe("social fullstack UI", () => {
  test.beforeAll(async ({ request }) => {
    await seedClientLogin(request, { userId: "pw-social-fs", name: "Social FS User" });
  });

  test("日历 / 活动 / 提示词生成 / 内容生成 / 策略 / 集成", async ({ page, request }) => {
    const pageErrors = trackPageErrors(page);
    test.setTimeout(DEFAULT_JOB_TIMEOUT_MS * 3);

    await page.goto("/customer/social/calendar", { waitUntil: "domcontentloaded" });
    await assertPageHealthy(page, "social-calendar", { landmark: /营销日历/ });
    for (const view of ["周视图", "月视图", "活动视图"]) {
      await page.getByRole("button", { name: view }).first().click();
      await page.waitForTimeout(400);
      await assertPageHealthy(page, `social-calendar-${view}`, { landmark: /营销日历/ });
    }

    await clickSidebarNav(page, { expand: "社媒营销", click: "营销活动", url: /\/social\/campaigns/ });
    await assertPageHealthy(page, "social-campaigns", { landmark: /营销活动|创建活动/ });

    for (const filter of ["最近创建", "全部", "即将开始", "进行中", "未排期", "已结束"]) {
      const f = page.getByText(filter, { exact: true }).first();
      if (await f.isVisible().catch(() => false)) await f.click();
    }

    // API 创建活动，保证提示词/内容生成主路径可验收（不依赖复杂 UI wizard）
    const created = await request.post(`${NODE_BASE}/api/social/campaigns`, {
      data: {
        name: `E2E活动-${Date.now()}`,
        status: "draft",
        startDate: "2026-10-12T00:00:00+08:00",
        useSourceFiles: true,
        useMediaFiles: false,
        useBrandProfile: true,
      },
    });
    expect([200, 201].includes(created.status()), `create campaign ${created.status()}`).toBeTruthy();
    const campaign = await created.json();
    const campaignId = String(campaign.id || "");
    expect(campaignId).toBeTruthy();

    await page.goto(`/customer/social/campaigns/${campaignId}`, { waitUntil: "domcontentloaded" });
    await assertPageHealthy(page, "social-campaign-detail", { landmark: /活动详情|内容提示词|生成内容/ });

    // 提示词生成：API 创建 + 等到 completed + textPrompt 非空
    const promptRes = await request.post(`${NODE_BASE}/api/social/campaigns/${campaignId}/content-prompts`, {
      data: { contentType: "text", textPrompt: "写一条 B2B 获客短帖" },
    });
    expect([200, 201].includes(promptRes.status())).toBeTruthy();
    const promptBody = await promptRes.json();
    const promptId = String(promptBody.id || "");
    expect(promptId).toBeTruthy();

    const promptDone = await waitSocialPromptCompleted(
      request,
      campaignId,
      promptId,
      DEFAULT_JOB_TIMEOUT_MS,
    );
    expect(String(promptDone.textPrompt || "").trim().length).toBeGreaterThan(0);

    // UI 侧也可点「添加提示词」（有则点，无则不挡主路径）
    const addPrompt = page.getByRole("button", { name: /添加提示词/ }).first();
    if (await addPrompt.isVisible().catch(() => false)) {
      await addPrompt.click();
      await page.waitForTimeout(500);
      await page.keyboard.press("Escape").catch(() => {});
    }

    // 内容生成
    const genRes = await request.post(
      `${NODE_BASE}/api/social/campaigns/${campaignId}/content-prompts/${promptId}/generate-now`,
    );
    expect([200, 201].includes(genRes.status())).toBeTruthy();
    const genBody = await genRes.json();
    const gcId = String(genBody.id || "");
    expect(gcId).toBeTruthy();

    const gcDone = await waitSocialGeneratedCompleted(
      request,
      campaignId,
      gcId,
      DEFAULT_JOB_TIMEOUT_MS,
    );
    expect(
      Boolean(String(gcDone.title || "").trim() && String(gcDone.title) !== "生成中…") ||
        Boolean(String(gcDone.textContent || "").trim()),
    ).toBe(true);

    await page.reload({ waitUntil: "domcontentloaded" });
    const approved = page.getByRole("button", { name: /已审核|已通过/ }).first();
    if (await approved.isVisible().catch(() => false)) await approved.click();
    const reject = page.getByRole("button", { name: /不发布/ }).first();
    if (await reject.isVisible().catch(() => false)) await reject.click();

    const delCampaign = page.locator('[title="删除活动"]').first();
    if (await delCampaign.isVisible().catch(() => false)) {
      await delCampaign.click();
      const confirmDel = page.getByRole("button", { name: /确认删除|删除/ }).last();
      if (await confirmDel.isVisible().catch(() => false)) await confirmDel.click();
    } else {
      await request.delete(`${NODE_BASE}/api/social/campaigns/${campaignId}`);
    }

    await dismissOverlays(page);
    await clickSidebarNav(page, { expand: "社媒营销", click: "营销策略", url: /\/social\/strategies/ });
    await assertPageHealthy(page, "social-strategies", { landmark: /营销策略|新建策略/ });

    const newStrategy = page.getByRole("button", { name: /新建策略|创建第一个策略/ }).first();
    if (await newStrategy.isVisible().catch(() => false)) {
      await newStrategy.click();
      const title = page.locator("input").filter({ hasNot: page.locator("[type=hidden]") }).first();
      if (await title.isVisible().catch(() => false)) {
        await title.fill(`E2E策略-${Date.now()}`);
        const save = page.getByRole("button", { name: /保存|创建|确认/ }).last();
        if (await save.isVisible().catch(() => false) && (await save.isEnabled().catch(() => false))) {
          await save.click();
        }
      } else {
        await page.keyboard.press("Escape");
      }
      await page.waitForTimeout(500);
      await dismissOverlays(page);
    }

    await clickSidebarNav(page, { expand: "社媒营销", click: "集成配置", url: /\/social\/integrations/ });
    await page.waitForTimeout(800);
    await assertPageHealthy(page, "social-integrations", { landmark: /集成|浏览器集成|API 集成/ });
    const refresh = page.getByRole("button", { name: /全部刷新/ }).first();
    if (await refresh.isVisible().catch(() => false)) await refresh.click();
    await page.getByText("浏览器集成", { exact: true }).first().click().catch(() => {});
    await page.getByText("API 集成", { exact: true }).first().click().catch(() => {});
    await assertPageHealthy(page, "social-integrations-tabs");

    expect(pageErrors.filter((m) => /Unhandled|Cannot read properties/i.test(m)).length).toBe(0);
  });
});
