import { expect, test } from "@playwright/test";
import { NODE_BASE, seedClientLogin } from "./helpers/auth";
import { clickSidebarNav, dismissOverlays } from "./helpers/nav";
import { assertPageHealthy, trackPageErrors } from "./helpers/page-health";
import { DEFAULT_JOB_TIMEOUT_MS, waitUntil } from "./helpers/wait";

test.describe("radar fullstack UI", () => {
  test.beforeAll(async ({ request }) => {
    await seedClientLogin(request, { userId: "pw-radar-fs", name: "Radar FS User" });
  });

  test("工作台 / 候选池 / 外联库", async ({ page, request }) => {
    const pageErrors = trackPageErrors(page);
    test.setTimeout(DEFAULT_JOB_TIMEOUT_MS * 2);

    // Workspace
    await page.goto("/customer/radar", { waitUntil: "domcontentloaded" });
    await assertPageHealthy(page, "radar-workspace", { landmark: /获客雷达工作台|最近发现|最近任务/ });
    await expect(page.getByText("最近发现").first()).toBeVisible();
    await expect(page.getByText("最近任务").first()).toBeVisible();

    const pauseOrResume = page.getByRole("button", { name: /^(暂停|继续)$/ }).first();
    if (await pauseOrResume.isVisible().catch(() => false)) {
      const label = await pauseOrResume.innerText();
      await pauseOrResume.click();
      await page.waitForTimeout(800);
      // toggle back
      await page.getByRole("button", { name: label.includes("暂停") ? "继续" : "暂停" }).first().click().catch(() => {});
    }

    const intervalInput = page.locator('input[type="number"]').first();
    if (await intervalInput.isVisible().catch(() => false)) {
      await intervalInput.fill("45");
      const saveInterval = page.getByRole("button", { name: /保存间隔/ }).first();
      if (await saveInterval.isVisible().catch(() => false)) {
        await saveInterval.click();
        const confirm = page.getByRole("button", { name: "确认保存" });
        if (await confirm.isVisible().catch(() => false)) await confirm.click();
      }
    }

    const manual = page.getByRole("button", { name: "手动发现" }).first();
    if (await manual.isVisible().catch(() => false)) {
      await manual.click();
      await waitUntil(
        async () => {
          const ws = await request.get(`${NODE_BASE}/api/radar/workspace`);
          if (!ws.ok()) return false;
          const body = await ws.json();
          const run = body?.discovery?.latestRun || body?.recentDiscoveryRuns?.[0];
          const status = run?.status || body?.discovery?.status;
          return ["completed", "failed", "idle"].includes(String(status || "")) || Boolean(body?.discovery);
        },
        { label: "manual discovery settle", timeoutMs: DEFAULT_JOB_TIMEOUT_MS },
      );
    }

    const detailLink = page.getByText(/发现任务详情|查看详情|已完成|失败/).first();
    if (await detailLink.isVisible().catch(() => false)) {
      await detailLink.click();
      await page.waitForTimeout(500);
      await assertPageHealthy(page, "radar-discovery-detail");
      await dismissOverlays(page);
    }

    await dismissOverlays(page);
    await clickSidebarNav(page, {
      expand: "获客雷达",
      click: "候选池",
      url: /\/radar\/candidates/,
      href: "/customer/radar/candidates",
    });
    await assertPageHealthy(page, "radar-candidates", { landmark: /候选池/ });

    for (const chip of ["全部候选", "新发现", "待审查", "已跟进", "已排除"]) {
      const c = page.getByText(chip, { exact: true }).first();
      if (await c.isVisible().catch(() => false)) await c.click();
    }
    await page.getByText("全部候选", { exact: true }).first().click().catch(() => {});

    let list = await request.get(`${NODE_BASE}/api/radar/candidates?limit=5`);
    let body = list.ok() ? await list.json() : {};
    let candidates = body?.candidates || [];
    if (!candidates.length) {
      // seed via API so UI actions still real
      await request.post(`${NODE_BASE}/api/radar/candidates`).catch(() => null);
      list = await request.get(`${NODE_BASE}/api/radar/candidates?limit=5`);
      body = list.ok() ? await list.json() : {};
      candidates = body?.candidates || [];
    }

    if (candidates[0]?.companyName || candidates[0]?.company_name) {
      const name = String(candidates[0].companyName || candidates[0].company_name);
      await page.getByText(name, { exact: false }).first().click();
      await assertPageHealthy(page, "radar-candidate-detail", { landmark: /候选|活跃度|Tier|情报/ });

      const tierB = page.getByRole("button", { name: /改为 Tier B|Tier B|标记B/ }).first();
      if (await tierB.isVisible().catch(() => false)) await tierB.click();

      const follow = page.getByRole("button", { name: /跟进/ }).first();
      if (await follow.isVisible().catch(() => false)) {
        await follow.click();
        const ok = page.getByRole("button", { name: /确认跟进/ });
        if (await ok.isVisible().catch(() => false)) await ok.click();
      }
      await dismissOverlays(page);
    }

    await dismissOverlays(page);
    await clickSidebarNav(page, {
      expand: "获客雷达",
      click: "外联库",
      url: /\/radar\/prospects/,
      href: "/customer/radar/prospects",
    });
    await assertPageHealthy(page, "radar-prospects", { landmark: /外联库/ });

    const showExcluded = page.getByText(/显示已排除|已排除/).first();
    if (await showExcluded.isVisible().catch(() => false)) await showExcluded.click();

    const prospects = await request.get(`${NODE_BASE}/api/outreach/prospect-companies?limit=5`);
    const pBody = prospects.ok() ? await prospects.json() : {};
    const companies = pBody?.companies || [];
    if (companies[0]?.name) {
      await page.getByText(String(companies[0].name), { exact: false }).first().click();
      await assertPageHealthy(page, "radar-prospect-detail");

      const sheet = page.getByRole("dialog").first();
      await expect(sheet).toBeVisible({ timeout: 10_000 });

      const contactsTab = sheet.getByRole("tab", { name: /联系人/ }).or(sheet.getByText("联系人", { exact: true })).first();
      if (await contactsTab.isVisible().catch(() => false)) await contactsTab.click({ force: true });

      const findContacts = sheet.getByRole("button", { name: /寻找联系人|立即寻找联系人/ }).first();
      if (await findContacts.isVisible().catch(() => false)) {
        await findContacts.click({ force: true });
        await waitUntil(
          async () => {
            const still = await sheet.getByText(/联系人寻找中|AI 正在.*寻找联系人/).isVisible().catch(() => false);
            return !still;
          },
          { label: "contacts search", timeoutMs: DEFAULT_JOB_TIMEOUT_MS },
        );
      }

      const addContact = sheet.getByRole("button", { name: "添加联系人" }).first();
      if (await addContact.isVisible().catch(() => false)) {
        await addContact.click({ force: true });
        await page.keyboard.press("Escape").catch(() => {});
      }

      const dossierTab = sheet.getByRole("tab", { name: /背调/ }).or(sheet.getByText("背调简报", { exact: true })).first();
      if (await dossierTab.isVisible().catch(() => false)) {
        await dossierTab.click({ force: true });
        const genD = sheet.getByRole("button", { name: /生成背调简报|立即生成背调简报/ }).first();
        if (await genD.isVisible().catch(() => false)) {
          await genD.click({ force: true });
          await waitUntil(
            async () => !(await sheet.getByText(/简报生成中|正在.*背调/).isVisible().catch(() => false)),
            { label: "dossier", timeoutMs: DEFAULT_JOB_TIMEOUT_MS },
          );
        }
      }

      const packTab = sheet.getByRole("tab", { name: /外联方案/ }).or(sheet.getByText("外联方案", { exact: true })).first();
      if (await packTab.isVisible().catch(() => false)) {
        await packTab.click({ force: true });
        const genP = sheet.getByRole("button", { name: /生成外联方案|重新生成/ }).first();
        if (await genP.isVisible().catch(() => false)) {
          await genP.click({ force: true });
          await waitUntil(
            async () => !(await sheet.getByText(/外联生成中|正在.*外联方案/).isVisible().catch(() => false)),
            { label: "outreach pack", timeoutMs: DEFAULT_JOB_TIMEOUT_MS },
          );
        }
      }
    }

    expect(pageErrors.filter((m) => /Unhandled|Cannot read properties/i.test(m)).length).toBe(0);
  });
});
