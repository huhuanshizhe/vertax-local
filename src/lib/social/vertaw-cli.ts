import type { SocialConnectStatus } from "@/lib/social/python-client";
import { SOCIAL_PLATFORM_LABELS } from "@/lib/social/connect-status-cache";

export type VertawCliAction = "login" | "whoami" | "help" | "publish";

export type VertawCliResult = {
  ok: boolean;
  exit_code?: number | null;
  stdout?: string;
  stderr?: string;
  error?: string;
};

const PLATFORM_TO_VERTAW: Record<string, string> = {
  linkedin: "linkedin",
  x: "twitter",
  twitter: "twitter",
  facebook: "facebook",
  instagram: "instagram",
  youtube: "youtube",
  tiktok: "tiktok",
};

export function mapPlatformToVertawCli(platformId: string): string | null {
  const normalized = String(platformId || "").trim().toLowerCase();
  return PLATFORM_TO_VERTAW[normalized] || null;
}

function requireDesktop(): NonNullable<typeof window.vertaxDesktop> {
  const desktop = typeof window !== "undefined" ? window.vertaxDesktop : undefined;
  if (!desktop?.runVertawCli) {
    throw new Error("请在 Vertax 桌面客户端中使用浏览器集成");
  }
  return desktop;
}

export async function runVertawCli(
  platformId: string,
  action: VertawCliAction,
  cliArgs?: string[],
): Promise<VertawCliResult> {
  if (action !== "help") {
    const mapped = mapPlatformToVertawCli(platformId);
    if (!mapped) {
      throw new Error(`不支持的社媒平台: ${platformId}`);
    }
  }
  const desktop = requireDesktop();
  return desktop.runVertawCli(platformId || "", action, cliArgs);
}

/** 用 `vertaw-cli --help` 探测 CLI 是否可用（同会话内复用） */
let probeCache: Promise<VertawCliResult> | null = null;
let probeResult: VertawCliResult | null = null;

export function getVertawCliProbeResult(): VertawCliResult | null {
  return probeResult;
}

/** 客户端 UI 就绪后异步预热；可重复调用，只会真正探测一次（除非 force） */
export function warmupVertawCliProbe(): Promise<VertawCliResult> {
  return probeVertawCli();
}

export async function probeVertawCli(options?: { force?: boolean }): Promise<VertawCliResult> {
  if (!options?.force && probeCache) return probeCache;
  probeCache = (async () => {
    try {
      const result = await runVertawCli("", "help");
      probeResult = result;
      return result;
    } catch (err) {
      const result: VertawCliResult = {
        ok: false,
        error: err instanceof Error ? err.message : "无法检测 vertaw-cli",
      };
      probeResult = result;
      return result;
    }
  })();
  return probeCache;
}

export function vertawCliProbeBannerMessage(probe: VertawCliResult): string | null {
  if (probe.ok) return null;
  return (
    probe.error ||
    probe.stderr ||
    probe.stdout ||
    "无法启动 vertaw-cli（请确认已加入 PATH）"
  );
}

export async function runVertawLogin(platformId: string): Promise<VertawCliResult> {
  return runVertawCli(platformId, "login");
}

export async function runVertawWhoami(platformId: string): Promise<VertawCliResult> {
  return runVertawCli(platformId, "whoami");
}

export type VertawPublishOptions = {
  content: string;
  imagePaths?: string[];
  videoPaths?: string[];
};

export type VertawPublishCliArgs = {
  contentFilePath: string;
  imagePaths: string[];
  videoPaths: string[];
};

function quoteCliArg(arg: string): string {
  if (/[\s"]/.test(arg)) {
    return `"${arg.replace(/"/g, '\\"')}"`;
  }
  return arg;
}

export async function stageTextToTemp(text: string, fileName?: string): Promise<string> {
  const desktop = typeof window !== "undefined" ? window.vertaxDesktop : undefined;
  if (!desktop?.stageTextToTemp) {
    throw new Error("请在 Vertax 桌面客户端中使用浏览器发布");
  }
  const result = await desktop.stageTextToTemp({ text, fileName });
  if (!result.ok || !result.path) {
    throw new Error(result.error || "无法写入正文临时文件");
  }
  return result.path;
}

/** 供日志/报错展示的可读 CLI 命令行 */
export function formatVertawPublishCommand(
  platformId: string,
  args: VertawPublishCliArgs,
): string {
  const site = mapPlatformToVertawCli(platformId) || platformId;
  const parts = ["vertaw-cli", site, "publish", "--content-file", quoteCliArg(args.contentFilePath)];
  for (const imagePath of args.imagePaths) {
    if (imagePath.trim()) parts.push("--image", quoteCliArg(imagePath.trim()));
  }
  for (const videoPath of args.videoPaths) {
    if (videoPath.trim()) parts.push("--video", quoteCliArg(videoPath.trim()));
  }
  return parts.join(" ");
}

export async function runVertawPublish(
  platformId: string,
  options: VertawPublishOptions & { contentFilePath?: string },
): Promise<VertawCliResult & { command?: string }> {
  const imagePaths = (options.imagePaths || []).map((p) => p.trim()).filter(Boolean);
  const videoPaths = (options.videoPaths || []).map((p) => p.trim()).filter(Boolean);
  const contentFilePath =
    options.contentFilePath?.trim() ||
    (await stageTextToTemp(options.content, "publish-content.txt"));
  const cliArgsBuilt: VertawPublishCliArgs = { contentFilePath, imagePaths, videoPaths };
  const command = formatVertawPublishCommand(platformId, cliArgsBuilt);
  const cliArgs = ["--content-file", contentFilePath];
  for (const imagePath of imagePaths) {
    cliArgs.push("--image", imagePath);
  }
  for (const videoPath of videoPaths) {
    cliArgs.push("--video", videoPath);
  }
  const result = await runVertawCli(platformId, "publish", cliArgs);
  return { ...result, command };
}

/** vertaw-cli publish 成功时 stdout 为 ok（忽略前后空白）；exit 0 亦视为成功 */
export function parseVertawPublishResult(result: VertawCliResult): {
  success: boolean;
  error?: string;
} {
  const stdout = String(result.stdout || "").trim();
  if (stdout.toLowerCase() === "ok") {
    return { success: true };
  }
  if (result.ok && result.exit_code === 0 && !result.error && !result.stderr) {
    return { success: true };
  }
  const error =
    result.error ||
    result.stderr ||
    result.stdout ||
    "发布失败";
  return { success: false, error: String(error).trim() || "发布失败" };
}

export async function stageMediaUrlToTemp(
  sourceUrl: string,
  fileName?: string,
): Promise<string> {
  const desktop = typeof window !== "undefined" ? window.vertaxDesktop : undefined;
  if (!desktop?.stageUrlToTemp) {
    throw new Error("请在 Vertax 桌面客户端中使用浏览器发布");
  }
  const result = await desktop.stageUrlToTemp({ sourceUrl, fileName });
  if (!result.ok || !result.path) {
    throw new Error(result.error || "无法下载媒体文件到本地");
  }
  return result.path;
}

function pickAccountName(payload: Record<string, unknown>): string | null {
  const candidates = [
    payload.accountName,
    payload.account_name,
    payload.username,
    payload.name,
    payload.displayName,
    payload.display_name,
  ];
  for (const item of candidates) {
    if (typeof item === "string" && item.trim()) return item.trim();
  }
  return null;
}

/** vertaw-cli whoami 打开 GUI 等待回调时的提示文案 */
function isVertawPendingCheckText(text: string): boolean {
  const t = text.toLowerCase();
  return (
    text.includes("已请求") ||
    text.includes("等待结果") ||
    t.includes("vertaw://") ||
    t.includes("check-connect") ||
    t.includes("waiting")
  );
}

/** vertaw-cli whoami 超时 / 启动失败等，不应作为 accountName */
export function isVertawWhoamiFailureText(text?: string | null): boolean {
  const raw = String(text || "").trim();
  if (!raw) return false;
  const t = raw.toLowerCase();
  return (
    t.includes("wait timed out") ||
    t.includes("timed out") ||
    t.includes("timeout") ||
    raw.includes("超时") ||
    t.includes("failed to launch") ||
    t.includes("failed to start wait server") ||
    t.includes("eaddrinuse")
  );
}

export function isVertawWhoamiFailed(
  result: VertawCliResult,
  status?: Pick<SocialConnectStatus, "accountName" | "message">,
): boolean {
  if (!result.ok) return true;
  const parts = [result.stdout, result.stderr, status?.accountName, status?.message];
  return parts.some((part) => isVertawWhoamiFailureText(part));
}

function extractPendingMessage(text: string): string {
  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  return firstLine || text.slice(0, 160);
}

function createVertawCliFailureStatus(
  platformId: string,
  platformLabel: string,
  now: string,
  message?: string | null,
  fallback = "检查失败",
): SocialConnectStatus {
  return {
    platform: platformId,
    platformLabel,
    connected: false,
    accountName: null,
    lastCheckedAt: now,
    message: message || fallback,
  };
}

function parseVertawCliToConnectStatus(
  platformId: string,
  result: VertawCliResult,
  failureFallback: string,
): SocialConnectStatus {
  const platformLabel = SOCIAL_PLATFORM_LABELS[platformId] || platformId;
  const now = new Date().toISOString();
  const failureMessage = result.error || result.stderr || result.stdout || failureFallback;

  if (!result.ok) {
    return createVertawCliFailureStatus(platformId, platformLabel, now, failureMessage, failureFallback);
  }

  const stdout = String(result.stdout || "").trim();
  const stderr = String(result.stderr || "").trim();

  // 偶发 exit 0 但 stderr 为超时/启动失败
  if (isVertawWhoamiFailureText(stderr) && !stdout) {
    return createVertawCliFailureStatus(platformId, platformLabel, now, stderr, failureFallback);
  }

  // 有的渠道把提示打在 stderr；成功时以 stdout 为准
  const raw = [stdout, stderr].filter(Boolean).join("\n").trim();

  if (!raw) {
    return {
      platform: platformId,
      platformLabel,
      connected: true,
      accountName: null,
      lastCheckedAt: now,
      message: null,
    };
  }

  if (isVertawWhoamiFailureText(raw)) {
    return createVertawCliFailureStatus(
      platformId,
      platformLabel,
      now,
      extractPendingMessage(raw),
      failureFallback,
    );
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const accountName = pickAccountName(parsed);
    const connected =
      typeof parsed.connected === "boolean"
        ? parsed.connected
        : typeof parsed.success === "boolean"
          ? parsed.success
          : true;
    const message =
      typeof parsed.message === "string" && parsed.message.trim()
        ? parsed.message.trim()
        : typeof parsed.error === "string" && parsed.error.trim()
          ? parsed.error.trim()
          : null;

    if (
      isVertawWhoamiFailureText(accountName) ||
      isVertawWhoamiFailureText(message) ||
      (connected && accountName && isVertawWhoamiFailureText(accountName))
    ) {
      return createVertawCliFailureStatus(
        platformId,
        platformLabel,
        now,
        message || accountName || failureMessage,
        failureFallback,
      );
    }

    return {
      platform: platformId,
      platformLabel,
      connected,
      accountName: connected ? accountName : null,
      lastCheckedAt: now,
      message: connected ? (isVertawPendingCheckText(message || "") ? message : null) : message || "尚未登录",
    };
  } catch {
    // 非 JSON：login/whoami 成功时 stdout 多为纯用户名
    if (isVertawPendingCheckText(raw)) {
      return {
        platform: platformId,
        platformLabel,
        connected: true,
        accountName: null,
        lastCheckedAt: now,
        message: extractPendingMessage(raw),
      };
    }
    if (isVertawWhoamiFailureText(raw)) {
      return createVertawCliFailureStatus(
        platformId,
        platformLabel,
        now,
        extractPendingMessage(raw),
        failureFallback,
      );
    }
    return {
      platform: platformId,
      platformLabel,
      connected: true,
      accountName: raw.slice(0, 80),
      lastCheckedAt: now,
      message: null,
    };
  }
}

/** vertaw-cli login 成功时 stdout 即为用户名 */
export function parseLoginToConnectStatus(
  platformId: string,
  result: VertawCliResult,
): SocialConnectStatus {
  return parseVertawCliToConnectStatus(platformId, result, "login 失败");
}

export function parseWhoamiToConnectStatus(
  platformId: string,
  result: VertawCliResult,
): SocialConnectStatus {
  return parseVertawCliToConnectStatus(platformId, result, "whoami 失败");
}
