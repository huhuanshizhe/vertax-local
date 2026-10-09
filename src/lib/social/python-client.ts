export type SocialAccount = {
  id: string;
  platform: string;
  accountName: string;
  accountId: string;
  isActive: boolean;
  expiresAt?: string | null;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
};

export type SocialConnectStatus = {
  platform: string;
  platformLabel?: string;
  connected: boolean;
  accountName?: string | null;
  profileName?: string | null;
  lastCheckedAt?: string | null;
  message?: string | null;
};

export type PlatformGeneratedMedia = {
  imageUrl?: string | null;
  videoUrl?: string | null;
};

export type GenerateAIContentResult = {
  contents: Record<string, string>;
  media: Record<string, PlatformGeneratedMedia>;
  mediaErrors?: Record<string, string>;
};

export type PublishResult = {
  platform: string;
  success: boolean;
  error?: string;
  postId?: string;
  pending?: boolean;
  status?: string;
};

export type ContentPieceListItem = {
  id: string;
  title: string;
  excerpt: string | null;
};

import { getApiBaseUrl } from '@/lib/api-base';

export const SOCIAL_VIDEO_GENERATION_TIMEOUT_MS = 10 * 60 * 1000;

function getSocialApiUrl(path: string): string {
  return `${getApiBaseUrl()}/api/social/${path}`;
}

export function getResourceFileUrl(resourceId: string): string {
  return getSocialApiUrl(`resources/${encodeURIComponent(resourceId)}/file`);
}

export function getResourceFilePath(resourceId: string): Promise<{ filePath?: string; folderPath?: string }> {
  return requestSocial<{ filePath?: string; folderPath?: string }>(`resources/${encodeURIComponent(resourceId)}/file-path`);
}

export function getSocialAssetFilePath(assetId: string): Promise<{ filePath: string; folderPath: string }> {
  return requestSocial<{ filePath: string; folderPath: string }>(
    `assets/${encodeURIComponent(assetId)}/file-path`,
  );
}

export async function uploadSocialAsset(
  file: File,
  title?: string,
): Promise<{
  assetId: string;
  publicUrl: string;
  title?: string;
  fileName?: string;
}> {
  const form = new FormData();
  form.append('file', file);
  if (title) form.append('title', title);
  const response = await requestSocialResponse('assets/upload', {
    method: 'POST',
    body: form,
    timeoutMs: 300000,
    timeoutErrorMessage: '媒体上传超时，请稍后重试',
  });
  return response.json() as Promise<{
    assetId: string;
    publicUrl: string;
    title?: string;
    fileName?: string;
  }>;
}

export function importLocalSocialAsset(path: string, title?: string): Promise<{
  assetId: string;
  publicUrl: string;
  title?: string;
  fileName?: string;
}> {
  return requestSocial(`assets/import-local`, {
    method: 'POST',
    body: JSON.stringify({ path, title }),
  });
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function readSocialError(response: Response): Promise<string> {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const payload = await response.json().catch(() => null) as {
      detail?: string | Array<{ msg?: string; loc?: string[] }>;
      message?: string;
    } | null;

    // FastAPI validation errors return detail as an array
    if (Array.isArray(payload?.detail)) {
      return payload.detail.map((d) => d.msg || JSON.stringify(d)).join('; ');
    }

    return payload?.detail || payload?.message || `Social API error: ${response.status}`;
  }
  const text = await response.text().catch(() => '');
  return text || `Social API error: ${response.status}`;
}

function buildSocialHeaders(init?: RequestInit): Headers {
  const headers = new Headers(init?.headers);
  if (!(init?.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return headers;
}

type SocialRequestInit = RequestInit & {
  timeoutMs?: number;
  timeoutErrorMessage?: string;
};

async function requestSocialResponse(path: string, init?: SocialRequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutMs = init?.timeoutMs;
  const timeoutErrorMessage = init?.timeoutErrorMessage ?? '请求超时，请稍后重试';
  const timeoutId = typeof timeoutMs === 'number' && timeoutMs > 0
    ? window.setTimeout(() => controller.abort(), timeoutMs)
    : null;

  const upstreamSignal = init?.signal;
  const abortFromUpstream = () => controller.abort();

  if (upstreamSignal) {
    if (upstreamSignal.aborted) {
      controller.abort();
    } else {
      upstreamSignal.addEventListener('abort', abortFromUpstream, { once: true });
    }
  }

  try {
    const response = await fetch(getSocialApiUrl(path), {
      ...init,
      headers: buildSocialHeaders(init),
      cache: init?.cache ?? 'no-store',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(await readSocialError(response));
    }

    return response;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError' && timeoutMs) {
      throw new Error(timeoutErrorMessage);
    }
    throw error;
  } finally {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
    }
    if (upstreamSignal) {
      upstreamSignal.removeEventListener('abort', abortFromUpstream);
    }
  }
}

async function requestSocial<T>(path: string, init?: SocialRequestInit): Promise<T> {
  const response = await requestSocialResponse(path, init);
  return response.json() as Promise<T>;
}

export function checkSocialConnect(platform: string): Promise<SocialConnectStatus> {
  return requestSocial<SocialConnectStatus>(`accounts/${encodeURIComponent(platform)}/check-connect`, {
    method: 'POST',
    timeoutMs: 15000,
  });
}

export function connectSocialPlatform(platform: string): Promise<SocialConnectStatus> {
  return requestSocial<SocialConnectStatus>(`accounts/${encodeURIComponent(platform)}/connect`, {
    method: 'POST',
  });
}

export function getSocialAccounts(): Promise<SocialAccount[]> {
  return requestSocial<SocialAccount[]>('accounts');
}

export type PublishConfigTestResult = {
  success: boolean;
  accountName?: string;
  accountId?: string;
  error?: string;
};

export function testPublishConfig(input: {
  platform: string;
  credentials: Record<string, string>;
}): Promise<PublishConfigTestResult> {
  return requestSocial<PublishConfigTestResult>('publish-config/test', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function savePublishConfig(input: {
  platform: string;
  accountName?: string;
  accountId?: string;
  credentials: Record<string, string>;
}): Promise<{ success: boolean; accountId?: string }> {
  return requestSocial<{ success: boolean; accountId?: string }>('publish-config/save', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function deletePublishConfig(platform: string): Promise<{ success: boolean }> {
  return requestSocial<{ success: boolean }>(`publish-config/${encodeURIComponent(platform)}`, {
    method: 'DELETE',
  });
}

export type PublishConfigCredentials = {
  platform: string;
  accountName: string;
  accountId: string;
  credentials: Record<string, string>;
};

export function getPublishConfigCredentials(platform: string): Promise<PublishConfigCredentials> {
  return requestSocial<PublishConfigCredentials>(`publish-config/${encodeURIComponent(platform)}`);
}

export type FacebookOAuthPage = {
  id: string;
  name: string;
  category?: string;
  fanCount?: string;
};

export type FacebookOAuthCompleteResult = {
  success: boolean;
  needsPageSelection?: boolean;
  pages?: FacebookOAuthPage[];
  accountName?: string;
  accountId?: string;
};

export function completeFacebookOAuth(input: {
  userAccessToken: string;
  expiresIn?: string | number | null;
  pageId?: string;
}): Promise<FacebookOAuthCompleteResult> {
  return requestSocial<FacebookOAuthCompleteResult>('publish-config/facebook/oauth/complete', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function checkFacebookPublishConfig(): Promise<SocialConnectStatus> {
  return requestSocial<SocialConnectStatus>('publish-config/facebook/check', {
    method: 'POST',
    timeoutMs: 15000,
  });
}

export function completeLinkedInOAuth(input: {
  userAccessToken: string;
  expiresIn?: string | number | null;
}): Promise<{ success: boolean; accountName?: string; accountId?: string }> {
  return requestSocial<{ success: boolean; accountName?: string; accountId?: string }>(
    'publish-config/linkedin/oauth/complete',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function checkLinkedInPublishConfig(): Promise<SocialConnectStatus> {
  return requestSocial<SocialConnectStatus>('publish-config/linkedin/check', {
    method: 'POST',
    timeoutMs: 15000,
  });
}

export function completeTikTokOAuth(input: {
  userAccessToken: string;
  refreshToken?: string | null;
  openId?: string | null;
  expiresIn?: string | number | null;
}): Promise<{ success: boolean; accountName?: string; accountId?: string }> {
  return requestSocial<{ success: boolean; accountName?: string; accountId?: string }>(
    'publish-config/tiktok/oauth/complete',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function checkTikTokPublishConfig(): Promise<SocialConnectStatus> {
  return requestSocial<SocialConnectStatus>('publish-config/tiktok/check', {
    method: 'POST',
    timeoutMs: 15000,
  });
}

export function completeXOAuth(input: {
  userAccessToken: string;
  refreshToken?: string | null;
  expiresIn?: string | number | null;
}): Promise<{ success: boolean; accountName?: string; accountId?: string }> {
  return requestSocial<{ success: boolean; accountName?: string; accountId?: string }>(
    'publish-config/x/oauth/complete',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function checkXPublishConfig(): Promise<SocialConnectStatus> {
  return requestSocial<SocialConnectStatus>('publish-config/x/check', {
    method: 'POST',
    timeoutMs: 15000,
  });
}

export function completeYouTubeOAuth(input: {
  userAccessToken: string;
  refreshToken?: string | null;
  expiresIn?: string | number | null;
}): Promise<{ success: boolean; accountName?: string; accountId?: string }> {
  return requestSocial<{ success: boolean; accountName?: string; accountId?: string }>(
    'publish-config/youtube/oauth/complete',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function checkYouTubePublishConfig(): Promise<SocialConnectStatus> {
  return requestSocial<SocialConnectStatus>('publish-config/youtube/check', {
    method: 'POST',
    timeoutMs: 15000,
  });
}

export const API_PUBLISH_PLATFORM_IDS = ['x', 'facebook', 'linkedin', 'tiktok', 'youtube'] as const;

export function generateAIContent(input: {
  topic: string;
  context?: string;
  tone: string;
  platforms: string[];
  language: string;
  mediaGeneration?: Record<string, { image: boolean; video: boolean }>;
}): Promise<GenerateAIContentResult> {
  return requestSocial<GenerateAIContentResult>('ai/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function generatePlatformMedia(input: {
  platform: string;
  content: string;
  type: 'image' | 'video';
  durationSec?: number;
}): Promise<PlatformGeneratedMedia> {
  const isVideo = input.type === 'video';
  return requestSocial<PlatformGeneratedMedia>('ai/generate-media', {
    method: 'POST',
    body: JSON.stringify(input),
    ...(isVideo
      ? {
          timeoutMs: SOCIAL_VIDEO_GENERATION_TIMEOUT_MS,
          timeoutErrorMessage: '生成超时',
        }
      : {}),
  });
}

// ─────────────────────────────────────────────
// Campaign
// ─────────────────────────────────────────────

export type ContentVolumeItem = {
  type: string;
  count: number;
};

export const CONTENT_TYPE_LABELS: Record<string, string> = {
  image_post: '图文帖子',
  video_post: '视频帖子',
  // 未来可扩展更多类型
};

export type SocialCampaign = {
  id: string;
  authorId: string;
  name: string;
  description: string | null;
  status: string;
  goal: string | null;
  platforms: string[];
  platformType: string | null;  // "video" | "imageText"
  strategyId: string | null;
  startDate: string | null;
  endDate: string | null;
  useSourceFiles: boolean;
  useMediaFiles: boolean;
  useBrandProfile: boolean;
  coverImage: string | null;
  metadata: Record<string, unknown>;
  contentVolume?: ContentVolumeItem[];
  accountGroupId?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CalendarData = {
  campaigns: SocialCampaign[];
  generatedContents: GeneratedContent[];
};

export function getCampaigns(status?: string, offset: number = 0, limit: number = 10): Promise<SocialCampaign[]> {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  params.set('offset', String(offset));
  params.set('limit', String(limit));
  return requestSocial<SocialCampaign[]>(`campaigns?${params.toString()}`);
}

export function getCampaign(campaignId: string): Promise<SocialCampaign | null> {
  return requestSocial<SocialCampaign | null>(`campaigns/${campaignId}`);
}

export function createCampaign(input: {
  name: string;
  description?: string;
  status?: string;
  goal?: string;
  platforms?: string[];
  platformType?: string;  // "video" | "imageText"
  strategyId?: string;
  startDate?: Date;
  endDate?: Date;
  resources?: Array<{
    type: 'file' | 'url';
    fileName?: string;
    mimeType?: string;
    fileSize?: number;
    url?: string;
    title?: string;
    content?: string;
    summary?: string;
    storageKey?: string;
    assetId?: string;
  }>;
  useSourceFiles?: boolean;
  useMediaFiles?: boolean;
  useBrandProfile?: boolean;
  contentVolume?: ContentVolumeItem[];
  metadata?: Record<string, unknown>;
  accountGroupId?: string | null;
}): Promise<SocialCampaign> {
  return requestSocial<SocialCampaign>('campaigns', {
    method: 'POST',
    body: JSON.stringify({
      ...input,
      startDate: input.startDate?.toISOString(),
      endDate: input.endDate?.toISOString(),
    }),
  });
}

export function updateCampaign(
  campaignId: string,
  input: {
    name?: string;
    description?: string;
    status?: string;
    goal?: string;
    platforms?: string[];
    platformType?: string | null;  // "video" | "imageText"
    strategyId?: string | null;
    startDate?: Date | null;
    endDate?: Date | null;
    coverImage?: string | null;
    contentVolume?: ContentVolumeItem[];
    useSourceFiles?: boolean;
    useMediaFiles?: boolean;
    useBrandProfile?: boolean;
    accountGroupId?: string | null;
  },
): Promise<SocialCampaign> {
  return requestSocial<SocialCampaign>(`campaigns/${campaignId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      ...input,
      startDate: input.startDate ? input.startDate.toISOString() : input.startDate,
      endDate: input.endDate ? input.endDate.toISOString() : input.endDate,
    }),
  });
}

export function deleteCampaign(campaignId: string): Promise<{ success: boolean }> {
  return requestSocial<{ success: boolean }>(`campaigns/${campaignId}`, {
    method: 'DELETE',
  });
}

// ─────────────────────────────────────────────
// Content Prompt
// ─────────────────────────────────────────────

export type ContentPromptContentStatus = 'pending' | 'generating' | 'completed' | 'failed';

export type ContentPrompt = {
  id: string;
  campaignId: string;
  contentType: 'image_post' | 'video_post';
  status: 'generating' | 'processing' | 'completed' | 'failed';
  textPrompt: string | null;
  imagePrompt: string | null;
  videoPrompt: string | null;
  /** 视频帖成片秒数（默认环境 VIDEO_DURATION，1–15） */
  durationSec: number | null;
  scheduledAt: string | null;
  platforms: string[];
  taskId: string | null;
  error: string | null;
  /** @deprecated 兼容字段；以 contentStatus === 'completed' 为准 */
  generated: boolean;
  /** 帖子内容生成态（与文案 status 分离） */
  contentStatus?: ContentPromptContentStatus;
  createdAt: string;
  updatedAt: string;
};

export function getContentPrompts(campaignId: string): Promise<ContentPrompt[]> {
  return requestSocial<ContentPrompt[]>(`campaigns/${encodeURIComponent(campaignId)}/content-prompts`);
}

export function createContentPrompt(campaignId: string, contentType: string): Promise<ContentPrompt> {
  return requestSocial<ContentPrompt>(
    `campaigns/${encodeURIComponent(campaignId)}/content-prompts`,
    { method: 'POST', body: JSON.stringify({ contentType }) },
  );
}

export function regenerateContentPrompt(campaignId: string, promptId: string): Promise<ContentPrompt> {
  return requestSocial<ContentPrompt>(
    `campaigns/${encodeURIComponent(campaignId)}/content-prompts/${encodeURIComponent(promptId)}/regenerate`,
    { method: 'POST' },
  );
}

export function retryContentPrompt(campaignId: string, promptId: string): Promise<ContentPrompt> {
  return requestSocial<ContentPrompt>(
    `campaigns/${encodeURIComponent(campaignId)}/content-prompts/${encodeURIComponent(promptId)}/retry`,
    { method: 'POST' },
  );
}

export function deleteContentPrompt(campaignId: string, promptId: string): Promise<{ success: boolean }> {
  return requestSocial<{ success: boolean }>(
    `campaigns/${encodeURIComponent(campaignId)}/content-prompts/${encodeURIComponent(promptId)}`,
    { method: 'DELETE' },
  );
}

export function updateContentPrompt(
  campaignId: string,
  promptId: string,
  updates: {
    scheduledAt?: string | null;
    platforms?: string[];
    textPrompt?: string;
    imagePrompt?: string;
    videoPrompt?: string;
    durationSec?: number;
  },
): Promise<ContentPrompt> {
  return requestSocial<ContentPrompt>(
    `campaigns/${encodeURIComponent(campaignId)}/content-prompts/${encodeURIComponent(promptId)}`,
    { method: 'PATCH', body: JSON.stringify(updates) },
  );
}

export type PlatformPublishRecord = {
  platform: string;
  status: 'pending' | 'running' | 'success' | 'failed' | 'skipped';
  lines: string[];
  error?: string | null;
  url?: string | null;
  postId?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
};

export type GeneratedContentPublishStatus =
  | 'unpublished'
  | 'publishing'
  | 'published'
  | 'partial_failed'
  | 'failed';

export type GeneratedContent = {
  id: string;
  campaignId: string;
  promptId: string | null;
  contentType: 'image_post' | 'video_post';
  status: 'generating' | 'completed' | 'failed';
  reviewStatus: 'pending' | 'approved' | 'rejected';
  title: string | null;
  textContent: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  /** 视频帖成片秒数（来自关联 ContentPrompt；图文为 null） */
  durationSec?: number | null;
  scheduledAt: string | null;
  platforms: string[];
  taskId: string | null;
  error: string | null;
  publishStatus: GeneratedContentPublishStatus;
  publishedAt: string | null;
  publishResults?: PlatformPublishRecord[] | null;
  accountGroupId?: string | null;
  createdAt: string;
  updatedAt: string;
};

export function getGeneratedContents(campaignId: string): Promise<GeneratedContent[]> {
  return requestSocial<GeneratedContent[]>(`campaigns/${encodeURIComponent(campaignId)}/generated-contents`);
}

export function generateNow(campaignId: string): Promise<GeneratedContent[]> {
  return requestSocial<GeneratedContent[]>(`campaigns/${encodeURIComponent(campaignId)}/generate-now`, {
    method: 'POST',
  });
}

export function generateNowForPrompt(campaignId: string, promptId: string): Promise<GeneratedContent> {
  return requestSocial<GeneratedContent>(
    `campaigns/${encodeURIComponent(campaignId)}/content-prompts/${encodeURIComponent(promptId)}/generate-now`,
    { method: 'POST' },
  );
}

export function regenerateContentForPrompt(campaignId: string, promptId: string): Promise<GeneratedContent> {
  return requestSocial<GeneratedContent>(
    `campaigns/${encodeURIComponent(campaignId)}/content-prompts/${encodeURIComponent(promptId)}/regenerate-content`,
    { method: 'POST' },
  );
}

export function retryGeneratedContent(gcId: string): Promise<GeneratedContent> {
  return requestSocial<GeneratedContent>(`generated-contents/${encodeURIComponent(gcId)}/retry`, {
    method: 'POST',
  });
}

export function updateGeneratedContentReview(gcId: string, reviewStatus: 'approved' | 'rejected'): Promise<GeneratedContent> {
  return requestSocial<GeneratedContent>(`generated-contents/${encodeURIComponent(gcId)}/review`, {
    method: 'PATCH',
    body: JSON.stringify({ reviewStatus }),
  });
}

export function updateGeneratedContentPlatforms(gcId: string, platforms: string[]): Promise<GeneratedContent> {
  return requestSocial<GeneratedContent>(`generated-contents/${encodeURIComponent(gcId)}/platforms`, {
    method: 'PATCH',
    body: JSON.stringify({ platforms }),
  });
}

export function updateGeneratedContentAccountGroup(
  gcId: string,
  accountGroupId: string | null,
): Promise<GeneratedContent> {
  return requestSocial<GeneratedContent>(
    `generated-contents/${encodeURIComponent(gcId)}/account-group`,
    {
      method: 'PATCH',
      body: JSON.stringify({ accountGroupId }),
    },
  );
}

export function updateGeneratedContentScheduledAt(gcId: string, scheduledAt: string): Promise<GeneratedContent> {
  return requestSocial<GeneratedContent>(`generated-contents/${encodeURIComponent(gcId)}/scheduled-at`, {
    method: 'PATCH',
    body: JSON.stringify({ scheduledAt }),
  });
}

export function updateGeneratedContentText(
  gcId: string,
  updates: { title?: string; textContent?: string; imageUrl?: string; videoUrl?: string },
): Promise<GeneratedContent> {
  return requestSocial<GeneratedContent>(`generated-contents/${encodeURIComponent(gcId)}/text`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export type PublishContentResponse = {
  success: boolean;
  results: PublishResult[];
  content?: GeneratedContent;
};

export function publishGeneratedContent(gcId: string, platforms?: string[]): Promise<PublishContentResponse> {
  return requestSocial<PublishContentResponse>(`generated-contents/${encodeURIComponent(gcId)}/publish`, {
    method: 'POST',
    body: platforms ? JSON.stringify({ platforms }) : undefined,
  });
}

/** 入队浏览器真实发布（worker 执行）；返回更新后的 GC（publishStatus=publishing） */
export function startBrowserPublish(
  gcId: string,
  input: { accountGroupId: string; platforms: string[] },
): Promise<GeneratedContent> {
  return requestSocial<GeneratedContent>(`generated-contents/${encodeURIComponent(gcId)}/start-publish`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getGeneratedContent(gcId: string): Promise<GeneratedContent> {
  return requestSocial<GeneratedContent>(`generated-contents/${encodeURIComponent(gcId)}`);
}

export type PlatformPublishLogPayload = {
  contentId: string;
  platform: string;
  status: PlatformPublishRecord['status'];
  lines: string[];
  error?: string | null;
  url?: string | null;
  postId?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  updatedAt?: string;
  source?: 'live' | 'stored' | 'empty';
};

/** 单平台最近一次发布日志（关联：帖子 id + 平台 key） */
export function getPlatformPublishLog(
  gcId: string,
  platform: string,
): Promise<PlatformPublishLogPayload> {
  return requestSocial<PlatformPublishLogPayload>(
    `generated-contents/${encodeURIComponent(gcId)}/publish-logs/${encodeURIComponent(platform)}`,
  );
}

export function recordGeneratedContentPublishResults(
  gcId: string,
  results: PublishResult[],
): Promise<PublishContentResponse> {
  return requestSocial<PublishContentResponse>(
    `generated-contents/${encodeURIComponent(gcId)}/publish-results`,
    {
      method: 'POST',
      body: JSON.stringify({ results }),
    },
  );
}

export type CampaignResourceItem = {
  id: string;
  authorId: string;
  resourceType: 'file' | 'url';
  originalName: string | null;
  mimeType: string | null;
  fileSize: number | null;
  extension: string | null;
  storageKey: string | null;
  sourceUrl: string | null;
  parsedContent: string | null;
  parsedSummary: string | null;
  isParsed: boolean;
  parsedAt: string | null;
  title: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  metadata: Record<string, unknown>;
  status: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export function getCampaignResources(campaignId: string): Promise<CampaignResourceItem[]> {
  return requestSocial<CampaignResourceItem[]>(`campaigns/${campaignId}/resources`);
}

export function deleteCampaignResource(campaignId: string, resourceId: string): Promise<{ success: boolean }> {
  return requestSocial<{ success: boolean }>(`campaigns/${campaignId}/resources/${encodeURIComponent(resourceId)}`, {
    method: 'DELETE',
  });
}

export type AddCampaignResourceInput = {
  type: 'file' | 'url';
  url?: string;
  title?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  content?: string;
  summary?: string;
  storageKey?: string;
  assetId?: string;
};

export function addCampaignResource(
  campaignId: string,
  input: AddCampaignResourceInput,
): Promise<{ success: boolean; resourceId: string }> {
  return requestSocial<{ success: boolean; resourceId: string }>(`campaigns/${campaignId}/resources`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// ─────────────────────────────────────────────
// Campaign AI Field Generation
// ─────────────────────────────────────────────

export type CampaignAiStrategyInput = {
  name?: string;
  description?: string;
  contentDirection?: string;
  targetAudience?: string;
};

export type CampaignAiGenerateInput = {
  strategy?: CampaignAiStrategyInput;
  description?: string;
  platforms?: string[];
};

export type CampaignAiNameResult = {
  name: string;
  alternatives: string[];
};

export type CampaignAiThemeResult = {
  theme: string;
};

export type CampaignAiAudienceResult = {
  audience: string;
};

export function aiGenerateCampaignName(input: CampaignAiGenerateInput): Promise<CampaignAiNameResult> {
  return requestSocial<CampaignAiNameResult>('campaigns/ai-generate-name', {
    method: 'POST',
    body: JSON.stringify(input),
    timeoutMs: 60000,
    timeoutErrorMessage: 'AI 生成超时，请稍后重试',
  });
}

export function aiGenerateCampaignTheme(input: CampaignAiGenerateInput): Promise<CampaignAiThemeResult> {
  return requestSocial<CampaignAiThemeResult>('campaigns/ai-generate-theme', {
    method: 'POST',
    body: JSON.stringify(input),
    timeoutMs: 60000,
    timeoutErrorMessage: 'AI 生成超时，请稍后重试',
  });
}

export function aiGenerateCampaignAudience(input: CampaignAiGenerateInput): Promise<CampaignAiAudienceResult> {
  return requestSocial<CampaignAiAudienceResult>('campaigns/ai-generate-audience', {
    method: 'POST',
    body: JSON.stringify(input),
    timeoutMs: 60000,
    timeoutErrorMessage: 'AI 生成超时，请稍后重试',
  });
}

export type WebpageFetchResult = {
  url: string;
  title: string;
  content: string;
  summary: string;
  source: string;
};

export type FileParseResult = {
  success: boolean;
  fileName: string;
  suffix: string;
  fileSize: number;
  content: string;
  summary: string;
  error: string | null;
  assetId?: string;
  storageKey?: string;
  publicUrl?: string;
};

export function fetchWebpageContent(url: string): Promise<WebpageFetchResult> {
  return requestSocial<WebpageFetchResult>('webpage/fetch', {
    method: 'POST',
    body: JSON.stringify({ url }),
    timeoutMs: 120000,
    timeoutErrorMessage: '网页抓取超时，请稍后重试',
  });
}

export async function parseUploadedFile(file: File): Promise<FileParseResult> {
  const form = new FormData();
  form.append('file', file);

  const response = await requestSocialResponse('file/parse', {
    method: 'POST',
    body: form,
    timeoutMs: 300000,
    timeoutErrorMessage: '文件解析超时，请稍后重试',
  });

  return response.json() as Promise<FileParseResult>;
}

export function getCalendar(start: Date, end: Date): Promise<CalendarData> {
  const params = new URLSearchParams({
    start: start.toISOString(),
    end: end.toISOString(),
  });
  return requestSocial<CalendarData>(`calendar?${params.toString()}`);
}

export type GeneratingCampaign = SocialCampaign & {
  generatingCount?: number;
  generatingUpdatedAt?: string;
};

/** 营销日历「正在生成」：有生成中任务的活动 */
export function getGeneratingCampaigns(): Promise<GeneratingCampaign[]> {
  return requestSocial<GeneratingCampaign[]>('calendar/generating-campaigns');
}

export type RecentPublishedCampaign = SocialCampaign & {
  recentPublishCount?: number;
  recentPublishedAt?: string | null;
};

/** 营销日历「最新发布」：近 3 小时内完成过发布执行的活动 */
export function getRecentPublishedCampaigns(): Promise<RecentPublishedCampaign[]> {
  return requestSocial<RecentPublishedCampaign[]>('calendar/recent-published-campaigns');
}

export type SocialAutomationSettings = {
  autoGenerateEnabled: boolean;
  autoPublishEnabled: boolean;
  updatedAt: string;
};

export function getSocialAutomationSettings(): Promise<SocialAutomationSettings> {
  return requestSocial<SocialAutomationSettings>('automation-settings');
}

export function patchSocialAutomationSettings(body: {
  autoGenerateEnabled?: boolean;
  autoPublishEnabled?: boolean;
}): Promise<SocialAutomationSettings> {
  return requestSocial<SocialAutomationSettings>('automation-settings', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

// ─────────────────────────────────────────────
// Marketing Strategy
// ─────────────────────────────────────────────

export type MarketingStrategy = {
  id: string;
  authorId: string;
  name: string;
  description: string;
  strategyType: 'preset' | 'custom';
  category: string | null;
  contentDirection: string | null;
  targetAudience: string | null;
  recommendedReason: string | null;
  coverImage: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type StrategyCreatePayload = {
  name: string;
  description: string;
  category?: string;
  contentDirection?: string;
  targetAudience?: string;
  recommendedReason?: string;
  coverImage?: string;
};

export type StrategyAiGenerateResult = {
  description: string;
  contentDirection: string;
  targetAudience: string;
  category: string;
  recommendedReason: string;
};

export function getStrategies(type?: 'preset' | 'custom'): Promise<MarketingStrategy[]> {
  const params = type ? `?type=${type}` : '';
  return requestSocial<MarketingStrategy[]>(`strategies${params}`);
}

export function getStrategy(strategyId: string): Promise<MarketingStrategy | null> {
  return requestSocial<MarketingStrategy | null>(`strategies/${strategyId}`);
}

export function createStrategy(input: StrategyCreatePayload): Promise<MarketingStrategy> {
  return requestSocial<MarketingStrategy>('strategies', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateStrategy(strategyId: string, input: Partial<StrategyCreatePayload>): Promise<MarketingStrategy> {
  return requestSocial<MarketingStrategy>(`strategies/${strategyId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteStrategy(strategyId: string): Promise<{ success: boolean }> {
  return requestSocial<{ success: boolean }>(`strategies/${strategyId}`, {
    method: 'DELETE',
  });
}

export function toggleStrategyStatus(strategyId: string): Promise<MarketingStrategy> {
  return requestSocial<MarketingStrategy>(`strategies/${strategyId}/toggle`, {
    method: 'POST',
  });
}

export function aiGenerateStrategy(input: { name: string; brief?: string }): Promise<StrategyAiGenerateResult> {
  return requestSocial<StrategyAiGenerateResult>('strategies/ai-generate', {
    method: 'POST',
    body: JSON.stringify(input),
    timeoutMs: 60000,
    timeoutErrorMessage: 'AI 生成超时，请稍后重试',
  });
}
