import { expect, test } from "@playwright/test";
import { seedClientLogin } from "./helpers/auth";
import { clickSidebarNav, dismissOverlays } from "./helpers/nav";
import { assertPageHealthy, trackPageErrors } from "./helpers/page-health";

const NAV_FLOW: Array<{
  expand?: string;
  click: string;
  url: RegExp;
  landmark: RegExp;
}> = [
  { click: "决策中心", url: /\/customer\/home/, landmark: /决策中心|经营简报|董事长|出海/ },
  { expand: "获客雷达", click: "工作台", url: /\/customer\/radar\/?$/, landmark: /获客雷达工作台|最近发现|最近任务/ },
  { expand: "获客雷达", click: "候选池", url: /\/customer\/radar\/candidates/, landmark: /候选池/ },
  { expand: "获客雷达", click: "外联库", url: /\/customer\/radar\/prospects/, landmark: /外联库/ },
  { expand: "社媒营销", click: "营销日历", url: /\/customer\/social\/calendar/, landmark: /营销日历/ },
  { expand: "社媒营销", click: "营销活动", url: /\/customer\/social\/campaigns/, landmark: /营销活动|创建活动/ },
  { expand: "社媒营销", click: "营销策略", url: /\/customer\/social\/strategies/, landmark: /营销策略|新建策略/ },
  { expand: "社媒营销", click: "集成配置", url: /\/customer\/social\/integrations/, landmark: /集成|浏览器集成|API 集成/ },
  { expand: "内容增长", click: "主题集群", url: /\/customer\/growth\/topics/, landmark: /主题集群/ },
  { expand: "内容增长", click: "内容规划", url: /\/customer\/growth\/plans/, landmark: /内容规划|生成规划/ },
  { expand: "内容增长", click: "内容库", url: /\/customer\/growth\/contents/, landmark: /内容库|新建内容/ },
  { expand: "企业知识", click: "资料库", url: /\/customer\/knowledge\/assets/, landmark: /资料库/ },
  { expand: "企业知识", click: "证据库", url: /\/customer\/knowledge\/evidence/, landmark: /证据库/ },
  { expand: "企业知识", click: "企业档案", url: /\/customer\/knowledge\/company/, landmark: /企业档案|生成企业档案/ },
];

test.describe("shell fullstack UI", () => {
  test.beforeAll(async ({ request }) => {
    await seedClientLogin(request, { userId: "pw-shell", name: "Shell UI User" });
  });

  test("sidebar clicks every page + license + notifications", async ({ page }) => {
    const pageErrors = trackPageErrors(page);
    await page.goto("/customer/home", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/登录授权|打开浏览器完成登录/).first()).toHaveCount(0, {
      timeout: 12_000,
    });

    for (const step of NAV_FLOW) {
      await clickSidebarNav(page, { expand: step.expand, click: step.click, url: step.url });
      await assertPageHealthy(page, `nav-${step.click}`, { landmark: step.landmark });
    }

    await dismissOverlays(page);
    await page.locator("aside").getByRole("button", { name: /查看授权信息|已授权/ }).first().click();
    await expect(page).toHaveURL(/\/customer\/license/, { timeout: 15_000 });
    await assertPageHealthy(page, "license-from-sidebar", {
      landmark: /授权管理|授权|粘贴|VERTAX/,
    });

    await page.getByRole("button", { name: /通知/ }).first().click();
    await expect(page.getByText(/通知|暂无通知/).first()).toBeVisible({ timeout: 10_000 });
    await assertPageHealthy(page, "notifications-open", { landmark: /通知|暂无通知/ });
    const markAll = page.getByRole("button", { name: /全部已读/ });
    if (await markAll.isVisible().catch(() => false)) await markAll.click();
    const detail = page.getByText("查看详情").first();
    if (await detail.isVisible().catch(() => false)) {
      await detail.click();
      await page.waitForTimeout(500);
    }

    expect(pageErrors.filter((m) => /Unhandled|Cannot read properties/i.test(m)).length).toBe(0);
  });
});
