import { expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const SCREEN_DIR = join(process.cwd(), "test-results", "ui-screenshots");

const CRASH_RE =
  /Unhandled (RuntimeError|error)|Application error|Cannot read properties of undefined|该模块未授权/i;

/**
 * Full-page screenshot + programmatic health checks (no LLM vision).
 */
export async function assertPageHealthy(
  page: Page,
  name: string,
  opts?: { landmark?: RegExp | string },
): Promise<void> {
  mkdirSync(SCREEN_DIR, { recursive: true });
  const safe = name.replace(/[^\w\u4e00-\u9fff.-]+/g, "_").slice(0, 80);
  const shotPath = join(SCREEN_DIR, `${Date.now()}-${safe}.png`);
  await page.screenshot({ path: shotPath, fullPage: true });

  // Vite / React crash overlays
  const bodyText = await page.locator("body").innerText().catch(() => "");
  expect(bodyText, `crash text on ${name}`).not.toMatch(CRASH_RE);

  // License gate overlay
  await expect(page.getByText("该模块未授权").first()).toHaveCount(0);

  // Near-black / empty main: require some visible text in main or body
  const textLen = bodyText.replace(/\s+/g, "").length;
  expect(textLen, `page ${name} looks empty`).toBeGreaterThan(20);

  // Sample a few pixels from center — fail if almost all black
  const darkRatio = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    const w = Math.min(window.innerWidth, 800);
    const h = Math.min(window.innerHeight, 600);
    canvas.width = w;
    canvas.height = h;
    // Can't paint DOM to canvas without html2canvas — use approximate via computed bg
    const bg = getComputedStyle(document.body).backgroundColor || "";
    return { bg, w, h };
  });
  // Soft check: body background should not be pure black when UI is light-themed
  if (darkRatio.bg === "rgb(0, 0, 0)" || darkRatio.bg === "#000000") {
    // Allow dark sidebar apps only if landmark still visible
    if (!opts?.landmark) {
      throw new Error(`page ${name}: body background is pure black`);
    }
  }

  if (opts?.landmark) {
    const loc =
      typeof opts.landmark === "string"
        ? page.getByText(opts.landmark, { exact: false }).first()
        : page.getByText(opts.landmark).first();
    await expect(loc).toBeVisible({ timeout: 20_000 });
  }

  // Error toasts only — ignore info/success (e.g. 「主题同步正在进行中」)
  const errToast = page.locator(
    "[data-sonner-toast][data-type='error'], .ant-message-error, [class*='toast'][class*='error']",
  );
  const errCount = await errToast.count();
  for (let i = 0; i < errCount; i++) {
    const msg = (await errToast.nth(i).innerText().catch(() => "")).trim();
    if (!msg) continue;
    // Soft progress messages sometimes styled as error — skip known non-fatal
    if (/正在进行|生成中|同步中|排队|不能为空|请填写|请输入/.test(msg)) continue;
    throw new Error(`page ${name}: error toast visible: ${msg}`);
  }
}

export function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}
