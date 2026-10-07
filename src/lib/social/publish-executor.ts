import {
  getGeneratedContent,
  startBrowserPublish,
  type GeneratedContent,
  type PlatformPublishRecord,
} from "@/lib/social/python-client";
import {
  isPlatformConnected,
  type IntegrationStatusMap,
} from "@/lib/social/integration-status";

export type StartPublishSequentialOptions = {
  content: GeneratedContent;
  accountGroupId: string;
  platforms: string[];
  statuses: IntegrationStatusMap;
  onContentUpdate?: (content: GeneratedContent) => void;
  /** 轮询间隔 ms，默认 1500 */
  pollIntervalMs?: number;
  /** 外部中止（如关闭预览）时停止轮询；任务仍在 worker 继续 */
  signal?: AbortSignal;
};

/**
 * 入队浏览器发布并轮询直到离开 publishing。
 * 进度/终态以服务端 publishResults / publishStatus 为准。
 */
export async function startPublishAndPoll(
  options: StartPublishSequentialOptions,
): Promise<GeneratedContent> {
  const {
    content,
    accountGroupId,
    platforms,
    statuses,
    onContentUpdate,
    pollIntervalMs = 1500,
    signal,
  } = options;

  const groupId = String(accountGroupId || "").trim();
  if (!groupId) {
    throw new Error("请先选择账号分组");
  }
  if (!hasPublishableSelection(platforms, statuses)) {
    throw new Error("没有已连接的平台可发布");
  }

  const started = await startBrowserPublish(content.id, {
    accountGroupId: groupId,
    platforms,
  });
  onContentUpdate?.(started);

  if (started.publishStatus !== "publishing") {
    return started;
  }

  return pollUntilPublishSettled(started.id, {
    onContentUpdate,
    pollIntervalMs,
    signal,
  });
}

export async function pollUntilPublishSettled(
  gcId: string,
  opts?: {
    onContentUpdate?: (content: GeneratedContent) => void;
    pollIntervalMs?: number;
    signal?: AbortSignal;
  },
): Promise<GeneratedContent> {
  const pollIntervalMs = opts?.pollIntervalMs ?? 1500;
  let latest = await getGeneratedContent(gcId);
  opts?.onContentUpdate?.(latest);

  while (latest.publishStatus === "publishing") {
    if (opts?.signal?.aborted) return latest;
    await sleep(pollIntervalMs, opts?.signal);
    if (opts?.signal?.aborted) return latest;
    latest = await getGeneratedContent(gcId);
    opts?.onContentUpdate?.(latest);
  }
  return latest;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function publishResultsToErrorMap(
  results: PlatformPublishRecord[] | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of results || []) {
    if (r.status === "failed" && r.error) {
      out[r.platform] = r.error;
    }
  }
  return out;
}

export function countConnectedPlatforms(
  platforms: string[],
  statuses: IntegrationStatusMap,
): number {
  return platforms.filter((p) => isPlatformConnected(statuses, p)).length;
}

export function hasPublishableSelection(
  platforms: string[],
  statuses: IntegrationStatusMap,
): boolean {
  return platforms.some((p) => isPlatformConnected(statuses, p));
}
