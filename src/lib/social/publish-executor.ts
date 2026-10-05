import {
  isPlatformConnected,
  type IntegrationStatusMap,
} from "@/lib/social/integration-status";
import {
  updateGeneratedContentReview,
  type GeneratedContent,
  type PublishContentResponse,
  type PublishResult,
} from "@/lib/social/python-client";

export type PublishContentSequentialOptions = {
  content: GeneratedContent;
  platforms: string[];
  /** 按账号分组解析出的连接状态（platformId -> connected） */
  statuses: IntegrationStatusMap;
  onContentUpdate?: (content: GeneratedContent) => void;
  onPlatformStart?: (platformId: string) => void;
  onPlatformResult?: (result: PublishResult) => void;
};

function filterPublishablePlatforms(
  platforms: string[],
  statuses: IntegrationStatusMap,
): string[] {
  return platforms.filter((platformId) => isPlatformConnected(statuses, platformId));
}

async function ensureApproved(content: GeneratedContent, onContentUpdate?: (c: GeneratedContent) => void) {
  if (content.reviewStatus === "approved") return content;
  const reviewed = await updateGeneratedContentReview(content.id, "approved");
  onContentUpdate?.(reviewed);
  return reviewed;
}

/**
 * 浏览器发布占位：路径尚未实现完整 opencli publish。
 * 审核通过后对每个平台返回明确的「尚未实现」结果。
 */
export async function publishContentSequential(
  options: PublishContentSequentialOptions,
): Promise<PublishContentResponse> {
  const { content, platforms, statuses, onContentUpdate, onPlatformStart, onPlatformResult } = options;
  const validPlatforms = filterPublishablePlatforms(platforms, statuses);
  if (validPlatforms.length === 0) {
    throw new Error("没有已连接的平台可发布");
  }

  await ensureApproved(content, onContentUpdate);

  const results: PublishResult[] = [];
  for (const platformId of validPlatforms) {
    onPlatformStart?.(platformId);
    const entry: PublishResult = {
      platform: platformId,
      success: false,
      error: "浏览器发布尚未实现，请稍后重试",
    };
    results.push(entry);
    onPlatformResult?.(entry);
    break;
  }

  return {
    success: false,
    results,
  };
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
  return filterPublishablePlatforms(platforms, statuses).length > 0;
}
