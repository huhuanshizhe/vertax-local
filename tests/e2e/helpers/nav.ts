import { expect, type Page } from "@playwright/test";

/** Knowledge 资料库：上传后自动打开的进度弹窗（无 radix data-state） */
async function dismissKnowledgeFixedModals(page: Page): Promise<boolean> {
  const modal = page.locator("div.fixed.inset-0.z-50").filter({
    has: page.getByRole("heading", {
      name: /文件组进度|文件夹组进度|网站智采|组内详情/,
    }),
  });
  if ((await modal.count().catch(() => 0)) === 0) return false;

  const root = modal.first();
  const labeledClose = root.getByRole("button", { name: /关闭/i });
  if ((await labeledClose.count().catch(() => 0)) > 0) {
    await labeledClose.first().click({ force: true }).catch(() => {});
  } else {
    const headerClose = root.locator("div.border-b").locator("button").last();
    if ((await headerClose.count().catch(() => 0)) > 0) {
      await headerClose.click({ force: true }).catch(() => {});
    } else {
      await root
        .locator("button")
        .filter({ has: page.locator("svg") })
        .first()
        .click({ force: true })
        .catch(() => {});
    }
  }
  await page.keyboard.press("Escape").catch(() => {});
  await modal.first().waitFor({ state: "hidden", timeout: 3_000 }).catch(() => {});
  return true;
}

/** Dismiss modal / sheet overlays that intercept sidebar clicks. */
export async function dismissOverlays(page: Page): Promise<void> {
  for (let i = 0; i < 8; i++) {
    if (await dismissKnowledgeFixedModals(page)) {
      await page.waitForTimeout(200);
      continue;
    }

    const overlay = page.locator(
      "[data-slot='sheet-overlay'][data-state='open'], [data-slot='dialog-overlay'][data-state='open'], div.fixed.inset-0.z-50[data-state='open']",
    );
    const dialog = page.locator(
      "[role='dialog'][data-state='open'], [data-slot='sheet-content'][data-state='open'], [data-slot='dialog-content'][data-state='open']",
    );
    const openCount = (await overlay.count().catch(() => 0)) + (await dialog.count().catch(() => 0));
    if (openCount === 0) break;

    const closeBtn = page
      .getByRole("button", { name: /关闭|取消|再想想|^Close$/i })
      .or(
        page
          .locator("[data-slot='sheet-content'][data-state='open'] button, [role='dialog'][data-state='open'] button")
          .filter({ has: page.locator("svg.lucide-x, svg.size-4") })
          .first(),
      )
      .first();

    if ((await closeBtn.count().catch(() => 0)) > 0) {
      await closeBtn.click({ force: true }).catch(() => {});
    } else {
      const firstOverlay = overlay.first();
      if ((await firstOverlay.count().catch(() => 0)) > 0) {
        await firstOverlay.click({ force: true, position: { x: 8, y: 8 } }).catch(() => {});
      }
      await page.keyboard.press("Escape").catch(() => {});
    }

    await page.waitForTimeout(250);
  }

  await page
    .locator("[data-slot='sheet-overlay'][data-state='open'], [data-slot='dialog-overlay'][data-state='open']")
    .first()
    .waitFor({ state: "hidden", timeout: 5_000 })
    .catch(() => {});
}

function sidebarLink(aside: ReturnType<Page["locator"]>, label: string) {
  // Prefer exact text inside <a> — more reliable than role name substring matching
  return aside.locator("a").filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) }).first();
}

/**
 * Real sidebar navigation: expand parent via chevron, then click sub-link / leaf.
 * `href` is a hard fallback path when click does not change the URL (e.g. stuck sheet).
 */
export async function clickSidebarNav(
  page: Page,
  opts: { expand?: string; click: string; url?: RegExp; href?: string },
): Promise<void> {
  await dismissOverlays(page);
  const aside = page.locator("aside").first();
  await expect(aside).toBeVisible({ timeout: 15_000 });

  const childLink = sidebarLink(aside, opts.click);
  const childAttached = (await childLink.count().catch(() => 0)) > 0;

  if (opts.expand) {
    if (!childAttached) {
      const expandBtn = aside.getByRole("button", {
        name: new RegExp(`展开${opts.expand}子菜单|收起${opts.expand}子菜单`),
      });
      if ((await expandBtn.count().catch(() => 0)) > 0) {
        const label = await expandBtn.getAttribute("aria-label");
        if (label?.startsWith("展开")) await expandBtn.click({ force: true });
      } else {
        await aside.getByText(opts.expand, { exact: true }).first().click({ force: true }).catch(() => {});
      }
    } else {
      const expandOnly = aside.getByRole("button", { name: new RegExp(`展开${opts.expand}子菜单`) });
      if ((await expandOnly.count().catch(() => 0)) > 0) {
        await expandOnly.click({ force: true }).catch(() => {});
      }
    }
  }

  const link = sidebarLink(aside, opts.click);
  const linkHref =
    opts.href ||
    (await link.getAttribute("href").catch(() => null)) ||
    null;

  if ((await link.count().catch(() => 0)) > 0) {
    await link.click({ force: true });
  } else if (linkHref) {
    await page.goto(linkHref, { waitUntil: "domcontentloaded" });
  } else {
    await aside.getByText(opts.click, { exact: true }).first().click({ force: true });
  }

  if (opts.url) {
    const matched = await page
      .waitForURL(opts.url, { timeout: 6_000 })
      .then(() => true)
      .catch(() => false);
    if (!matched) {
      await dismissOverlays(page);
      const target =
        linkHref ||
        opts.href ||
        (await sidebarLink(aside, opts.click).getAttribute("href").catch(() => null));
      if (!target) {
        throw new Error(`sidebar nav failed: no href for「${opts.click}」, still at ${page.url()}`);
      }
      await page.goto(target, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(opts.url, { timeout: 15_000 });
    }
  }
  await dismissOverlays(page);
}
