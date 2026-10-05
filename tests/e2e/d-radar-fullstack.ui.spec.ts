import { expect, test } from "@playwright/test";
import {
  waitCandidateEnrich,
  waitDiscoveryCompleted,
  waitDossierReady,
  waitOutreachContactSearch,
  waitOutreachPackReady,
} from "./helpers/api-jobs";
import { NODE_BASE, seedClientLogin } from "./helpers/auth";
import { clickSidebarNav, dismissOverlays } from "./helpers/nav";
import { assertPageHealthy, trackPageErrors } from "./helpers/page-health";
import { DEFAULT_JOB_TIMEOUT_MS } from "./helpers/wait";

test.describe("radar fullstack UI", () => {
  test.beforeAll(async ({ request }) => {
    await seedClientLogin(request, { userId: "pw-radar-fs", name: "Radar FS User" });
  });

  test("工作台 / 候选池 / 外联库", async ({ page, request }) => {
    const pageErrors = trackPageErrors(page);
    test.setTimeout(DEFAULT_JOB_TIMEOUT_MS * 4);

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
      await waitDiscoveryCompleted(request, DEFAULT_JOB_TIMEOUT_MS);
      const list = await request.get(`${NODE_BASE}/api/radar/candidates?limit=20`);
      expect(list.ok()).toBeTruthy();
      const body = await list.json();
      expect(Array.isArray(body?.candidates)).toBe(true);
    } else {
      throw new Error("未找到「手动发现」按钮，无法验收 discovery");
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
      // 无候选时用 API 触发一次发现，仍以 API 终态验收
      await request.post(`${NODE_BASE}/api/radar/workspace/discovery/run`, { data: {} });
      await waitDiscoveryCompleted(request, DEFAULT_JOB_TIMEOUT_MS);
      list = await request.get(`${NODE_BASE}/api/radar/candidates?limit=5`);
      body = list.ok() ? await list.json() : {};
      candidates = body?.candidates || [];
    }

    if (!candidates[0]?.id) {
      throw new Error("候选池为空，无法验收 enrich / 跟进");
    }

    const candidateId = String(candidates[0].id);
    const name = String(candidates[0].companyName || candidates[0].company_name || "");
    if (name) {
      await page.getByText(name, { exact: false }).first().click();
      await assertPageHealthy(page, "radar-candidate-detail", { landmark: /候选|活跃度|Tier|情报/ });

      const tierB = page.getByRole("button", { name: /改为 Tier B|Tier B|标记B/ }).first();
      if (await tierB.isVisible().catch(() => false)) await tierB.click();

      const enrichBtn = page.getByRole("button", { name: /获取情报|补充情报|重新获取情报/ }).first();
      if (await enrichBtn.isVisible().catch(() => false)) {
        await enrichBtn.click();
      } else {
        const enrichRes = await request.post(`${NODE_BASE}/api/radar/candidates/${candidateId}/enrich`);
        expect([200, 201].includes(enrichRes.status())).toBeTruthy();
      }
      await waitCandidateEnrich(request, candidateId, DEFAULT_JOB_TIMEOUT_MS);

      const follow = page.getByRole("button", { name: /跟进/ }).first();
      if (await follow.isVisible().catch(() => false)) {
        await follow.click();
        const ok = page.getByRole("button", { name: /确认跟进/ });
        if (await ok.isVisible().catch(() => false)) await ok.click();
      } else {
        await request.post(`${NODE_BASE}/api/radar/candidates/${candidateId}/review`, {
          data: { status: "candidate" },
        });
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
    const companies = pBody?.companies || pBody?.items || [];
    if (!companies[0]?.id) {
      throw new Error("外联库为空，无法验收 contacts / dossier / pack");
    }

    const companyId = String(companies[0].id);
    const companyName = String(companies[0].name || "");
    if (companyName) {
      await page.getByText(companyName, { exact: false }).first().click();
      await assertPageHealthy(page, "radar-prospect-detail");

      const sheet = page.getByRole("dialog").first();
      await expect(sheet).toBeVisible({ timeout: 10_000 });

      const contactsTab = sheet.getByRole("tab", { name: /联系人/ }).or(sheet.getByText("联系人", { exact: true })).first();
      if (await contactsTab.isVisible().catch(() => false)) await contactsTab.click({ force: true });

      const findContacts = sheet.getByRole("button", { name: /寻找联系人|立即寻找联系人/ }).first();
      if (await findContacts.isVisible().catch(() => false)) {
        await findContacts.click({ force: true });
      } else {
        await request.post(`${NODE_BASE}/api/outreach/prospect-companies/${companyId}/enrich`, {
          data: { overwriteExisting: false },
        });
      }
      await waitOutreachContactSearch(request, companyId, DEFAULT_JOB_TIMEOUT_MS);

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
        } else {
          await request.post(`${NODE_BASE}/api/outreach/prospect-companies/${companyId}/dossier/generate`);
        }
        await waitDossierReady(request, companyId, DEFAULT_JOB_TIMEOUT_MS);
      }

      const packTab = sheet.getByRole("tab", { name: /外联方案/ }).or(sheet.getByText("外联方案", { exact: true })).first();
      if (await packTab.isVisible().catch(() => false)) {
        await packTab.click({ force: true });
        const genP = sheet.getByRole("button", { name: /生成外联方案|重新生成/ }).first();
        if (await genP.isVisible().catch(() => false)) {
          await genP.click({ force: true });
        } else {
          await request.post(`${NODE_BASE}/api/outreach/prospect-companies/${companyId}/outreach-pack/generate`);
        }
        await waitOutreachPackReady(request, companyId, DEFAULT_JOB_TIMEOUT_MS);
      }
    }

    expect(pageErrors.filter((m) => /Unhandled|Cannot read properties/i.test(m)).length).toBe(0);
  });
});
