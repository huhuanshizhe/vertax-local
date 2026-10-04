import { expect, test } from "@playwright/test";
import { NODE_BASE, seedClientLogin } from "./helpers/auth";
import { kbFixtureFiles } from "./helpers/fixtures";
import { clickSidebarNav, dismissOverlays } from "./helpers/nav";
import { assertPageHealthy, trackPageErrors } from "./helpers/page-health";
import { DEFAULT_JOB_TIMEOUT_MS, waitUntil } from "./helpers/wait";

test.describe("knowledge fullstack UI", () => {
  test.beforeAll(async ({ request }) => {
    await seedClientLogin(request, { userId: "pw-kb-fs", name: "KB FS User" });
  });

  test("资料库 / 证据库 / 企业档案", async ({ page, request }) => {
    const pageErrors = trackPageErrors(page);
    test.setTimeout(DEFAULT_JOB_TIMEOUT_MS + 120_000);

    await page.goto("/customer/knowledge/assets", { waitUntil: "domcontentloaded" });
    await assertPageHealthy(page, "kb-assets", { landmark: /资料库/ });

    const groups = await request.get(`${NODE_BASE}/api/kb/groups`);
    const groupsBody = groups.ok() ? await groups.json() : {};
    const groupList = groupsBody?.groups || groupsBody?.items || (Array.isArray(groupsBody) ? groupsBody : []);
    const hasGroups = Array.isArray(groupList) && groupList.length > 0;

    if (!hasGroups) {
      const files = kbFixtureFiles();
      expect(files.length).toBeGreaterThan(0);
      const uploadBtn = page.getByRole("button", { name: "上传资料" }).first();
      await expect(uploadBtn).toBeVisible();
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles(files.slice(0, 3));
      await waitUntil(
        async () => {
          const docs = await request.get(`${NODE_BASE}/api/kb/documents?limit=20`);
          if (!docs.ok()) return false;
          const body = await docs.json();
          const list = body?.documents || body?.items || [];
          return Array.isArray(list) && list.some((d: { parseStatus?: string; status?: string }) =>
            ["ready", "failed"].includes(String(d.parseStatus || d.status || "")),
          );
        },
        { label: "kb parse terminal", timeoutMs: DEFAULT_JOB_TIMEOUT_MS },
      );
    }

    // Open first group/card if present — then close dialog before sidebar nav
    const card = page.locator("main").getByText(/vertax|demo|组|文件夹|网站/i).first();
    if (await card.isVisible().catch(() => false)) {
      await card.click();
      await page.waitForTimeout(600);
      await assertPageHealthy(page, "kb-group-open");
      await dismissOverlays(page);
    }

    await expect(page.getByRole("button", { name: "网站智采" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "上传文件夹" }).first()).toBeVisible();

    await dismissOverlays(page);
    await clickSidebarNav(page, {
      expand: "企业知识",
      click: "证据库",
      url: /\/knowledge\/evidence/,
      href: "/customer/knowledge/evidence",
    });
    await assertPageHealthy(page, "kb-evidence", { landmark: /证据库/ });
    const search = page.getByPlaceholder(/搜索证据/);
    if (await search.isVisible().catch(() => false)) {
      await search.fill("Vertax");
      await page.waitForTimeout(500);
    }

    await clickSidebarNav(page, {
      expand: "企业知识",
      click: "企业档案",
      url: /\/knowledge\/company/,
      href: "/customer/knowledge/company",
    });
    await assertPageHealthy(page, "kb-company", { landmark: /企业档案|生成企业档案|更新企业档案/ });

    const profileRes = await request.get(`${NODE_BASE}/api/company-profile/current`);
    const profileBody = profileRes.ok() ? await profileRes.json() : null;
    if (profileBody && (profileBody.companyName || profileBody.profile || profileBody.id)) {
      const setCurrent = page.getByRole("button", { name: /设为当前版本/ });
      if (await setCurrent.isVisible().catch(() => false)) {
        await setCurrent.click();
        await page.waitForTimeout(500);
      }
    } else {
      const gen = page.getByRole("button", { name: /生成企业档案|更新企业档案/ }).first();
      if (await gen.isVisible().catch(() => false)) {
        await gen.click();
        const confirm = page.getByRole("button", { name: /确认/ }).first();
        if (await confirm.isVisible().catch(() => false)) await confirm.click();
        await waitUntil(
          async () => {
            const cur = await request.get(`${NODE_BASE}/api/company-profile/current`);
            if (!cur.ok()) return false;
            const j = await cur.json();
            return Boolean(j?.companyName || j?.profile || j?.id);
          },
          { label: "company profile ready", timeoutMs: DEFAULT_JOB_TIMEOUT_MS },
        );
      }
    }

    expect(pageErrors.filter((m) => /Unhandled|Cannot read properties/i.test(m)).length).toBe(0);
  });
});
