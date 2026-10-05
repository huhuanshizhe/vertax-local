import { expect, test } from "@playwright/test";
import { topicClusterHasContent, waitGrowthTopicsSynced } from "./helpers/api-jobs";
import { NODE_BASE, seedClientLogin } from "./helpers/auth";
import { clickSidebarNav } from "./helpers/nav";
import { assertPageHealthy, trackPageErrors } from "./helpers/page-health";
import { DEFAULT_JOB_TIMEOUT_MS } from "./helpers/wait";

test.describe("growth fullstack UI", () => {
  test.beforeAll(async ({ request }) => {
    await seedClientLogin(request, { userId: "pw-growth-fs", name: "Growth FS User" });
  });

  test("主题集群 / 内容规划 / 内容库", async ({ page, request }) => {
    const pageErrors = trackPageErrors(page);
    test.setTimeout(DEFAULT_JOB_TIMEOUT_MS * 2);

    await page.goto("/customer/growth/topics", { waitUntil: "domcontentloaded" });
    await assertPageHealthy(page, "growth-topics", { landmark: /主题集群/ });

    const beforeRes = await request.get(`${NODE_BASE}/api/growth/topics`);
    const beforeBody = beforeRes.ok() ? await beforeRes.json() : {};
    const beforeSync = beforeBody?.content?.lastSyncedAt ?? null;

    const regen = page.getByRole("button", { name: /重新生成|生成主题/ }).first();
    if (await regen.isVisible().catch(() => false)) {
      await regen.click();
      const confirm = page.getByRole("button", { name: /确认重新生成|确认/ }).first();
      if (await confirm.isVisible().catch(() => false)) await confirm.click();
    } else {
      const sync = await request.post(`${NODE_BASE}/api/growth/topics/sync-from-knowledge`, {
        data: { force: true },
      });
      expect([200, 201].includes(sync.status())).toBeTruthy();
    }

    const synced = await waitGrowthTopicsSynced(request, beforeSync, DEFAULT_JOB_TIMEOUT_MS);
    expect(topicClusterHasContent(synced.content)).toBe(true);
    await assertPageHealthy(page, "growth-topics-after-regen", { landmark: /主题集群/ });

    await clickSidebarNav(page, {
      expand: "内容增长",
      click: "内容规划",
      url: /\/growth\/plans/,
      href: "/customer/growth/plans",
    });
    await assertPageHealthy(page, "growth-plans", { landmark: /内容规划|生成规划/ });

    const genPlan = page.getByRole("button", { name: "生成规划" }).first();
    if (await genPlan.isVisible().catch(() => false) && (await genPlan.isEnabled().catch(() => false))) {
      await genPlan.click();
      const start = page.getByRole("button", { name: /开始生成|确认生成/ }).last();
      if (await start.isVisible().catch(() => false) && (await start.isEnabled().catch(() => false))) {
        await start.click();
        await page.getByText("AI正在生成规划").waitFor({ state: "hidden", timeout: DEFAULT_JOB_TIMEOUT_MS });
      } else {
        await page.keyboard.press("Escape");
      }
      await assertPageHealthy(page, "growth-plans-after-gen");
    }

    const editPlan = page.getByRole("button", { name: /编辑|打开/ }).first();
    const planCard = page.locator("main").getByText(/规划|persona|关键词/i).first();
    if (await editPlan.isVisible().catch(() => false)) {
      await editPlan.click();
    } else if (await planCard.isVisible().catch(() => false)) {
      await planCard.click();
    }
    const saveReady = page.getByRole("button", { name: /保存并提交就绪/ }).first();
    if (await saveReady.isVisible().catch(() => false) && (await saveReady.isEnabled().catch(() => false))) {
      await saveReady.click();
      await page.waitForTimeout(800);
    } else {
      await page.keyboard.press("Escape").catch(() => {});
    }

    await clickSidebarNav(page, {
      expand: "内容增长",
      click: "内容库",
      url: /\/growth\/contents/,
      href: "/customer/growth/contents",
    });
    await assertPageHealthy(page, "growth-contents", { landmark: /内容库|新建内容/ });

    const create = page.getByRole("button", { name: "新建内容" }).first();
    if (await create.isVisible().catch(() => false)) {
      await create.click();
      const planTrigger = page.getByRole("combobox").first();
      if (await planTrigger.isVisible().catch(() => false) && (await planTrigger.isEnabled().catch(() => false))) {
        await planTrigger.click();
        const option = page.getByRole("option").first();
        if (await option.isVisible().catch(() => false)) await option.click();
      }
      const startCreate = page.getByRole("button", { name: /开始创作/ }).last();
      if (
        (await startCreate.isVisible().catch(() => false)) &&
        (await startCreate.isEnabled().catch(() => false))
      ) {
        await startCreate.click();
        await page.getByText(/AI正在生成内容/).waitFor({ state: "hidden", timeout: DEFAULT_JOB_TIMEOUT_MS });
      } else {
        await page.getByRole("button", { name: "取消" }).click().catch(() => page.keyboard.press("Escape"));
      }
    }

    const preview = page.getByRole("button", { name: "预览" }).first();
    if (await preview.isVisible().catch(() => false)) {
      await preview.click();
      await page.waitForTimeout(500);
      await assertPageHealthy(page, "growth-preview");
    }

    expect(pageErrors.filter((m) => /Unhandled|Cannot read properties/i.test(m)).length).toBe(0);
  });
});
