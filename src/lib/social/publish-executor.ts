import type { SocialIntegrationMode } from "@/lib/app-settings/python-client";
import {
  buildPublishContentText,
  isPlatformConnected,
  isPlatformSelectable,
  type IntegrationStatusMap,
} from "@/lib/social/integration-status";
import {
  BROWSER_IMAGE_PLATFORMS,
  BROWSER_VIDEO_PLATFORMS,
  isApiUnsupportedPlatform,
} from "@/lib/social/platforms";
import { getApiBaseUrl } from "@/lib/api-base";
import {
  publishGeneratedContent,
  recordGeneratedContentPublishResults,
  updateGeneratedContentReview,
  type GeneratedContent,
  type PublishContentResponse,
  type PublishResult,
} from "@/lib/social/python-client";
import {
  formatVertawPublishCommand,
  parseVertawPublishResult,
  runVertawPublish,
  stageMediaUrlToTemp,
  stageTextToTemp,
} from "@/lib/social/vertaw-cli";

export type PublishContentSequentialOptions = {
  mode: SocialIntegrationMode;
  content: GeneratedContent;
  platforms: string[];
  statuses: IntegrationStatusMap;
  onContentUpdate?: (content: GeneratedContent) => void;
  onPlatformStart?: (platformId: string) => void;
  onPlatformResult?: (result: PublishResult) => void;
};

type SequentialPublishCallbacks = {
  onPlatformStart?: (platformId: string) => void;
  onPlatformResult?: (result: PublishResult) => void;
};

function formatPublishErrorDetail(label: "命令" | "请求", detail: string, message: string): string {
  return `[${label}] ${detail}\n${message}`;
}

function formatApiPublishRequest(contentId: string, platformId: string): string {
  const url = `${getApiBaseUrl()}/api/social/generated-contents/${encodeURIComponent(contentId)}/publish`;
  return `${url} {"platforms":["${platformId}"]}`;
}

function pickPlatformResult(response: PublishContentResponse, platformId: string): PublishResult | null {
  const matched = response.results.find((item) => item.platform === platformId);
  if (matched) return matched;
  if (response.results.length === 1) return response.results[0];
  return null;
}

function filterPublishablePlatforms(
  mode: SocialIntegrationMode,
  platforms: string[],
  statuses: IntegrationStatusMap,
): string[] {
  return platforms.filter((platformId) => {
    if (mode === "api" && isApiUnsupportedPlatform(platformId)) return false;
    return isPlatformSelectable(mode, statuses, platformId);
  });
}

async function ensureApproved(content: GeneratedContent, onContentUpdate?: (c: GeneratedContent) => void) {
  if (content.reviewStatus === "approved") return content;
  const reviewed = await updateGeneratedContentReview(content.id, "approved");
  onContentUpdate?.(reviewed);
  return reviewed;
}

async function publishViaApi(
  content: GeneratedContent,
  platforms: string[],
  callbacks?: SequentialPublishCallbacks,
): Promise<PublishContentResponse> {
  const results: PublishResult[] = [];
  let lastContent: GeneratedContent | undefined;

  if (platforms.length > 0) {
    callbacks?.onPlatformStart?.(platforms[0]);
  }

  for (const platformId of platforms) {
    callbacks?.onPlatformStart?.(platformId);
    const requestDetail = formatApiPublishRequest(content.id, platformId);

    let entry: PublishResult;
    try {
      const response = await publishGeneratedContent(content.id, [platformId]);
      if (response.content) {
        lastContent = response.content;
      }
      const platformResult = pickPlatformResult(response, platformId);
      if (!platformResult) {
        entry = {
          platform: platformId,
          success: false,
          error: formatPublishErrorDetail("请求", requestDetail, "发布失败"),
        };
      } else {
        entry = {
          platform: platformId,
          success: platformResult.success,
          postId: platformResult.postId,
          pending: platformResult.pending,
          status: platformResult.status,
          error: platformResult.success
            ? undefined
            : formatPublishErrorDetail("请求", requestDetail, platformResult.error || "发布失败"),
        };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      entry = {
        platform: platformId,
        success: false,
        error: formatPublishErrorDetail("请求", requestDetail, message),
      };
    }

    results.push(entry);
    callbacks?.onPlatformResult?.(entry);
    if (!entry.success) {
      break;
    }
  }

  return {
    success: results.length > 0 && results.every((item) => item.success),
    results,
    content: lastContent,
  };
}

type StagedMedia = {
  imagePath: string | null;
  videoPath: string | null;
};

async function stageContentMedia(content: GeneratedContent): Promise<StagedMedia> {
  let imagePath: string | null = null;
  let videoPath: string | null = null;
  if (content.imageUrl) {
    imagePath = await stageMediaUrlToTemp(content.imageUrl, "generated-image.jpg");
  }
  if (content.videoUrl) {
    videoPath = await stageMediaUrlToTemp(content.videoUrl, "generated-video.mp4");
  }
  return { imagePath, videoPath };
}

async function publishViaBrowserCli(
  content: GeneratedContent,
  platforms: string[],
  callbacks?: SequentialPublishCallbacks,
): Promise<PublishContentResponse> {
  const publishText = buildPublishContentText(content.title, content.textContent);
  if (!publishText && !content.imageUrl && !content.videoUrl) {
    throw new Error("内容为空，无法发布");
  }

  if (platforms.length > 0) {
    callbacks?.onPlatformStart?.(platforms[0]);
  }

  const staged = await stageContentMedia(content);
  const results: PublishResult[] = [];
  const contentFilePath = publishText
    ? await stageTextToTemp(publishText, "publish-content.txt")
    : undefined;

  for (const platformId of platforms) {
    callbacks?.onPlatformStart?.(platformId);
    const imagePaths = BROWSER_IMAGE_PLATFORMS.has(platformId) && staged.imagePath ? [staged.imagePath] : [];
    const videoPaths = BROWSER_VIDEO_PLATFORMS.has(platformId) && staged.videoPath ? [staged.videoPath] : [];

    let entry: PublishResult;
    try {
      const cliResult = await runVertawPublish(platformId, {
        content: publishText,
        contentFilePath,
        imagePaths,
        videoPaths,
      });
      const parsed = parseVertawPublishResult(cliResult);
      const command = cliResult.command || formatVertawPublishCommand(platformId, {
        contentFilePath: contentFilePath || "(unknown)",
        imagePaths,
        videoPaths,
      });
      const errorDetail = parsed.success
        ? undefined
        : formatPublishErrorDetail("命令", command, parsed.error || "发布失败");
      entry = {
        platform: platformId,
        success: parsed.success,
        error: errorDetail,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      entry = {
        platform: platformId,
        success: false,
        error: message,
      };
    }

    results.push(entry);
    callbacks?.onPlatformResult?.(entry);
    if (!entry.success) {
      break;
    }
  }

  return recordGeneratedContentPublishResults(content.id, results);
}

export async function publishContentSequential(
  options: PublishContentSequentialOptions,
): Promise<PublishContentResponse> {
  const { mode, content, platforms, statuses, onContentUpdate, onPlatformStart, onPlatformResult } = options;
  const validPlatforms = filterPublishablePlatforms(mode, platforms, statuses);
  if (validPlatforms.length === 0) {
    throw new Error("没有已连接的平台可发布");
  }

  await ensureApproved(content, onContentUpdate);

  if (mode === "api") {
    return publishViaApi(content, validPlatforms, { onPlatformStart, onPlatformResult });
  }
  return publishViaBrowserCli(content, validPlatforms, { onPlatformStart, onPlatformResult });
}

export function countConnectedPlatforms(
  mode: SocialIntegrationMode,
  platforms: string[],
  statuses: IntegrationStatusMap,
): number {
  return platforms.filter((p) => isPlatformConnected(mode, statuses, p)).length;
}

export function hasPublishableSelection(
  mode: SocialIntegrationMode,
  platforms: string[],
  statuses: IntegrationStatusMap,
): boolean {
  return filterPublishablePlatforms(mode, platforms, statuses).length > 0;
}
