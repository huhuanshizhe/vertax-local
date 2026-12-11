/**
 * 剪贴板共用工具：文本走浏览器 Clipboard API；图片/视频等文件走桌面桥（Tauri）。
 */

function fallbackCopyText(text: string): void {
  const el = document.createElement("textarea");
  el.value = text;
  el.setAttribute("readonly", "");
  el.style.position = "fixed";
  el.style.left = "-9999px";
  document.body.appendChild(el);
  el.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(el);
  if (!ok) {
    throw new Error("复制失败");
  }
}

/** 复制纯文本到系统剪贴板。空字符串会抛错。 */
export async function copyTextToClipboard(text: string): Promise<void> {
  const value = String(text ?? "");
  if (!value) {
    throw new Error("没有可复制的内容");
  }
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // fall through to execCommand
    }
  }
  fallbackCopyText(value);
}

/**
 * 复制本地/远程文件到剪贴板（Windows 文件列表）。
 * 需桌面环境 `window.vertaxDesktop.copyFileToClipboard`。
 */
export async function copyFileToClipboard(
  sourceUrl: string,
  fileName?: string,
): Promise<void> {
  const url = String(sourceUrl ?? "").trim();
  if (!url) {
    throw new Error("没有可复制的文件");
  }
  const desktop = typeof window !== "undefined" ? window.vertaxDesktop : undefined;
  if (!desktop?.copyFileToClipboard) {
    throw new Error("当前环境不支持复制文件到剪贴板");
  }
  const result = await desktop.copyFileToClipboard({
    sourceUrl: url,
    fileName: fileName?.trim() || undefined,
  });
  if (!result?.ok) {
    throw new Error((result?.error || "").trim() || "复制文件失败");
  }
}
