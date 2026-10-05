import { expect, test } from "@playwright/test";
import {
  evidenceItemOk,
  waitCompanyProfileIdle,
  waitEvidenceReady,
  waitKbDocReady,
} from "./helpers/api-jobs";
import { NODE_BASE, seedClientLogin } from "./helpers/auth";
import { kbFixtureFiles } from "./helpers/fixtures";
import { clickSidebarNav, dismissOverlays } from "./helpers/nav";
import { assertPageHealthy, trackPageErrors } from "./helpers/page-health";
import { DEFAULT_JOB_TIMEOUT_MS } from "./helpers/wait";

test.describe("knowledge fullstack UI", () => {
  test.beforeAll(async ({ request }) => {
    await seedClientLogin(request, { userId: "pw-kb-fs", name: "KB FS User" });
  });

  test("资料库 / 证据库 / 企业档案", async ({ page, request }) => {
    const pageErrors = trackPageErrors(page);
    test.setTimeout(DEFAULT_JOB_TIMEOUT_MS * 3);

    await page.goto("/customer/knowledge/assets", { waitUntil: "domcontentloaded" });
    await assertPageHealthy(page, "kb-assets", { landmark: /资料库/ });

    const files = kbFixtureFiles();
    expect(files.length).toBeGreaterThan(0);

    // 始终上传至少 1 个 fixture，保证本用例可验收 parse
    const uploadBtn = page.getByRole("button", { name: "上传资料" }).first();
    await expect(uploadBtn).toBeVisible();
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles(files.slice(0, 2));
    // 多文件上传会自动打开「文件组进度」全屏弹窗，需先关闭以免挡住后续点击
    await dismissOverlays(page);

    let documentId = "";
    await expect
      .poll(
        async () => {
          const docs = await request.get(`${NODE_BASE}/api/kb/documents?limit=50`);
          if (!docs.ok()) return "";
          const body = await docs.json();
          const list = (body?.documents || body?.items || (Array.isArray(body) ? body : [])) as Array<{
            id?: string;
            status?: string;
            parseStatus?: string;
          }>;
          const row = list.find((d) =>
            ["queued", "processing", "ready", "failed"].includes(String(d.parseStatus || d.status || "")),
          );
          documentId = String(row?.id || list[0]?.id || "");
          return documentId;
        },
        { timeout: 60_000 },
      )
      .not.toBe("");

    expect(documentId).toBeTruthy();
    await waitKbDocReady(request, documentId, DEFAULT_JOB_TIMEOUT_MS);

    const detail = await request.get(
      `${NODE_BASE}/api/kb/documents/detail?id=${encodeURIComponent(documentId)}`,
    );
    expect(detail.ok()).toBeTruthy();
    const detailBody = await detail.json();
    expect(String(detailBody.status)).toBe("ready");

    // 触发 evidence 并等到有数据
    const extract = await request.post(`${NODE_BASE}/api/kb/evidence/extract`, {
      data: { document_id: documentId },
    });
    expect([200, 201].includes(extract.status())).toBeTruthy();
    const evidence = await waitEvidenceReady(request, {
      documentId,
      timeoutMs: DEFAULT_JOB_TIMEOUT_MS,
    });
    const items = (evidence.items as Record<string, unknown>[]) || [];
    expect(items.some(evidenceItemOk)).toBe(true);

    await dismissOverlays(page);
    const card = page.locator("main button").filter({ hasText: /vertax-demo/i }).first();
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

    const gen = page.getByRole("button", { name: /生成企业档案|更新企业档案/ }).first();
    if (await gen.isVisible().catch(() => false)) {
      await gen.click();
      const confirm = page.getByRole("button", { name: /确认/ }).first();
      if (await confirm.isVisible().catch(() => false)) await confirm.click();
    } else {
      const update = await request.post(`${NODE_BASE}/api/company-profile/update`, { data: {} });
      expect([200, 201, 202].includes(update.status())).toBeTruthy();
    }
    const profile = await waitCompanyProfileIdle(request, DEFAULT_JOB_TIMEOUT_MS);
    expect(profile.content || profile.current).toBeTruthy();

    expect(pageErrors.filter((m) => /Unhandled|Cannot read properties/i.test(m)).length).toBe(0);
  });
});
