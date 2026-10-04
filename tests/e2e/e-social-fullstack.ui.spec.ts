import { expect, test } from "@playwright/test";
import { seedClientLogin } from "./helpers/auth";
import { clickSidebarNav, dismissOverlays } from "./helpers/nav";
import { assertPageHealthy, trackPageErrors } from "./helpers/page-health";
import { DEFAULT_JOB_TIMEOUT_MS, waitUntil } from "./helpers/wait";

test.describe("social fullstack UI", () => {
  test.beforeAll(async ({ request }) => {
    await seedClientLogin(request, { userId: "pw-social-fs", name: "Social FS User" });
  });

  test("日历 / 活动 / 策略 / 集成", async ({ page }) => {
    const pageErrors = trackPageErrors(page);
    test.setTimeout(DEFAULT_JOB_TIMEOUT_MS * 2);

    // Calendar views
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

    const create = page.getByRole("button", { name: "创建活动" }).first();
    let createdDetail = false;
    if (await create.isVisible().catch(() => false)) {
      await create.click();
      // Wizard: fill name if input exists
      const nameInput = page.getByPlaceholder(/活动|名称/).first();
      if (await nameInput.isVisible().catch(() => false)) {
        await nameInput.fill(`E2E活动-${Date.now()}`);
      }
      const cont = page.getByRole("button", { name: /继续|创建活动/ }).last();
      if (await cont.isVisible().catch(() => false)) {
        await cont.click();
        await page.waitForTimeout(1000);
        // may need second create click
        const create2 = page.getByRole("button", { name: /创建活动|确认创建/ }).last();
        if (await create2.isVisible().catch(() => false)) await create2.click();
      }
      await page.waitForURL(/\/social\/campaigns\/[^/]+/, { timeout: 60_000 }).catch(() => {});
      if (/\/social\/campaigns\/[^/]+/.test(page.url())) {
        createdDetail = true;
        await assertPageHealthy(page, "social-campaign-detail", { landmark: /活动详情|内容提示词|生成内容/ });

        const addPrompt = page.getByRole("button", { name: /添加提示词/ }).first();
        if (await addPrompt.isVisible().catch(() => false)) {
          await addPrompt.click();
          await page.waitForTimeout(500);
        }

        const genNow = page.getByRole("button", { name: "立即生成" }).first();
        if (await genNow.isVisible().catch(() => false)) {
          await genNow.click();
          await waitUntil(
            async () => {
              const busy = await page.getByText(/生成中|内容生成中/).first().isVisible().catch(() => false);
              return !busy;
            },
            { label: "generate content", timeoutMs: DEFAULT_JOB_TIMEOUT_MS },
          );
        }

        const approved = page.getByRole("button", { name: /已审核|已通过/ }).first();
        if (await approved.isVisible().catch(() => false)) await approved.click();
        const reject = page.getByRole("button", { name: /不发布/ }).first();
        if (await reject.isVisible().catch(() => false)) await reject.click();

        const delCampaign = page.locator('[title="删除活动"]').first();
        if (await delCampaign.isVisible().catch(() => false)) {
          await delCampaign.click();
          const confirmDel = page.getByRole("button", { name: /确认删除|删除/ }).last();
          if (await confirmDel.isVisible().catch(() => false)) await confirmDel.click();
        }
      }
    }

    if (!createdDetail) {
      // open first existing campaign card
      const card = page.locator("a[href*='/customer/social/campaigns/']").first();
      if (await card.isVisible().catch(() => false)) {
        await card.click();
        await assertPageHealthy(page, "social-campaign-existing");
      }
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
    // Clear leftover toasts from strategy form validation before health check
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
