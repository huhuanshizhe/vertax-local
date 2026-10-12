import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or } from 'drizzle-orm';
import { AppSettingsService } from '../app-settings/app-settings.service.js';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve as pathResolve,
} from 'node:path';
import { badRequest, notFound } from '../common/errors.js';
import { nowIso, parseAppDate, parseJson, toJson, wallDateYmd } from '../common/json.js';
import { generateImage, generateVideo, videoPromptDurationSec } from '../common/media-gen.js';
import { requireOwnerUserId } from '../common/owner.js';
import { getUploadRootDir, getWorkspaceDir } from '../common/paths.js';
import { getDb, schema } from '../db/index.js';
import { RemoteParserClient } from '../kb/remote-parser.client.js';
import { JobsService } from '../queue/jobs.service.js';
import { isQueueDisabled, JOB_NAMES } from '../queue/queue.constants.js';
import { SocialBrowserService } from './social-browser.service.js';
import {
  buildCampaignContext,
  collectCampaignMaterials,
  generateImagePrompt,
  clampPostBody,
  clampPostTitle,
  generatePostCopy,
  POST_BODY_MAX_CHARS,
  POST_TITLE_MAX_CHARS,
  generateTextPrompt,
  generateVideoPrompt,
  getBrandProfile,
  pickContentAngle,
} from './prompt-gen.js';
import {
  generateCampaignAudience,
  generateCampaignName,
  generateCampaignTheme,
} from './campaign-ai.js';
import {
  CAMPAIGN_DATE_LOCKED_STATUSES,
  CAMPAIGN_REFRESH_STATUSES,
  computeCampaignStatus,
} from './campaign-status.js';
import {
  clearPlatformPublishLog,
  loadPlatformPublishLog,
  savePlatformPublishLog,
} from './publish-log-store.js';
import { randomCoverImage } from './cover-images.js';

const AUTHOR = 'local';
const SUMMARY_MAX_CHARS = 500;

function resolveAuthorId(): string {
  try {
    return requireOwnerUserId();
  } catch {
    return AUTHOR;
  }
}

function summarizeText(text: string): string {
  const cleaned = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= SUMMARY_MAX_CHARS) return cleaned;
  return `${cleaned.slice(0, SUMMARY_MAX_CHARS).trim()}…`;
}

function normalizeHttpUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) badRequest('url 不能为空');
  if (trimmed.length > 2048) badRequest('url 过长');
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') badRequest('url 无效');
    return u.toString();
  } catch {
    badRequest('url 无效');
  }
}

/**
 * 在 [0, timeRangeSec) 内为第 index 条提示词挑计划时间（秒偏移）。
 * 均匀开槽 + 抖动；若提供 rangeStartMs，白天偏向按 APP_TIMEZONE 墙钟 08:00–21:00
 *（与 range 求交），避免「从现在起算」时仍按午夜相对偏移落到过去/凌晨。
 */
function randomDaytimeSeconds(
  timeRangeSec: number,
  index: number,
  total: number,
  rangeStartMs?: number,
): number {
  if (!(timeRangeSec > 0)) return 0;
  let seed = (index * 31 + total * 17 + 0x9e3779b9) >>> 0;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const n = Math.max(total, 1);
  const slot = timeRangeSec / n;
  // 槽内随机，避免 index=0 时 base 恒为 0
  let t = slot * index + next() * slot;
  t += (next() * 2 - 1) * Math.min(slot * 0.35, 12 * 3600);
  t = ((t % timeRangeSec) + timeRangeSec) % timeRangeSec;

  if (rangeStartMs != null && Number.isFinite(rangeStartMs) && timeRangeSec >= 60) {
    const endAbs = rangeStartMs + timeRangeSec * 1000;
    const candidateMs = rangeStartMs + t * 1000;
    const ymd = wallDateYmd(new Date(candidateMs));
    const dayMidnight = parseAppDate(`${ymd}T00:00:00`);
    if (dayMidnight) {
      const dayDaytimeStart = dayMidnight.getTime() + 8 * 3600 * 1000;
      const dayDaytimeEnd = dayMidnight.getTime() + 21 * 3600 * 1000;
      const winLo = Math.max(rangeStartMs, dayDaytimeStart);
      const winHi = Math.min(endAbs, dayDaytimeEnd);
      if (winHi > winLo) {
        t = (winLo + next() * (winHi - winLo) - rangeStartMs) / 1000;
      }
    }
  } else if (t < 60) {
    // 短活动仍避开精确起点
    t = Math.min(timeRangeSec - 1, 60 + next() * Math.max(timeRangeSec - 60, 1));
  }
  return Math.max(0, Math.min(t, Math.max(timeRangeSec - 1e-3, 0)));
}

function normalizeContentVolume(
  raw: unknown,
): Array<{ type: string; count: number }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ type: string; count: number }> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const type = String((item as { type?: unknown }).type || '').trim();
    const count = Math.trunc(Number((item as { count?: unknown }).count) || 0);
    if (!type || count <= 0) continue;
    out.push({ type, count });
  }
  return out;
}

/**
 * 随机计划发布时间窗口起点：max(活动开始, 现在)。
 * 活动开始日选今天时，从当前时刻起算，避免生成「今天但已过去」的时间。
 */
function scheduleRangeStartMs(
  startDate: string | null | undefined,
  nowMs = Date.now(),
): number | null {
  const start = parseAppDate(startDate)?.getTime();
  if (start == null || !Number.isFinite(start)) return nowMs;
  return Math.max(start, nowMs);
}

/** 排期窗口终点：结束日历日 23:59:59.999（与活动状态「结束日当天仍有效」一致）。 */
function scheduleRangeEndMs(endDate: string | null | undefined): number | null {
  const end = parseAppDate(endDate);
  if (!end) return null;
  const ymd = wallDateYmd(end);
  return parseAppDate(`${ymd}T23:59:59.999`)?.getTime() ?? end.getTime();
}

/**
 * 手动添加提示词的随机发布时间：
 * - 默认在活动 start～end（结束日含整天）之间
 * - 若当前时间已晚于 start（含开始日为今天），则在 now～end 之间
 * - 无有效窗口（已结束等）→ null
 */
function randomScheduledAtInCampaignRange(
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  nowMs = Date.now(),
): string | null {
  const endMs = scheduleRangeEndMs(endDate);
  if (endMs == null || !Number.isFinite(endMs)) return null;
  const rangeStart = scheduleRangeStartMs(startDate, nowMs);
  if (rangeStart == null || endMs <= rangeStart) return null;
  const timeRangeSec = (endMs - rangeStart) / 1000;
  const offsetSec = randomDaytimeSeconds(timeRangeSec, 0, 1, rangeStart);
  return new Date(rangeStart + offsetSec * 1000).toISOString();
}

/** Parse assorted stored datetime strings into epoch ms; invalid → null. */
function toEpochMs(raw: unknown): number | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const ms = Date.parse(s.includes('T') || s.includes('Z') || s.includes('+') ? s : s.replace(' ', 'T'));
  return Number.isFinite(ms) ? ms : null;
}

/** Calendar lists campaigns by startDate only (not multi-day span). Null start never matches a ranged query. */
function campaignStartInRange(
  campStart: unknown,
  rangeStart?: string,
  rangeEnd?: string,
): boolean {
  if (!rangeStart && !rangeEnd) return true;
  const cs = toEpochMs(campStart);
  if (cs == null) return false;
  const rs = rangeStart ? toEpochMs(rangeStart) : null;
  const re = rangeEnd ? toEpochMs(rangeEnd) : null;
  if (rs != null && cs < rs) return false;
  if (re != null && cs > re) return false;
  return true;
}

/** Frontend calendar/campaign UI expects platform id string[]. 保序去重。 */
function normalizePlatforms(raw: unknown): string[] {
  const parsed = typeof raw === 'string' ? parseJson<unknown>(raw, []) : raw;
  let list: string[] = [];
  if (Array.isArray(parsed)) {
    list = parsed.map((p) => String(p || '').trim()).filter(Boolean);
  } else if (parsed && typeof parsed === 'object') {
    list = Object.entries(parsed as Record<string, unknown>)
      .filter(([, v]) => v === true || v === 1 || v === '1' || typeof v === 'string')
      .map(([k, v]) => (typeof v === 'string' && v.trim() && v !== 'true' ? v.trim() : k.trim()))
      .filter(Boolean);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of list) {
    if (seen.has(p)) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
}

/** 帖子内容生成态（与提示词文案 status 分离） */
export type ContentGenStatus = 'pending' | 'generating' | 'completed' | 'failed';

const CONTENT_GEN_STATUSES = new Set<string>(['pending', 'generating', 'completed', 'failed']);

function normalizeContentStatus(raw: unknown, generated?: boolean): ContentGenStatus {
  const s = String(raw || '').trim();
  if (CONTENT_GEN_STATUSES.has(s)) return s as ContentGenStatus;
  return generated ? 'completed' : 'pending';
}

function contentStatusPatch(status: ContentGenStatus): {
  contentStatus: ContentGenStatus;
  generated: boolean;
} {
  return { contentStatus: status, generated: status === 'completed' };
}

const PREGENERATE_LEAD_MS = 2 * 24 * 60 * 60 * 1000;
/** 自动发布宽限：计划发布时间起 24 小时内仍可入队（提示词自动生成无此宽限） */
const AUTO_PUBLISH_GRACE_MS = 24 * 60 * 60 * 1000;
/** 同一帖多平台串行发布时，平台之间同步间隔 */
const PUBLISH_PLATFORM_GAP_MS = 5_000;

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

const PUBLISH_LINES_MAX = 500;

function parsePublishResults(raw: unknown): PlatformPublishRecord[] {
  const parsed = typeof raw === 'string' ? parseJson<unknown>(raw, []) : raw;
  if (!Array.isArray(parsed)) return [];
  const out: PlatformPublishRecord[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const platform = String(o.platform || '').trim();
    if (!platform) continue;
    const statusRaw = String(o.status || 'pending');
    const status = (
      ['pending', 'running', 'success', 'failed', 'skipped'].includes(statusRaw)
        ? statusRaw
        : 'pending'
    ) as PlatformPublishRecord['status'];
    const lines = Array.isArray(o.lines)
      ? o.lines.map((l) => String(l ?? '')).filter(Boolean).slice(-PUBLISH_LINES_MAX)
      : [];
    out.push({
      platform,
      status,
      lines,
      error: o.error != null ? String(o.error) : null,
      url: o.url != null ? String(o.url) : null,
      postId: o.postId != null ? String(o.postId) : o.post_id != null ? String(o.post_id) : null,
      startedAt: o.startedAt != null ? String(o.startedAt) : null,
      finishedAt: o.finishedAt != null ? String(o.finishedAt) : null,
    });
  }
  return out;
}

function buildPublishContentText(title?: string | null, textContent?: string | null): string {
  return [title, textContent].map((part) => String(part || '').trim()).filter(Boolean).join('\n\n');
}

function extractAssetIdFromPublicUrl(url: string): string | null {
  const m = String(url || '').match(/\/api\/social\/assets\/([^/?#]+)/i);
  return m?.[1] ? decodeURIComponent(m[1]) : null;
}

/**
 * Resolve storageKey under `<data>/upload`.
 * 旧 DB key 可能带 `upload/` 前缀，剥掉后再拼。
 */
function resolveUnderUploadRoot(storageKey: string): string {
  const key = String(storageKey || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^upload\//, '');
  if (!key || key.includes('..')) badRequest('文件路径无效');

  const root = getUploadRootDir();
  const filePath = pathResolve(root, key);
  const rel = relative(root, filePath);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) badRequest('文件路径无效');
  return filePath;
}

function sanitizeUploadFileName(name: string): string {
  const cleaned = String(name || '')
    .split('')
    .map((ch) => (/[<>:"/\\|?*]/.test(ch) || ch.charCodeAt(0) < 32 ? '_' : ch))
    .join('')
    .trim();
  return cleaned || 'upload.bin';
}

function formatUploadDateFolder(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function guessMimeType(fileName: string): string {
  const ext = extname(fileName).toLowerCase();
  const map: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.m4v': 'video/x-m4v',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
  };
  return map[ext] || 'application/octet-stream';
}

function guessAssetCategory(mimeType: string, fileName: string): string {
  const mime = (mimeType || '').toLowerCase();
  const ext = extname(fileName).toLowerCase();
  if (mime.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('video/') || ['.mp4', '.mov', '.webm', '.m4v'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf' || mime === 'text/plain') return 'document';
  return 'other';
}

/**
 * 媒体 publicUrl 的 origin。
 * 生产（Nest ServeStatic 同源 :3375）：空串 → 相对 `/api/...`，勿用 .env 里开发态 :18900。
 * 开发：NEXT_PUBLIC_BACKEND_URL / BACKEND_URL，默认 :18900。
 */
function getApiPublicBaseUrl(): string {
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) return '';
  const configured = (
    process.env.NEXT_PUBLIC_BACKEND_URL ||
    process.env.BACKEND_URL ||
    ''
  )
    .trim()
    .replace(/\/$/, '');
  if (configured) return configured;
  const port = process.env.BACKEND_PORT || process.env.PORT || '18900';
  return `http://127.0.0.1:${port}`;
}

function createSocialAssetPublicUrl(assetId: string, fileName: string): string {
  const base = basename(String(fileName || '').trim()) || 'file';
  const path = `/api/social/assets/${encodeURIComponent(assetId)}/${encodeURIComponent(base)}`;
  const origin = getApiPublicBaseUrl();
  return origin ? `${origin}${path}` : path;
}

/** 读库时把误写成 :18900 的绝对地址改成相对路径，生产同源可直接展示。 */
function normalizeStoredMediaUrl(url: string | null | undefined): string | null {
  const raw = String(url || '').trim();
  if (!raw) return null;
  const m = raw.match(/^(https?:\/\/[^/?#]+)?(\/api\/social\/assets\/[^?#]+)/i);
  if (!m?.[2]) return raw;
  const path = m[2];
  if (process.env.NODE_ENV === 'production') return path;
  const origin = getApiPublicBaseUrl();
  return origin ? `${origin}${path}` : path;
}

/** Absolute path, or relative to workspace (agent output). */
function resolveLocalSourceFile(pathInput: string): string {
  const raw = String(pathInput || '')
    .trim()
    .replace(/^["']|["']$/g, '');
  if (!raw) badRequest('本地文件路径不能为空');

  const tried: string[] = [];
  const absolute = pathResolve(raw);
  tried.push(absolute);
  if (existsSync(absolute) && statSync(absolute).isFile()) return absolute;

  const ws = pathResolve(getWorkspaceDir(), raw.replace(/^[/\\]+/, ''));
  if (!tried.includes(ws)) tried.push(ws);
  if (existsSync(ws) && statSync(ws).isFile()) return ws;

  badRequest(`本地文件不存在（已试: ${tried.join(', ')}）`);
}

@Injectable()
export class SocialService {
  private readonly logger = new Logger(SocialService.name);

  constructor(
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(RemoteParserClient) private readonly parser: RemoteParserClient,
    @Inject(SocialBrowserService) private readonly browser: SocialBrowserService,
    @Inject(AppSettingsService) private readonly appSettings: AppSettingsService,
  ) {}

  listAccounts() {
    return getDb().select().from(schema.socialAccount).orderBy(desc(schema.socialAccount.updatedAt)).all();
  }

  connectAccount(platform: string, body: Record<string, unknown>) {
    const accountId = String(body.accountId || body.account_id || randomUUID());
    const id = randomUUID();
    const now = nowIso();
    getDb()
      .insert(schema.socialAccount)
      .values({
        id,
        platform,
        accountName: String(body.accountName || body.account_name || platform),
        accountId,
        accessToken: (body.accessToken as string) || null,
        refreshToken: (body.refreshToken as string) || null,
        metadata: toJson(body.metadata || {}),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return { connected: true, id, platform };
  }

  checkConnect(platform: string) {
    const row = getDb()
      .select()
      .from(schema.socialAccount)
      .where(and(eq(schema.socialAccount.platform, platform), eq(schema.socialAccount.isActive, true)))
      .get();
    return { platform, connected: Boolean(row), accountId: row?.accountId ?? null };
  }

  private mapCampaign(c: typeof schema.socialCampaign.$inferSelect) {
    const metadata = parseJson(c.metadata, {} as Record<string, unknown>);
    const contentVolume = normalizeContentVolume(
      (metadata as { contentVolume?: unknown }).contentVolume,
    );
    return {
      ...c,
      platforms: normalizePlatforms(c.platforms),
      metadata,
      // 前端 SocialCampaign.contentVolume；落在 metadata 里
      contentVolume: contentVolume.length ? contentVolume : undefined,
    };
  }

  listCampaigns(opts?: { status?: string; offset?: number; limit?: number }) {
    const status = String(opts?.status || '').trim();
    const offset = Math.max(0, Math.trunc(Number(opts?.offset ?? 0) || 0));
    const limitRaw = opts?.limit != null ? Math.trunc(Number(opts.limit) || 0) : 0;
    const limit = limitRaw > 0 ? Math.min(limitRaw, 200) : undefined;

    const conditions = [isNull(schema.socialCampaign.deletedAt)];
    if (status && status !== 'recent' && status !== 'all') {
      conditions.push(eq(schema.socialCampaign.status, status));
    }

    // 最近创建按创建时间；其余按更新时间
    const orderCol =
      status === 'recent' ? schema.socialCampaign.createdAt : schema.socialCampaign.updatedAt;

    const q = getDb()
      .select()
      .from(schema.socialCampaign)
      .where(and(...conditions))
      .orderBy(desc(orderCol));

    const rows =
      limit != null
        ? q.limit(limit).offset(offset).all()
        : offset > 0
          ? q.offset(offset).all()
          : q.all();

    return rows.map((c) => this.mapCampaign(c));
  }

  /** 尚未成稿的提示词 → 日历/列表用的伪帖（与 calendar 合成规则一致）。 */
  private mapPromptAsCalendarPost(p: typeof schema.contentPrompt.$inferSelect) {
    return {
      id: `prompt:${p.id}`,
      campaignId: p.campaignId,
      promptId: p.id,
      contentType: p.contentType,
      status: p.generated ? 'completed' : p.status === 'failed' ? 'failed' : 'generating',
      reviewStatus: 'pending' as const,
      title: null,
      textContent: p.textPrompt,
      imageUrl: null,
      videoUrl: null,
      scheduledAt: p.scheduledAt,
      platforms: normalizePlatforms(p.platforms),
      taskId: p.taskId,
      error: p.error,
      publishStatus: 'unpublished' as const,
      publishedAt: null,
      publishResults: [] as ReturnType<typeof parsePublishResults>,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      durationSec: p.durationSec,
    };
  }

  private campaignsByIds(ids: string[]) {
    const unique = [...new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))];
    if (unique.length === 0) return [];
    return getDb()
      .select()
      .from(schema.socialCampaign)
      .where(and(inArray(schema.socialCampaign.id, unique), isNull(schema.socialCampaign.deletedAt)))
      .all()
      .map((c) => this.mapCampaign(c));
  }

  /**
   * 正在生成：生成中的帖子（含尚未落成稿的提示词伪帖），按更新时间倒序。
   */
  listGeneratingPosts() {
    const db = getDb();
    const gcRows = db
      .select()
      .from(schema.generatedContent)
      .where(eq(schema.generatedContent.status, 'generating'))
      .all();

    const promptRows = db
      .select()
      .from(schema.contentPrompt)
      .where(
        or(
          eq(schema.contentPrompt.status, 'generating'),
          eq(schema.contentPrompt.status, 'processing'),
          eq(schema.contentPrompt.contentStatus, 'generating'),
        ),
      )
      .all();

    const promptIds = promptRows.map((p) => p.id);
    const linkedPromptIds =
      promptIds.length > 0
        ? new Set(
            db
              .select({ promptId: schema.generatedContent.promptId })
              .from(schema.generatedContent)
              .where(inArray(schema.generatedContent.promptId, promptIds))
              .all()
              .map((r) => r.promptId)
              .filter((id): id is string => Boolean(id)),
          )
        : new Set<string>();

    const generatedContents = [
      ...gcRows.map((g) => this.mapGeneratedRow(g)),
      ...promptRows
        .filter((p) => !linkedPromptIds.has(p.id))
        .map((p) => this.mapPromptAsCalendarPost(p)),
    ].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

    const campaigns = this.campaignsByIds(generatedContents.map((g) => g.campaignId));
    return { campaigns, generatedContents };
  }

  /** 帖子最近一次发布执行完成时刻（平台 finishedAt 最大值，否则 publishedAt）。 */
  private latestPublishExecMs(row: typeof schema.generatedContent.$inferSelect): number | null {
    const results = parsePublishResults(row.publishResults);
    let maxMs: number | null = null;
    for (const r of results) {
      if (r.status !== 'success' && r.status !== 'failed' && r.status !== 'skipped') continue;
      const ms = toEpochMs(r.finishedAt);
      if (ms != null && (maxMs === null || ms > maxMs)) maxMs = ms;
    }
    if (maxMs == null) maxMs = toEpochMs(row.publishedAt);
    return maxMs;
  }

  /**
   * 最新发布：近 3 小时内完成过发布执行的帖子（按最近执行时间倒序）。
   */
  listRecentPublishedPosts() {
    const RECENT_PUBLISH_WINDOW_MS = 3 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const t0 = nowMs - RECENT_PUBLISH_WINDOW_MS;
    const cutoffIso = new Date(t0).toISOString();

    const db = getDb();
    const gcRows = db
      .select()
      .from(schema.generatedContent)
      .where(
        and(
          inArray(schema.generatedContent.publishStatus, ['published', 'partial_failed', 'failed']),
          gte(schema.generatedContent.updatedAt, cutoffIso),
        ),
      )
      .all();

    const scored: Array<{ row: (typeof gcRows)[number]; execMs: number }> = [];
    for (const row of gcRows) {
      const execMs = this.latestPublishExecMs(row);
      if (execMs == null || execMs < t0 || execMs > nowMs) continue;
      scored.push({ row, execMs });
    }
    scored.sort((a, b) => b.execMs - a.execMs);

    const generatedContents = scored.map(({ row }) => this.mapGeneratedRow(row));
    const campaigns = this.campaignsByIds(generatedContents.map((g) => g.campaignId));
    return { campaigns, generatedContents };
  }

  aiGenerateCampaignName(body: Record<string, unknown>) {
    return generateCampaignName(body);
  }

  aiGenerateCampaignTheme(body: Record<string, unknown>) {
    return generateCampaignTheme(body);
  }

  aiGenerateCampaignAudience(body: Record<string, unknown>) {
    return generateCampaignAudience(body);
  }

  getCampaign(id: string) {
    const c = getDb().select().from(schema.socialCampaign).where(eq(schema.socialCampaign.id, id)).get();
    if (!c || c.deletedAt) notFound('活动不存在');
    return this.mapCampaign(c);
  }

  createCampaign(body: Record<string, unknown>) {
    const name = String(body.name || '').trim();
    if (!name) badRequest('活动名称不能为空');
    const id = randomUUID();
    const now = nowIso();
    const startDate = (body.startDate as string) || null;
    const endDate = (body.endDate as string) || null;
    const status = computeCampaignStatus(startDate, endDate);
    const platforms = body.platforms ?? [];

    // 初始内容量写入 metadata（Python create_campaign_payload）
    const metadata: Record<string, unknown> =
      body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
        ? { ...(body.metadata as Record<string, unknown>) }
        : {};
    const contentVolume = normalizeContentVolume(body.contentVolume);
    if (contentVolume.length) {
      metadata.contentVolume = contentVolume;
    }

    getDb()
      .insert(schema.socialCampaign)
      .values({
        id,
        authorId: AUTHOR,
        name,
        description: (body.description as string) || null,
        status,
        goal: (body.goal as string) || null,
        platforms: toJson(platforms),
        platformType: (body.platformType as string) || null,
        startDate,
        endDate,
        metadata: toJson(metadata),
        strategyId: (body.strategyId as string) || null,
        useSourceFiles: Boolean(body.useSourceFiles),
        useMediaFiles: Boolean(body.useMediaFiles),
        useBrandProfile: Boolean(body.useBrandProfile),
        // Python `_random_cover_image()`：未传则随机预置头图
        coverImage: String(body.coverImage || '').trim() || randomCoverImage(),
        accountGroupId: (body.accountGroupId as string) || (body.account_group_id as string) || null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    // 创建时附带的网页/文件素材
    const resources = Array.isArray(body.resources) ? body.resources : [];
    for (const res of resources) {
      if (!res || typeof res !== 'object') continue;
      try {
        this.addCampaignResource(id, res as Record<string, unknown>);
      } catch (err) {
        this.logger.warn(
          `createCampaign resource skipped: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    // Python `_create_content_prompts` → Celery；此处 → BullMQ SOCIAL_PROMPT
    if (contentVolume.length) {
      this.enqueueInitialContentPrompts(id, platforms, contentVolume, startDate, endDate);
    }

    return this.getCampaign(id);
  }

  /**
   * 按初始内容量批量建 ContentPrompt（status=generating）并入队 SOCIAL_PROMPT。
   * 对齐 Python `_create_content_prompts`。
   */
  private enqueueInitialContentPrompts(
    campaignId: string,
    platforms: unknown,
    contentVolume: Array<{ type: string; count: number }>,
    startDate: string | null,
    endDate: string | null,
  ) {
    const startMs = parseAppDate(startDate)?.getTime();
    const endMs = scheduleRangeEndMs(endDate);
    const nowMs = Date.now();
    const hasDates =
      startMs != null &&
      endMs != null &&
      Number.isFinite(startMs) &&
      Number.isFinite(endMs) &&
      endMs >= startMs;
    // 开始日为今天（或已过开始时刻）时从现在起算，避免随机到今天已过去的时间
    const rangeStartMs = hasDates ? Math.max(startMs!, nowMs) : NaN;
    const timeRangeSec =
      hasDates && Number.isFinite(rangeStartMs) && endMs! > rangeStartMs
        ? (endMs! - rangeStartMs) / 1000
        : 0;
    const totalPrompts = contentVolume.reduce((sum, it) => sum + it.count, 0);
    const now = nowIso();
    const promptIds: string[] = [];
    let globalIndex = 0;

    for (const item of contentVolume) {
      for (let i = 0; i < item.count; i++) {
        const promptId = randomUUID();
        let scheduledAt: string | null = null;
        if (hasDates && timeRangeSec > 0) {
          const offsetSec = randomDaytimeSeconds(
            timeRangeSec,
            globalIndex,
            totalPrompts,
            rangeStartMs,
          );
          scheduledAt = new Date(rangeStartMs + offsetSec * 1000).toISOString();
        }
        getDb()
          .insert(schema.contentPrompt)
          .values({
            id: promptId,
            campaignId,
            contentType: item.type,
            status: 'generating',
            textPrompt: null,
            imagePrompt: null,
            videoPrompt: null,
            scheduledAt,
            platforms: toJson(platforms ?? []),
            taskId: null,
            error: null,
            generated: false,
            contentStatus: 'pending',
            createdAt: now,
            updatedAt: now,
            durationSec: item.type === 'video_post' ? videoPromptDurationSec() : null,
          })
          .run();
        promptIds.push(promptId);
        globalIndex += 1;
      }
    }

    for (const promptId of promptIds) {
      void this.jobs
        .enqueue(JOB_NAMES.SOCIAL_PROMPT, { campaignId, promptId })
        .then((job) => {
          if (!job?.id) return;
          getDb()
            .update(schema.contentPrompt)
            .set({ taskId: String(job.id), updatedAt: nowIso() })
            .where(eq(schema.contentPrompt.id, promptId))
            .run();
        })
        .catch((err) => {
          this.logger.error(
            `enqueue SOCIAL_PROMPT failed promptId=${promptId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    }
  }

  patchCampaign(id: string, body: Record<string, unknown>) {
    const c = getDb().select().from(schema.socialCampaign).where(eq(schema.socialCampaign.id, id)).get();
    if (!c || c.deletedAt) notFound('活动不存在');

    const nextStartDate =
      body.startDate !== undefined ? ((body.startDate as string) || null) : c.startDate;
    const nextEndDate = body.endDate !== undefined ? ((body.endDate as string) || null) : c.endDate;
    const datesInPayload = body.startDate !== undefined || body.endDate !== undefined;
    const datesChanging =
      datesInPayload && (nextStartDate !== c.startDate || nextEndDate !== c.endDate);

    if (datesChanging && CAMPAIGN_DATE_LOCKED_STATUSES.has(c.status)) {
      badRequest('当前状态不可修改排期');
    }

    const nextAccountGroupId =
      body.accountGroupId !== undefined
        ? (body.accountGroupId as string) || null
        : body.account_group_id !== undefined
          ? (body.account_group_id as string) || null
          : c.accountGroupId;

    const status = datesInPayload
      ? computeCampaignStatus(nextStartDate, nextEndDate)
      : c.status;

    const nextCoverImage =
      body.coverImage !== undefined
        ? body.coverImage == null || body.coverImage === ''
          ? null
          : String(body.coverImage)
        : c.coverImage;

    getDb()
      .update(schema.socialCampaign)
      .set({
        name: body.name != null ? String(body.name) : c.name,
        description: body.description != null ? String(body.description) : c.description,
        status,
        platforms: body.platforms != null ? toJson(body.platforms) : c.platforms,
        metadata: body.metadata != null ? toJson(body.metadata) : c.metadata,
        coverImage: nextCoverImage,
        startDate: nextStartDate,
        endDate: nextEndDate,
        accountGroupId: nextAccountGroupId,
        updatedAt: nowIso(),
      })
      .where(eq(schema.socialCampaign.id, id))
      .run();
    return this.getCampaign(id);
  }

  /** Scan pending/upcoming/active campaigns and update status from dates. */
  refreshCampaignStatuses(): { checked: number; updated: number } {
    const rows = getDb()
      .select()
      .from(schema.socialCampaign)
      .where(
        and(
          isNull(schema.socialCampaign.deletedAt),
          inArray(schema.socialCampaign.status, [...CAMPAIGN_REFRESH_STATUSES]),
        ),
      )
      .all();

    let updated = 0;
    const now = new Date();
    for (const row of rows) {
      const next = computeCampaignStatus(row.startDate, row.endDate, now);
      if (next === row.status) continue;
      getDb()
        .update(schema.socialCampaign)
        .set({ status: next, updatedAt: nowIso() })
        .where(eq(schema.socialCampaign.id, row.id))
        .run();
      updated += 1;
    }
    return { checked: rows.length, updated };
  }

  deleteCampaign(id: string) {
    getDb()
      .update(schema.socialCampaign)
      .set({ deletedAt: nowIso(), updatedAt: nowIso() })
      .where(eq(schema.socialCampaign.id, id))
      .run();
    return { deleted: true };
  }

  listStrategies(type?: string) {
    const normalized = String(type || '').trim().toLowerCase();
    const typeFilter =
      normalized === 'preset' || normalized === 'custom'
        ? eq(schema.marketingStrategy.strategyType, normalized)
        : undefined;
    return getDb()
      .select()
      .from(schema.marketingStrategy)
      .where(
        typeFilter
          ? and(isNull(schema.marketingStrategy.deletedAt), typeFilter)
          : isNull(schema.marketingStrategy.deletedAt),
      )
      .orderBy(desc(schema.marketingStrategy.updatedAt))
      .all();
  }

  getStrategy(id: string) {
    const row = getDb().select().from(schema.marketingStrategy).where(eq(schema.marketingStrategy.id, id)).get();
    if (!row || row.deletedAt) notFound('策略不存在');
    return row;
  }

  createStrategy(body: Record<string, unknown>) {
    const name = String(body.name || '').trim();
    if (!name) badRequest('策略名称不能为空');
    const id = randomUUID();
    const now = nowIso();
    getDb()
      .insert(schema.marketingStrategy)
      .values({
        id,
        authorId: AUTHOR,
        name,
        description: String(body.description || ''),
        strategyType: String(body.strategyType || 'custom'),
        category: (body.category as string) || null,
        contentDirection: (body.contentDirection as string) || null,
        targetAudience: (body.targetAudience as string) || null,
        recommendedReason: (body.recommendedReason as string) || null,
        coverImage: String(body.coverImage || '').trim() || randomCoverImage(),
        isActive: body.isActive !== false,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.getStrategy(id);
  }

  patchStrategy(id: string, body: Record<string, unknown>) {
    this.getStrategy(id);
    getDb()
      .update(schema.marketingStrategy)
      .set({
        name: body.name != null ? String(body.name) : undefined,
        description: body.description != null ? String(body.description) : undefined,
        isActive: body.isActive != null ? Boolean(body.isActive) : undefined,
        updatedAt: nowIso(),
      })
      .where(eq(schema.marketingStrategy.id, id))
      .run();
    return this.getStrategy(id);
  }

  deleteStrategy(id: string) {
    getDb()
      .update(schema.marketingStrategy)
      .set({ deletedAt: nowIso(), updatedAt: nowIso() })
      .where(eq(schema.marketingStrategy.id, id))
      .run();
    return { deleted: true };
  }

  toggleStrategy(id: string) {
    const row = this.getStrategy(id);
    getDb()
      .update(schema.marketingStrategy)
      .set({ isActive: !row.isActive, updatedAt: nowIso() })
      .where(eq(schema.marketingStrategy.id, id))
      .run();
    return this.getStrategy(id);
  }

  listPrompts(campaignId: string) {
    this.getCampaign(campaignId);
    return getDb()
      .select()
      .from(schema.contentPrompt)
      .where(eq(schema.contentPrompt.campaignId, campaignId))
      .orderBy(desc(schema.contentPrompt.createdAt))
      .all()
      .map((p) => this.mapPromptRow(p));
  }

  private mapPromptRow(p: typeof schema.contentPrompt.$inferSelect) {
    const contentStatus = normalizeContentStatus(p.contentStatus, Boolean(p.generated));
    return {
      ...p,
      platforms: normalizePlatforms(p.platforms),
      contentStatus,
      generated: contentStatus === 'completed',
    };
  }

  createPrompt(campaignId: string, body: Record<string, unknown>) {
    // Python `create_content_prompt_payload`：建 generating 记录 + 入队
    if (body.regenerateOf) {
      return this.regeneratePrompt(campaignId, String(body.regenerateOf));
    }

    const campaign = this.getCampaign(campaignId);
    if (campaign.status === 'ended') badRequest('活动已结束，无法添加提示词');
    const contentType = String(body.contentType || '').trim();
    if (contentType !== 'image_post' && contentType !== 'video_post') {
      badRequest('contentType 须为 image_post 或 video_post');
    }

    const id = randomUUID();
    const now = nowIso();
    const platforms =
      body.platforms !== undefined
        ? normalizePlatforms(body.platforms)
        : normalizePlatforms(campaign.platforms);

    const scheduledAt = randomScheduledAtInCampaignRange(campaign.startDate, campaign.endDate);

    getDb()
      .insert(schema.contentPrompt)
      .values({
        id,
        campaignId,
        contentType,
        status: 'generating',
        textPrompt: null,
        imagePrompt: null,
        videoPrompt: null,
        scheduledAt,
        platforms: toJson(platforms),
        taskId: null,
        error: null,
        generated: false,
        contentStatus: 'pending',
        createdAt: now,
        updatedAt: now,
        durationSec: contentType === 'video_post' ? videoPromptDurationSec() : null,
      })
      .run();

    void this.jobs
      .enqueue(JOB_NAMES.SOCIAL_PROMPT, { campaignId, promptId: id })
      .then((job) => {
        if (!job?.id || String(job.id).startsWith('noop-')) return;
        getDb()
          .update(schema.contentPrompt)
          .set({ taskId: String(job.id), updatedAt: nowIso() })
          .where(eq(schema.contentPrompt.id, id))
          .run();
      })
      .catch((err) => {
        this.logger.error(
          `enqueue SOCIAL_PROMPT failed promptId=${id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });

    return this.getPrompt(id);
  }

  /** 重新生成提示词文案（清空旧结果，再入队）。 */
  regeneratePrompt(campaignId: string, promptId: string) {
    const p = this.getPrompt(promptId);
    if (p.campaignId !== campaignId) badRequest('提示词不属于该活动');
    const now = nowIso();
    getDb()
      .update(schema.contentPrompt)
      .set({
        status: 'generating',
        textPrompt: null,
        imagePrompt: null,
        videoPrompt: null,
        error: null,
        taskId: null,
        updatedAt: now,
      })
      .where(eq(schema.contentPrompt.id, promptId))
      .run();

    void this.jobs
      .enqueue(JOB_NAMES.SOCIAL_PROMPT, { campaignId, promptId })
      .then((job) => {
        if (!job?.id) return;
        getDb()
          .update(schema.contentPrompt)
          .set({ taskId: String(job.id), updatedAt: nowIso() })
          .where(eq(schema.contentPrompt.id, promptId))
          .run();
      })
      .catch((err) => {
        this.logger.error(
          `enqueue SOCIAL_PROMPT regenerate failed promptId=${promptId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });

    return this.getPrompt(promptId);
  }

  /** 失败重试：回到 generating 并重新入队。 */
  retryPrompt(campaignId: string, promptId: string) {
    return this.regeneratePrompt(campaignId, promptId);
  }

  getPrompt(id: string) {
    const p = getDb().select().from(schema.contentPrompt).where(eq(schema.contentPrompt.id, id)).get();
    if (!p) notFound('内容提示不存在');
    return this.mapPromptRow(p);
  }

  patchPrompt(campaignId: string, promptId: string, body: Record<string, unknown>) {
    const p = this.getPrompt(promptId);
    if (p.campaignId !== campaignId) badRequest('提示词不属于该活动');

    const nextScheduledAt =
      body.scheduledAt !== undefined
        ? body.scheduledAt == null || body.scheduledAt === ''
          ? null
          : String(body.scheduledAt)
        : p.scheduledAt;
    const nextPlatforms =
      body.platforms !== undefined ? toJson(body.platforms) : toJson(p.platforms);
    const nextTextPrompt =
      body.textPrompt !== undefined
        ? body.textPrompt == null
          ? null
          : String(body.textPrompt)
        : p.textPrompt;
    const nextImagePrompt =
      body.imagePrompt !== undefined
        ? body.imagePrompt == null
          ? null
          : String(body.imagePrompt)
        : p.imagePrompt;
    const nextVideoPrompt =
      body.videoPrompt !== undefined
        ? body.videoPrompt == null
          ? null
          : String(body.videoPrompt)
        : p.videoPrompt;
    const nextDurationSec =
      body.durationSec !== undefined
        ? body.durationSec == null || body.durationSec === ''
          ? null
          : Math.trunc(Number(body.durationSec))
        : p.durationSec;
    const nextStatus = body.status != null ? String(body.status) : p.status;

    getDb()
      .update(schema.contentPrompt)
      .set({
        textPrompt: nextTextPrompt,
        imagePrompt: nextImagePrompt,
        videoPrompt: nextVideoPrompt,
        scheduledAt: nextScheduledAt,
        platforms: nextPlatforms,
        durationSec: nextDurationSec,
        status: nextStatus,
        updatedAt: nowIso(),
      })
      .where(eq(schema.contentPrompt.id, promptId))
      .run();

    // Python：已生成关联帖子时，同步发布时间/平台到最新一条 GeneratedContent
    if (
      p.generated &&
      (body.scheduledAt !== undefined || body.platforms !== undefined)
    ) {
      const linked = getDb()
        .select()
        .from(schema.generatedContent)
        .where(
          and(
            eq(schema.generatedContent.campaignId, campaignId),
            eq(schema.generatedContent.promptId, promptId),
          ),
        )
        .orderBy(desc(schema.generatedContent.createdAt))
        .get();
      if (linked) {
        getDb()
          .update(schema.generatedContent)
          .set({
            scheduledAt:
              body.scheduledAt !== undefined ? nextScheduledAt : linked.scheduledAt,
            platforms: body.platforms !== undefined ? nextPlatforms : linked.platforms,
            updatedAt: nowIso(),
          })
          .where(eq(schema.generatedContent.id, linked.id))
          .run();
      }
    }

    return this.getPrompt(promptId);
  }

  deletePrompt(campaignId: string, promptId: string) {
    const p = this.getPrompt(promptId);
    if (p.campaignId !== campaignId) badRequest('提示词不属于该活动');
    getDb().delete(schema.contentPrompt).where(eq(schema.contentPrompt.id, promptId)).run();
    return { deleted: true };
  }

  listGenerated(campaignId: string) {
    this.getCampaign(campaignId);
    return getDb()
      .select()
      .from(schema.generatedContent)
      .where(eq(schema.generatedContent.campaignId, campaignId))
      .orderBy(desc(schema.generatedContent.createdAt))
      .all()
      .map((g) => this.mapGeneratedRow(g));
  }

  getGenerated(id: string) {
    const g = getDb().select().from(schema.generatedContent).where(eq(schema.generatedContent.id, id)).get();
    if (!g) notFound('生成内容不存在');
    return this.mapGeneratedRow(g);
  }

  private mapGeneratedRow(g: typeof schema.generatedContent.$inferSelect) {
    return {
      ...g,
      imageUrl: normalizeStoredMediaUrl(g.imageUrl),
      videoUrl: normalizeStoredMediaUrl(g.videoUrl),
      platforms: normalizePlatforms(g.platforms),
      publishResults: parsePublishResults(g.publishResults),
    };
  }

  /**
   * 立即生成帖子。发布时间/平台取自关联提示词（无则回退活动平台）。
   * 有 promptId 时写入提示词 contentStatus=generating + taskId（入队即得）。
   */
  async generateNow(campaignId: string, promptId?: string) {
    const campaign = this.getCampaign(campaignId);
    if (!promptId) {
      // 无提示词：仅建 GC（兼容旧入口）
      return this.createAndEnqueueGeneratedContent(campaignId, {
        promptId: null,
        contentType: 'image_post',
        platforms: normalizePlatforms(campaign.platforms),
        scheduledAt: null,
      });
    }
    return this.enqueueContentForPrompt(campaignId, promptId, { allowPendingOnly: true });
  }

  /**
   * 入队帖子生成（手动立即生成 / 扫描共用）。
   * @param allowPendingOnly true=仅 pending|failed；false=允许 completed（重新生成）
   */
  async enqueueContentForPrompt(
    campaignId: string,
    promptId: string,
    opts?: { allowPendingOnly?: boolean },
  ) {
    if (isQueueDisabled()) badRequest('任务队列未启用，无法生成内容');

    this.getCampaign(campaignId);
    const prompt = this.getPrompt(promptId);
    if (prompt.campaignId !== campaignId) badRequest('提示词不属于该活动');
    if (prompt.status !== 'completed') badRequest('提示词尚未就绪，无法生成内容');

    const contentStatus = normalizeContentStatus(prompt.contentStatus, prompt.generated);
    if (contentStatus === 'generating') badRequest('内容正在生成中，请稍后再试');
    if (opts?.allowPendingOnly !== false) {
      if (contentStatus === 'completed') badRequest('该提示词已生成过内容');
    } else if (contentStatus !== 'completed' && contentStatus !== 'failed') {
      // regenerate 路径：通常要求已生成过；failed 也允许再试
      if (contentStatus === 'pending') badRequest('尚未生成关联内容，请先立即生成');
    }

    const existing = getDb()
      .select()
      .from(schema.generatedContent)
      .where(
        and(
          eq(schema.generatedContent.campaignId, campaignId),
          eq(schema.generatedContent.promptId, promptId),
        ),
      )
      .orderBy(desc(schema.generatedContent.createdAt))
      .get();

    if (existing?.status === 'generating') badRequest('该内容正在生成中，请稍后再试');

    const platforms = normalizePlatforms(prompt.platforms);
    const now = nowIso();
    let gcId: string;

    if (existing && (contentStatus === 'completed' || contentStatus === 'failed')) {
      // 重新生成 / 失败重试：覆盖已有 GC
      gcId = existing.id;
      getDb()
        .update(schema.generatedContent)
        .set({
          status: 'generating',
          error: null,
          title: '生成中…',
          textContent: '',
          imageUrl: null,
          videoUrl: null,
          reviewStatus: 'pending',
          publishStatus: 'unpublished',
          publishedAt: null,
          scheduledAt: prompt.scheduledAt || null,
          platforms: toJson(platforms),
          contentType: prompt.contentType,
          taskId: null,
          updatedAt: now,
        })
        .where(eq(schema.generatedContent.id, gcId))
        .run();
    } else if (!existing) {
      gcId = randomUUID();
      getDb()
        .insert(schema.generatedContent)
        .values({
          id: gcId,
          campaignId,
          promptId,
          contentType: prompt.contentType,
          status: 'generating',
          reviewStatus: 'pending',
          title: '生成中…',
          textContent: '',
          imageUrl: null,
          videoUrl: null,
          platforms: toJson(platforms),
          taskId: null,
          error: null,
          publishStatus: 'unpublished',
          publishedAt: null,
          accountGroupId: null,
          scheduledAt: prompt.scheduledAt || null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    } else {
      // pending 但已有残留 GC：覆盖再建
      gcId = existing.id;
      getDb()
        .update(schema.generatedContent)
        .set({
          status: 'generating',
          error: null,
          title: '生成中…',
          textContent: '',
          imageUrl: null,
          videoUrl: null,
          reviewStatus: 'pending',
          publishStatus: 'unpublished',
          publishedAt: null,
          scheduledAt: prompt.scheduledAt || null,
          platforms: toJson(platforms),
          contentType: prompt.contentType,
          taskId: null,
          updatedAt: now,
        })
        .where(eq(schema.generatedContent.id, gcId))
        .run();
    }

    getDb()
      .update(schema.contentPrompt)
      .set({
        ...contentStatusPatch('generating'),
        taskId: null,
        updatedAt: now,
      })
      .where(eq(schema.contentPrompt.id, promptId))
      .run();

    try {
      const job = await this.jobs.enqueue(JOB_NAMES.SOCIAL_CONTENT, {
        campaignId,
        generatedContentId: gcId,
        promptId,
      });
      const jobId = job?.id ? String(job.id) : '';
      if (!jobId || jobId.startsWith('noop-')) {
        getDb()
          .update(schema.contentPrompt)
          .set({ ...contentStatusPatch('pending'), taskId: null, updatedAt: nowIso() })
          .where(eq(schema.contentPrompt.id, promptId))
          .run();
        badRequest('任务队列未就绪，无法生成内容');
      }
      getDb()
        .update(schema.generatedContent)
        .set({ taskId: jobId, updatedAt: nowIso() })
        .where(eq(schema.generatedContent.id, gcId))
        .run();
      getDb()
        .update(schema.contentPrompt)
        .set({ taskId: jobId, updatedAt: nowIso() })
        .where(eq(schema.contentPrompt.id, promptId))
        .run();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      getDb()
        .update(schema.contentPrompt)
        .set({ ...contentStatusPatch('pending'), taskId: null, updatedAt: nowIso() })
        .where(eq(schema.contentPrompt.id, promptId))
        .run();
      badRequest(`内容生成入队失败: ${msg}`.slice(0, 500));
    }

    return this.getGenerated(gcId);
  }

  private async createAndEnqueueGeneratedContent(
    campaignId: string,
    opts: {
      promptId: string | null;
      contentType: string;
      platforms: string[];
      scheduledAt: string | null;
    },
  ) {
    if (isQueueDisabled()) badRequest('任务队列未启用，无法生成内容');
    const id = randomUUID();
    const now = nowIso();
    getDb()
      .insert(schema.generatedContent)
      .values({
        id,
        campaignId,
        promptId: opts.promptId,
        contentType: opts.contentType,
        status: 'generating',
        reviewStatus: 'pending',
        title: '生成中…',
        textContent: '',
        imageUrl: null,
        videoUrl: null,
        platforms: toJson(opts.platforms),
        taskId: null,
        error: null,
        publishStatus: 'unpublished',
        publishedAt: null,
        accountGroupId: null,
        scheduledAt: opts.scheduledAt,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const job = await this.jobs.enqueue(JOB_NAMES.SOCIAL_CONTENT, {
      campaignId,
      generatedContentId: id,
      promptId: opts.promptId,
    });
    if (job?.id && !String(job.id).startsWith('noop-')) {
      getDb()
        .update(schema.generatedContent)
        .set({ taskId: String(job.id), updatedAt: nowIso() })
        .where(eq(schema.generatedContent.id, id))
        .run();
    }
    return this.getGenerated(id);
  }

  /**
   * 重新生成关联帖子：覆盖已有 GC，并重新从提示词拷贝 scheduledAt/platforms。
   */
  async regenerateContentForPrompt(campaignId: string, promptId: string) {
    return this.enqueueContentForPrompt(campaignId, promptId, { allowPendingOnly: false });
  }

  private campaignLike(campaign: ReturnType<SocialService['getCampaign']>) {
    return {
      name: campaign.name,
      description: campaign.description,
      goal: campaign.goal,
      platforms: Array.isArray(campaign.platforms)
        ? campaign.platforms.map(String)
        : normalizePlatforms(campaign.platforms),
      useSourceFiles: Boolean(campaign.useSourceFiles),
      useMediaFiles: Boolean(campaign.useMediaFiles),
      useBrandProfile: Boolean(campaign.useBrandProfile),
    };
  }

  /**
   * Python `_create_social_asset_from_remote_url` — 下载远端媒体并登记为 Asset。
   */
  async createSocialAssetFromRemoteUrl(opts: {
    sourceUrl: string;
    title: string;
    fallbackFileStem: string;
    durationSec?: number | null;
  }) {
    const res = await fetch(opts.sourceUrl, {
      signal: AbortSignal.timeout(300_000),
      headers: { 'User-Agent': 'Mozilla/5.0 VertaxSocial' },
    });
    if (!res.ok) throw new Error(`generated media download failed HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) throw new Error('generated media download returned empty file');

    const cleanUrl = opts.sourceUrl.split('?')[0] || opts.sourceUrl;
    let ext = extname(cleanUrl).toLowerCase();
    const contentType = (res.headers.get('content-type') || '').split(';')[0]?.trim() || null;
    if (!ext) {
      if (contentType?.includes('png')) ext = '.png';
      else if (contentType?.includes('webp')) ext = '.webp';
      else if (contentType?.includes('gif')) ext = '.gif';
      else if (contentType?.includes('mp4')) ext = '.mp4';
      else if (contentType?.includes('webm')) ext = '.webm';
      else if (contentType?.includes('jpeg') || contentType?.includes('jpg')) ext = '.jpg';
      else ext = '.bin';
    }
    const fileName = `${opts.fallbackFileStem}${ext}`;
    return this.uploadSocialAsset({
      fileName,
      contentType,
      fileBytes: buf,
      title: opts.title,
      durationSec: opts.durationSec ?? null,
    });
  }

  async handlePromptJob(campaignId: string, promptId: string) {
    const prompt = this.getPrompt(promptId);
    if (prompt.campaignId !== campaignId) {
      getDb()
        .update(schema.contentPrompt)
        .set({ status: 'failed', error: '提示词不属于该活动', taskId: null, updatedAt: nowIso() })
        .where(eq(schema.contentPrompt.id, promptId))
        .run();
      return { status: 'failed', error: 'campaign mismatch' };
    }

    getDb()
      .update(schema.contentPrompt)
      .set({ status: 'processing', error: null, updatedAt: nowIso() })
      .where(eq(schema.contentPrompt.id, promptId))
      .run();

    try {
      const campaign = this.getCampaign(campaignId);
      const camp = this.campaignLike(campaign);
      const angle = pickContentAngle();
      const brandProfile = camp.useBrandProfile ? getBrandProfile() : null;
      const { sourceResources, mediaResources } = collectCampaignMaterials(camp, campaignId);

      const textPrompt = await generateTextPrompt({
        campaign: camp,
        contentType: prompt.contentType,
        angle,
        brandProfile,
        sourceResources,
        mediaResources,
      });

      let imagePrompt: string | null = null;
      let videoPrompt: string | null = null;
      let durationSec = prompt.durationSec;

      if (prompt.contentType === 'image_post') {
        imagePrompt = await generateImagePrompt({
          campaign: camp,
          textPrompt,
          angle,
          brandProfile,
          sourceResources,
          mediaResources,
        });
      } else if (prompt.contentType === 'video_post') {
        durationSec = Math.max(1, Math.min(Number(durationSec ?? videoPromptDurationSec()), 15));
        videoPrompt = await generateVideoPrompt({
          campaign: camp,
          textPrompt,
          durationSec,
          angle,
          brandProfile,
          sourceResources,
          mediaResources,
        });
      }

      getDb()
        .update(schema.contentPrompt)
        .set({
          textPrompt,
          imagePrompt,
          videoPrompt,
          durationSec: durationSec ?? null,
          status: 'completed',
          ...contentStatusPatch('pending'),
          error: null,
          updatedAt: nowIso(),
        })
        .where(eq(schema.contentPrompt.id, promptId))
        .run();
      return { status: 'completed', prompt_id: promptId };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`generate content prompt failed ${promptId}: ${message}`);
      getDb()
        .update(schema.contentPrompt)
        .set({
          status: 'failed',
          error: message.slice(0, 2000),
          updatedAt: nowIso(),
        })
        .where(eq(schema.contentPrompt.id, promptId))
        .run();
      return { status: 'failed', error: message };
    } finally {
      // 文案任务结束必须清空 taskId，避免挡住帖子预生成扫描
      getDb()
        .update(schema.contentPrompt)
        .set({ taskId: null, updatedAt: nowIso() })
        .where(eq(schema.contentPrompt.id, promptId))
        .run();
    }
  }

  async handleContentJob(campaignId: string, generatedContentId: string, promptId?: string) {
    const gc = this.getGenerated(generatedContentId);
    const resolvedPromptId = promptId || gc.promptId || undefined;
    const prompt = resolvedPromptId ? this.getPrompt(resolvedPromptId) : null;
    if (!prompt) {
      getDb()
        .update(schema.generatedContent)
        .set({ status: 'failed', error: '关联内容提示词不存在', updatedAt: nowIso() })
        .where(eq(schema.generatedContent.id, generatedContentId))
        .run();
      return { status: 'failed', error: 'prompt not found' };
    }

    let contentOutcome: ContentGenStatus = 'failed';
    try {
      const campaign = this.getCampaign(campaignId);
      const camp = this.campaignLike(campaign);
      const brandProfile = camp.useBrandProfile ? getBrandProfile() : null;
      const { sourceResources, mediaResources } = collectCampaignMaterials(camp, campaignId);
      const campaignContext = buildCampaignContext(camp, brandProfile, sourceResources, mediaResources);

      const copy = await generatePostCopy({
        textPrompt: prompt.textPrompt || '',
        campaignContext,
        brandProfile,
        hasMaterials: Boolean(sourceResources.length || mediaResources.length),
      });

      let imageUrl: string | null = gc.imageUrl;
      let videoUrl: string | null = gc.videoUrl;
      let durationSec = prompt.durationSec;

      const postAnchor =
        copy.title || copy.textContent
          ? `\n\nThis media must match the final post copy below ` +
            `(same selling point, scene, and tone; do not invent a different story):\n` +
            `Title: ${(copy.title || '').trim()}\n` +
            `Body: ${(copy.textContent || '').trim()}`
          : '';

      const contentType = prompt.contentType || gc.contentType;

      if (contentType === 'image_post' && prompt.imagePrompt) {
        const imagePromptText =
          `${prompt.imagePrompt.trim()}${postAnchor}\n\n` +
          'Hard constraints for the final image: ' +
          'all on-image text must be in English only; ' +
          'no Chinese characters; ' +
          'no buttons, CTA bars, or call-to-action UI ' +
          '(no Explore/Download/Learn more/Click here style prompts), ' +
          'even if the post body has a CTA; ' +
          'no QR codes or barcodes; ' +
          'no watermarks; ' +
          "no 'AI generated' / 'AI 生成' labels or similar markings.";
        const remoteUrl = await generateImage(imagePromptText);
        const asset = await this.createSocialAssetFromRemoteUrl({
          sourceUrl: remoteUrl,
          title: `gc_image_${generatedContentId.slice(0, 12)}`,
          fallbackFileStem: `gc_image_${generatedContentId.slice(0, 12)}`,
        });
        imageUrl = asset.publicUrl;
      } else if (contentType === 'video_post' && prompt.videoPrompt) {
        durationSec = Math.max(1, Math.min(Number(durationSec ?? videoPromptDurationSec()), 15));
        if (prompt.durationSec !== durationSec) {
          getDb()
            .update(schema.contentPrompt)
            .set({ durationSec, updatedAt: nowIso() })
            .where(eq(schema.contentPrompt.id, prompt.id))
            .run();
        }
        const videoPromptText =
          `${prompt.videoPrompt.trim()}${postAnchor}\n\n` +
          'Hard constraints for the final video: ' +
          'treat Next Scene storyboard beats as one continuous clip; ' +
          'honor shot-level 时长 ranges as narrative pacing within the clip; ' +
          'all speech, voiceover, dialogue, and on-screen text/captions must be English only; ' +
          'no Chinese characters; no Chinese narration or Chinese subtitles; ' +
          'no gibberish, illegible fake glyphs, or invented dashboard/UI readouts; ' +
          'stable camera only—gentle push/pan/track; ' +
          'no radical zoom blur, kaleidoscope, mirrored ghosting, or flipped duplicate frames; ' +
          'one coherent visual style and subject continuity across the whole clip; ' +
          'physically plausible hands, limbs, and props—no melted fingers, impossible mechanisms, or object morphing; ' +
          'Voice polish: natural human English speech only—no robotic, synthetic, or AI-sounding voice; ' +
          'clear single speaker, unhurried natural pace, clean close-mic tone; ' +
          'if off-screen voiceover, lips stay closed; no muddy/overlapping talk; ' +
          'ambient bed soft so speech stays intelligible; ' +
          'no guiding CTAs in captions, voiceover, or on-screen UI ' +
          '(no Subscribe/Follow/Learn more/Download/Click here/留言评论 style prompts); ' +
          'no beckoning-to-camera or sign-holding call-to-action gestures; ' +
          'no QR codes or link teasers; ' +
          'even if the post body has a CTA, do not put it in the video; ' +
          'no watermarks; no \'AI generated\' / \'AI 生成\' labels; ' +
          'no invented metrics, percentage HUDs, or compliance badges; ' +
          'no vertical split-screen seam or duplicate half-frame; ' +
          'no cut-off or repeated on-screen text; ' +
          'do not embed aspect ratio, resolution, or fps API parameters.';
        const remoteUrl = await generateVideo(videoPromptText, { duration: durationSec });
        const asset = await this.createSocialAssetFromRemoteUrl({
          sourceUrl: remoteUrl,
          title: `gc_video_${generatedContentId.slice(0, 12)}`,
          fallbackFileStem: `gc_video_${generatedContentId.slice(0, 12)}`,
          durationSec,
        });
        videoUrl = asset.publicUrl;
      }

      // 完成时再次对齐提示词的发布时间/平台（重新生成场景尤其重要）
      getDb()
        .update(schema.generatedContent)
        .set({
          status: 'completed',
          title: clampPostTitle(copy.title),
          textContent: clampPostBody(copy.textContent),
          imageUrl,
          videoUrl,
          contentType,
          scheduledAt: prompt.scheduledAt || null,
          platforms: toJson(normalizePlatforms(prompt.platforms)),
          error: null,
          updatedAt: nowIso(),
        })
        .where(eq(schema.generatedContent.id, generatedContentId))
        .run();

      contentOutcome = 'completed';
      return { status: 'completed', generated_content_id: generatedContentId };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`generate content failed ${generatedContentId}: ${message}`);
      contentOutcome = 'failed';
      getDb()
        .update(schema.generatedContent)
        .set({
          status: 'failed',
          error: message.slice(0, 2000),
          updatedAt: nowIso(),
        })
        .where(eq(schema.generatedContent.id, generatedContentId))
        .run();
      return { status: 'failed', error: message };
    } finally {
      getDb()
        .update(schema.contentPrompt)
        .set({
          ...contentStatusPatch(contentOutcome),
          taskId: null,
          updatedAt: nowIso(),
        })
        .where(eq(schema.contentPrompt.id, prompt.id))
        .run();
    }
  }

  /**
   * 5 分钟扫描：upcoming/active 活动下，计划发布时间前 2 天内、尚未生成且无 taskId 的提示词，入队生成。
   * 过期：已达/超过计划发布时间完整时分秒即跳过（无 24h 宽限）。
   */
  async scanPregenerateContentPrompts(): Promise<{ checked: number; enqueued: number; skipped: number }> {
    const campaigns = getDb()
      .select({ id: schema.socialCampaign.id })
      .from(schema.socialCampaign)
      .where(
        and(
          isNull(schema.socialCampaign.deletedAt),
          inArray(schema.socialCampaign.status, ['upcoming', 'active']),
        ),
      )
      .all();

    if (campaigns.length === 0) return { checked: 0, enqueued: 0, skipped: 0 };

    const campaignIds = campaigns.map((c) => c.id);
    const prompts = getDb()
      .select()
      .from(schema.contentPrompt)
      .where(
        and(
          inArray(schema.contentPrompt.campaignId, campaignIds),
          eq(schema.contentPrompt.status, 'completed'),
          eq(schema.contentPrompt.contentStatus, 'pending'),
          isNull(schema.contentPrompt.taskId),
        ),
      )
      .all();

    const nowMs = Date.now();
    let enqueued = 0;
    let skipped = 0;

    for (const row of prompts) {
      const scheduled = parseAppDate(row.scheduledAt);
      if (!scheduled) {
        skipped += 1;
        continue;
      }
      const scheduledMs = scheduled.getTime();
      // 已达/超过计划发布时间（完整时分秒）：不再自动生成
      if (nowMs >= scheduledMs) {
        skipped += 1;
        continue;
      }
      // 尚未进入「计划发布时间前 2 天」窗口
      if (nowMs < scheduledMs - PREGENERATE_LEAD_MS) {
        skipped += 1;
        continue;
      }
      try {
        await this.enqueueContentForPrompt(row.campaignId, row.id, { allowPendingOnly: true });
        enqueued += 1;
      } catch (err) {
        skipped += 1;
        this.logger.warn(
          `pregenerate enqueue failed promptId=${row.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return { checked: prompts.length, enqueued, skipped };
  }

  /**
   * 独立 5 分钟：寻找已生成、未标「不发布」、计划发布时间已到、尚未发布的帖子并入队浏览器发布。
   * 过期：超过计划发布时间 24 小时仍未发布的不再自动找回；reviewStatus=rejected 永不入队。
   */
  async scanDueBrowserPublish(): Promise<{ checked: number; enqueued: number; skipped: number }> {
    const campaigns = getDb()
      .select({
        id: schema.socialCampaign.id,
        accountGroupId: schema.socialCampaign.accountGroupId,
      })
      .from(schema.socialCampaign)
      .where(
        and(
          isNull(schema.socialCampaign.deletedAt),
          inArray(schema.socialCampaign.status, ['upcoming', 'active']),
        ),
      )
      .all();
    if (campaigns.length === 0) return { checked: 0, enqueued: 0, skipped: 0 };

    const campaignIds = campaigns.map((c) => c.id);
    const groupByCampaign = new Map(campaigns.map((c) => [c.id, c.accountGroupId]));

    const rows = getDb()
      .select()
      .from(schema.generatedContent)
      .where(
        and(
          inArray(schema.generatedContent.campaignId, campaignIds),
          eq(schema.generatedContent.status, 'completed'),
          eq(schema.generatedContent.publishStatus, 'unpublished'),
          // 明确「不发布」不进自动发布
          ne(schema.generatedContent.reviewStatus, 'rejected'),
        ),
      )
      .all();

    const nowMs = Date.now();
    let enqueued = 0;
    let skipped = 0;

    for (const row of rows) {
      if (row.reviewStatus === 'rejected') {
        skipped += 1;
        continue;
      }
      const scheduled = parseAppDate(row.scheduledAt);
      if (!scheduled) {
        skipped += 1;
        continue;
      }
      const scheduledMs = scheduled.getTime();
      // 1) 未到计划发布时间
      if (nowMs < scheduledMs) {
        skipped += 1;
        continue;
      }
      // 2) 超过计划发布时间 24 小时：不再自动发布
      if (nowMs >= scheduledMs + AUTO_PUBLISH_GRACE_MS) {
        skipped += 1;
        continue;
      }
      const accountGroupId = String(
        row.accountGroupId || groupByCampaign.get(row.campaignId) || '',
      ).trim();
      if (!accountGroupId) {
        skipped += 1;
        continue;
      }
      const platforms = normalizePlatforms(row.platforms);
      if (platforms.length === 0) {
        skipped += 1;
        continue;
      }
      try {
        await this.startBrowserPublish(row.id, { accountGroupId, platforms });
        enqueued += 1;
      } catch (err) {
        skipped += 1;
        this.logger.warn(
          `auto-publish enqueue failed gcId=${row.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return { checked: rows.length, enqueued, skipped };
  }

  getSocialAutomationSettings() {
    const row = this.ensureTaskSettingsRow();
    return {
      autoGenerateEnabled: row.socialAutoGenerateEnabled !== false,
      autoPublishEnabled: row.socialAutoPublishEnabled !== false,
      updatedAt: row.updatedAt,
    };
  }

  patchSocialAutomationSettings(body: {
    autoGenerateEnabled?: boolean;
    autoPublishEnabled?: boolean;
  }) {
    const row = this.ensureTaskSettingsRow();
    const next = {
      socialAutoGenerateEnabled:
        body.autoGenerateEnabled !== undefined
          ? Boolean(body.autoGenerateEnabled)
          : row.socialAutoGenerateEnabled !== false,
      socialAutoPublishEnabled:
        body.autoPublishEnabled !== undefined
          ? Boolean(body.autoPublishEnabled)
          : row.socialAutoPublishEnabled !== false,
      updatedAt: nowIso(),
    };
    getDb().update(schema.taskSettings).set(next).where(eq(schema.taskSettings.id, 1)).run();
    return this.getSocialAutomationSettings();
  }

  private ensureTaskSettingsRow() {
    let row = getDb().select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get();
    if (!row) {
      const now = nowIso();
      getDb()
        .insert(schema.taskSettings)
        .values({
          id: 1,
          discoveryEnabled: false,
          discoveryInfoEnabled: false,
          kbEnabled: true,
          growthEnabled: true,
          socialAutoGenerateEnabled: true,
          socialAutoPublishEnabled: true,
          updatedAt: now,
        })
        .run();
      row = getDb().select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get()!;
    }
    return row;
  }

  isSocialAutoGenerateEnabled(): boolean {
    return this.ensureTaskSettingsRow().socialAutoGenerateEnabled !== false;
  }

  isSocialAutoPublishEnabled(): boolean {
    return this.ensureTaskSettingsRow().socialAutoPublishEnabled !== false;
  }

  patchGenerated(id: string, body: Record<string, unknown>) {
    const g = getDb().select().from(schema.generatedContent).where(eq(schema.generatedContent.id, id)).get();
    if (!g) notFound('生成内容不存在');
    const nextAccountGroupId =
      body.accountGroupId !== undefined
        ? (body.accountGroupId as string) || null
        : body.account_group_id !== undefined
          ? (body.account_group_id as string) || null
          : g.accountGroupId;
    getDb()
      .update(schema.generatedContent)
      .set({
        reviewStatus: body.reviewStatus != null ? String(body.reviewStatus) : g.reviewStatus,
        textContent: body.textContent != null ? String(body.textContent) : g.textContent,
        platforms: body.platforms != null ? toJson(body.platforms) : g.platforms,
        scheduledAt: body.scheduledAt != null ? String(body.scheduledAt) : g.scheduledAt,
        accountGroupId: nextAccountGroupId,
        updatedAt: nowIso(),
      })
      .where(eq(schema.generatedContent.id, id))
      .run();
    return this.getGenerated(id);
  }

  /**
   * Python `update_generated_content_text_payload` —
   * PATCH /generated-contents/:id/text 支持 title / textContent / imageUrl / videoUrl。
   * 以「字段是否出现在 body」为准（允许空串清空）。
   */
  patchGeneratedText(id: string, body: Record<string, unknown>) {
    const updateTitle = Object.prototype.hasOwnProperty.call(body, 'title');
    const updateText =
      Object.prototype.hasOwnProperty.call(body, 'textContent') ||
      Object.prototype.hasOwnProperty.call(body, 'text_content');
    const updateImage = Object.prototype.hasOwnProperty.call(body, 'imageUrl');
    const updateVideo = Object.prototype.hasOwnProperty.call(body, 'videoUrl');
    if (!updateTitle && !updateText && !updateImage && !updateVideo) {
      badRequest('title, textContent, imageUrl or videoUrl is required');
    }

    const g = getDb().select().from(schema.generatedContent).where(eq(schema.generatedContent.id, id)).get();
    if (!g) notFound('生成内容不存在');

    const next: {
      title?: string | null;
      textContent?: string | null;
      imageUrl?: string | null;
      videoUrl?: string | null;
      updatedAt: string;
    } = { updatedAt: nowIso() };

    if (updateTitle) {
      if (body.title != null && typeof body.title !== 'string') badRequest('title must be a string');
      const normalized = String(body.title ?? '').trim();
      if (normalized.length > POST_TITLE_MAX_CHARS) {
        badRequest(`标题不能超过 ${POST_TITLE_MAX_CHARS} 字`);
      }
      next.title = normalized || null;
    }
    if (updateText) {
      const raw = Object.prototype.hasOwnProperty.call(body, 'textContent')
        ? body.textContent
        : body.text_content;
      if (raw != null && typeof raw !== 'string') badRequest('textContent must be a string');
      const normalized = String(raw ?? '').trim();
      if (normalized.length > POST_BODY_MAX_CHARS) {
        badRequest(`正文不能超过 ${POST_BODY_MAX_CHARS} 字`);
      }
      next.textContent = normalized || null;
    }
    if (updateImage) {
      if (body.imageUrl != null && typeof body.imageUrl !== 'string') badRequest('imageUrl must be a string');
      const normalized = String(body.imageUrl ?? '').trim();
      next.imageUrl = normalized || null;
    }
    if (updateVideo) {
      if (body.videoUrl != null && typeof body.videoUrl !== 'string') badRequest('videoUrl must be a string');
      const normalized = String(body.videoUrl ?? '').trim();
      next.videoUrl = normalized || null;
    }

    getDb()
      .update(schema.generatedContent)
      .set(next)
      .where(eq(schema.generatedContent.id, id))
      .run();
    return this.getGenerated(id);
  }

  /** @deprecated 改用 startBrowserPublish；保留仅写库的兼容入口 */
  publishGenerated(id: string) {
    getDb()
      .update(schema.generatedContent)
      .set({ publishStatus: 'published', publishedAt: nowIso(), updatedAt: nowIso() })
      .where(eq(schema.generatedContent.id, id))
      .run();
    return { published: true, id };
  }

  private resolveMediaLocalPath(publicUrl: string | null | undefined): string | null {
    const url = String(publicUrl || '').trim();
    if (!url) return null;
    if (existsSync(url) && statSync(url).isFile()) return pathResolve(url);
    const assetId = extractAssetIdFromPublicUrl(url);
    if (!assetId) return null;
    const row = getDb().select().from(schema.asset).where(eq(schema.asset.id, assetId)).get();
    if (!row?.storageKey || row.storageKey.startsWith('web://')) return null;
    try {
      const filePath = resolveUnderUploadRoot(row.storageKey);
      if (existsSync(filePath) && statSync(filePath).isFile()) return filePath;
    } catch {
      return null;
    }
    return null;
  }

  /** 按「帖子 id + 平台 key」落盘最近一次发布日志。 */
  private persistPlatformPublishLog(gcId: string, rec: PlatformPublishRecord) {
    try {
      savePlatformPublishLog({
        contentId: gcId,
        platform: rec.platform,
        status: rec.status,
        lines: rec.lines || [],
        error: rec.error ?? null,
        url: rec.url ?? null,
        postId: rec.postId ?? null,
        startedAt: rec.startedAt ?? null,
        finishedAt: rec.finishedAt ?? null,
        updatedAt: nowIso(),
      });
    } catch (err) {
      this.logger.warn(
        `persist publish log failed gc=${gcId} platform=${rec.platform}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  getPlatformPublishLog(gcId: string, platform: string) {
    const row = getDb().select().from(schema.generatedContent).where(eq(schema.generatedContent.id, gcId)).get();
    if (!row) notFound('生成内容不存在');
    const key = String(platform || '').trim();
    if (!key) badRequest('缺少平台');
    // 发布中 / 本轮已重置的 live 优先，避免读到上一轮落盘日志
    const live = parsePublishResults(row.publishResults).find((r) => r.platform === key);
    if (
      live &&
      (row.publishStatus === 'publishing' ||
        live.status === 'running' ||
        live.status === 'pending' ||
        live.lines.length > 0)
    ) {
      return {
        contentId: gcId,
        platform: key,
        status: live.status,
        lines: live.lines,
        error: live.error ?? null,
        url: live.url ?? null,
        postId: live.postId ?? null,
        startedAt: live.startedAt ?? null,
        finishedAt: live.finishedAt ?? null,
        updatedAt: row.updatedAt,
        source: 'live' as const,
      };
    }
    const stored = loadPlatformPublishLog(gcId, key);
    if (!stored) {
      return {
        contentId: gcId,
        platform: key,
        status: live?.status ?? 'pending',
        lines: live?.lines ?? [],
        error: live?.error ?? null,
        url: live?.url ?? null,
        postId: live?.postId ?? null,
        startedAt: live?.startedAt ?? null,
        finishedAt: live?.finishedAt ?? null,
        updatedAt: row.updatedAt,
        source: live ? ('live' as const) : ('empty' as const),
      };
    }
    return { ...stored, source: 'stored' as const };
  }

  private writePublishResults(gcId: string, results: PlatformPublishRecord[], extra?: {
    publishStatus?: string;
    publishedAt?: string | null;
  }) {
    const now = nowIso();
    getDb()
      .update(schema.generatedContent)
      .set({
        publishResults: toJson(results),
        ...(extra?.publishStatus != null ? { publishStatus: extra.publishStatus } : {}),
        ...(extra && Object.prototype.hasOwnProperty.call(extra, 'publishedAt')
          ? { publishedAt: extra.publishedAt ?? null }
          : {}),
        updatedAt: now,
      })
      .where(eq(schema.generatedContent.id, gcId))
      .run();
  }

  private summarizePublishStatus(results: PlatformPublishRecord[]): {
    publishStatus: 'published' | 'partial_failed' | 'failed';
    publishedAt: string | null;
  } {
    const terminal = results.filter((r) => r.status !== 'pending' && r.status !== 'running');
    const successCount = terminal.filter((r) => r.status === 'success').length;
    const failCount = terminal.filter((r) => r.status === 'failed' || r.status === 'skipped').length;
    if (successCount > 0 && failCount === 0) {
      return { publishStatus: 'published', publishedAt: nowIso() };
    }
    if (successCount > 0 && failCount > 0) {
      return { publishStatus: 'partial_failed', publishedAt: nowIso() };
    }
    return { publishStatus: 'failed', publishedAt: null };
  }

  /**
   * 入队浏览器发布（CAS → publishing）。opencli 在 worker 中执行。
   */
  async startBrowserPublish(
    gcId: string,
    body: { accountGroupId?: string; platforms?: string[] },
  ) {
    if (isQueueDisabled()) badRequest('任务队列未启用，无法发布');

    const row = getDb().select().from(schema.generatedContent).where(eq(schema.generatedContent.id, gcId)).get();
    if (!row) notFound('生成内容不存在');
    if (row.publishStatus === 'publishing') badRequest('正在发布中，请勿重复操作');
    if (row.status !== 'completed') badRequest('内容尚未生成完成，无法发布');

    const accountGroupId = String(body.accountGroupId || row.accountGroupId || '').trim();
    if (!accountGroupId) badRequest('请先选择账号分组');

    const platformsThisRound = normalizePlatforms(
      body.platforms?.length ? body.platforms : row.platforms,
    );
    if (platformsThisRound.length === 0) badRequest('请至少选择一个平台');

    // 自动审核通过（与旧前端 ensureApproved 一致）
    const reviewStatus = row.reviewStatus === 'rejected' ? row.reviewStatus : 'approved';
    if (row.reviewStatus === 'rejected') badRequest('内容已拒绝，无法发布');

    // 入队时不清理本轮勾选平台的上次状态/日志；等 worker 真正跑到该平台再清
    const prevResults = parsePublishResults(row.publishResults);
    const thisRoundSet = new Set(platformsThisRound);

    // platforms 字段取并集，避免本轮少选把历史平台从帖子配置里抹掉
    const platformsUnion = normalizePlatforms([
      ...normalizePlatforms(row.platforms),
      ...platformsThisRound,
    ]);

    const now = nowIso();
    getDb()
      .update(schema.generatedContent)
      .set({
        accountGroupId,
        platforms: toJson(platformsUnion),
        reviewStatus,
        publishStatus: 'publishing',
        updatedAt: now,
      })
      .where(eq(schema.generatedContent.id, gcId))
      .run();

    const markThisRoundFailed = (error: string): PlatformPublishRecord[] => {
      const next = prevResults.map((r) =>
        thisRoundSet.has(r.platform)
          ? { ...r, status: 'failed' as const, error, finishedAt: nowIso() }
          : r,
      );
      for (const platform of platformsThisRound) {
        if (!next.some((r) => r.platform === platform)) {
          next.push({
            platform,
            status: 'failed',
            lines: [],
            error,
            url: null,
            postId: null,
            startedAt: null,
            finishedAt: nowIso(),
          });
        }
      }
      return next;
    };

    try {
      const job = await this.jobs.enqueue(
        JOB_NAMES.SOCIAL_PUBLISH,
        { generatedContentId: gcId, platforms: platformsThisRound },
        {
          jobId: `social-publish-${gcId}`,
          attempts: 1,
          removeOnComplete: true,
          removeOnFail: true,
        },
      );
      if (!job?.id || String(job.id).startsWith('noop-')) {
        const failed = markThisRoundFailed('任务队列未就绪');
        const summary = this.summarizePublishStatus(failed);
        this.writePublishResults(gcId, failed, {
          publishStatus: summary.publishStatus,
          publishedAt: summary.publishedAt ?? row.publishedAt,
        });
        badRequest('任务队列未就绪，无法发布');
      }
      getDb()
        .update(schema.generatedContent)
        .set({ taskId: String(job.id), updatedAt: nowIso() })
        .where(eq(schema.generatedContent.id, gcId))
        .run();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const failed = markThisRoundFailed(`入队失败: ${msg}`.slice(0, 500));
      const summary = this.summarizePublishStatus(failed);
      this.writePublishResults(gcId, failed, {
        publishStatus: summary.publishStatus,
        publishedAt: summary.publishedAt ?? row.publishedAt,
      });
      badRequest(`发布任务入队失败: ${msg}`.slice(0, 500));
    }

    return this.getGenerated(gcId);
  }

  /**
   * Worker 执行体：顺序 opencli publish，进度写入 publishResults，finally 退出 publishing。
   * 某平台真正开跑时才清空该平台上次状态与落盘日志。
   */
  async executeBrowserPublish(gcId: string, platforms?: string[]) {
    const row = getDb().select().from(schema.generatedContent).where(eq(schema.generatedContent.id, gcId)).get();
    if (!row) {
      this.logger.warn(`executeBrowserPublish: gc ${gcId} missing`);
      return { skipped: true, reason: 'missing' };
    }
    if (row.publishStatus !== 'publishing') {
      this.logger.warn(`executeBrowserPublish: gc ${gcId} status=${row.publishStatus}, skip`);
      return { skipped: true, reason: 'not_publishing' };
    }

    let results = parsePublishResults(row.publishResults);
    const fromJob = normalizePlatforms(platforms);
    const fromPending = results
      .filter((r) => r.status === 'pending' || r.status === 'running')
      .map((r) => r.platform);
    const targets = fromJob.length
      ? fromJob
      : fromPending.length
        ? normalizePlatforms(fromPending)
        : normalizePlatforms(row.platforms);
    const targetSet = new Set(targets);

    const accountGroupId = String(row.accountGroupId || '').trim();
    const text = buildPublishContentText(row.title, row.textContent);
    const imagePath = this.resolveMediaLocalPath(row.imageUrl);
    const videoPath = this.resolveMediaLocalPath(row.videoUrl);
    const dryRun = this.appSettings.isDebugModeEnabled();
    if (dryRun) {
      this.logger.log(`executeBrowserPublish ${gcId}: debug mode → dry-run`);
    }

    const flushThrottle = new Map<string, number>();
    const appendLine = (platform: string, line: string) => {
      const idx = results.findIndex((r) => r.platform === platform);
      if (idx < 0) return;
      const rec = results[idx]!;
      rec.lines = [...rec.lines, line].slice(-PUBLISH_LINES_MAX);
      results[idx] = rec;
      const now = Date.now();
      const last = flushThrottle.get(platform) || 0;
      if (now - last >= 300) {
        flushThrottle.set(platform, now);
        this.writePublishResults(gcId, results);
      }
    };

    const failTargets = (error: string) => {
      const next = results.map((r) =>
        targetSet.has(r.platform)
          ? {
              ...r,
              status: 'failed' as const,
              error: r.error || error,
              finishedAt: nowIso(),
            }
          : r,
      );
      for (const platform of targets) {
        if (!next.some((r) => r.platform === platform)) {
          next.push({
            platform,
            status: 'failed',
            lines: [],
            error,
            url: null,
            postId: null,
            startedAt: null,
            finishedAt: nowIso(),
          });
        }
      }
      results = next;
    };

    try {
      if (!accountGroupId) {
        failTargets('缺少账号分组');
        for (const rec of results) {
          if (targetSet.has(rec.platform) && rec.status === 'failed') {
            this.persistPlatformPublishLog(gcId, rec);
          }
        }
      } else if (!text.trim()) {
        failTargets('正文为空，无法发布');
        for (const rec of results) {
          if (targetSet.has(rec.platform) && rec.status === 'failed') {
            this.persistPlatformPublishLog(gcId, rec);
          }
        }
      } else {
        let publishedInThisRun = 0;
        for (const platform of targets) {
          // 立即发布 / 重新发布 / job：相邻社媒之间同步间隔 5 秒
          if (publishedInThisRun > 0) {
            await sleepMs(PUBLISH_PLATFORM_GAP_MS);
          }
          publishedInThisRun += 1;

          // 真正轮到该平台：清空上次状态与落盘日志，再标为 running
          clearPlatformPublishLog(gcId, platform);
          const startedAt = nowIso();
          const blank: PlatformPublishRecord = {
            platform,
            status: 'running',
            lines: [],
            error: null,
            url: null,
            postId: null,
            startedAt,
            finishedAt: null,
          };
          const idxExisting = results.findIndex((r) => r.platform === platform);
          if (idxExisting >= 0) results[idxExisting] = blank;
          else results.push(blank);
          this.writePublishResults(gcId, results);

          const i = results.findIndex((r) => r.platform === platform);
          if (i < 0) continue;

          const needsImages = platform === 'instagram';
          const needsVideos = platform === 'tiktok' || platform === 'youtube';
          const images: string[] = imagePath ? [imagePath] : [];
          const videos: string[] = videoPath ? [videoPath] : [];

          if (needsImages && images.length === 0) {
            results[i] = {
              ...results[i]!,
              status: 'failed',
              error: 'Instagram 发布需要图片',
              finishedAt: nowIso(),
            };
            this.writePublishResults(gcId, results);
            this.persistPlatformPublishLog(gcId, results[i]!);
            continue;
          }
          if (needsVideos && videos.length === 0) {
            results[i] = {
              ...results[i]!,
              status: 'failed',
              error: `${platform === 'tiktok' ? 'TikTok' : 'YouTube'} 发布需要视频`,
              finishedAt: nowIso(),
            };
            this.writePublishResults(gcId, results);
            this.persistPlatformPublishLog(gcId, results[i]!);
            continue;
          }

          try {
            const publishOpts: {
              text: string;
              images?: string[];
              videos?: string[];
              onLine: (line: string) => void;
              dryRun?: boolean;
            } = {
              text,
              onLine: (line) => appendLine(platform, line),
              dryRun,
            };
            if (images.length && (platform === 'linkedin' || platform === 'x' || platform === 'twitter' || platform === 'facebook' || platform === 'instagram')) {
              publishOpts.images = images;
            }
            if (videos.length && (platform === 'facebook' || platform === 'tiktok' || platform === 'youtube')) {
              publishOpts.videos = videos;
            }
            // linkedin/x 仅支持 images；有视频无图时不传 videos

            const outcome = await this.browser.publish(accountGroupId, platform, publishOpts);
            if (outcome.ok) {
              if (dryRun) appendLine(platform, '[调试模式] dry-run 成功，视为发布成功');
              results[i] = {
                ...results[i]!,
                status: 'success',
                url: outcome.url ?? null,
                postId: outcome.postId ?? null,
                error: null,
                finishedAt: nowIso(),
              };
            } else {
              results[i] = {
                ...results[i]!,
                status: 'failed',
                url: outcome.url ?? null,
                postId: outcome.postId ?? null,
                error: (outcome.error || '发布失败').slice(0, 800),
                finishedAt: nowIso(),
              };
              if (outcome.error) appendLine(platform, `错误: ${outcome.error}`);
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            results[i] = {
              ...results[i]!,
              status: 'failed',
              error: msg.slice(0, 800),
              finishedAt: nowIso(),
            };
            appendLine(platform, `错误: ${msg}`);
          }
          this.writePublishResults(gcId, results);
          this.persistPlatformPublishLog(gcId, results[i]!);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`executeBrowserPublish ${gcId}: ${msg}`);
      results = results.map((r) =>
        targetSet.has(r.platform) && (r.status === 'pending' || r.status === 'running')
          ? { ...r, status: 'failed', error: r.error || msg.slice(0, 800), finishedAt: nowIso() }
          : r,
      );
    } finally {
      // 本轮仍 running/pending 的收尾为 failed，避免卡在 publishing；未本轮的平台保持原状
      results = results.map((r) =>
        targetSet.has(r.platform) && (r.status === 'pending' || r.status === 'running')
          ? { ...r, status: 'failed', error: r.error || '发布中断', finishedAt: nowIso() }
          : r,
      );
      const summary = this.summarizePublishStatus(results);
      // 若已有成功平台且 DB 里早有 publishedAt，保留首次成功时间
      let publishedAt = summary.publishedAt;
      if (summary.publishStatus !== 'failed') {
        const existingPublishedAt = row.publishedAt;
        if (existingPublishedAt) publishedAt = existingPublishedAt;
      }
      this.writePublishResults(gcId, results, {
        publishStatus: summary.publishStatus,
        publishedAt,
      });
      for (const rec of results) {
        if (
          targetSet.has(rec.platform) &&
          (rec.status === 'success' || rec.status === 'failed' || rec.status === 'skipped')
        ) {
          this.persistPlatformPublishLog(gcId, rec);
        }
      }
    }

    return { ok: true, id: gcId, publishStatus: this.getGenerated(gcId).publishStatus };
  }

  calendar(start?: string, end?: string) {
    const db = getDb();
    // 先取未删除活动，再在内存里按区间重叠过滤。
    // SQLite 对 NULL start/end 的 gte/lte 会整行丢弃；日期字符串格式也不统一（空格 / T / 时区）。
    const campaigns = db
      .select()
      .from(schema.socialCampaign)
      .where(isNull(schema.socialCampaign.deletedAt))
      .orderBy(asc(schema.socialCampaign.startDate))
      .all()
      .map((c) => this.mapCampaign(c))
      .filter((c) => campaignStartInRange(c.startDate, start, end));

    const contentConds = [];
    if (start) contentConds.push(gte(schema.generatedContent.scheduledAt, start));
    if (end) contentConds.push(lte(schema.generatedContent.scheduledAt, end));

    const generatedRows = contentConds.length
      ? db
          .select()
          .from(schema.generatedContent)
          .where(and(...contentConds))
          .orderBy(asc(schema.generatedContent.scheduledAt))
          .limit(500)
          .all()
      : db
          .select()
          .from(schema.generatedContent)
          .orderBy(asc(schema.generatedContent.scheduledAt))
          .limit(500)
          .all();

    const promptConds = [];
    if (start) promptConds.push(gte(schema.contentPrompt.scheduledAt, start));
    if (end) promptConds.push(lte(schema.contentPrompt.scheduledAt, end));

    const promptRows = promptConds.length
      ? db
          .select()
          .from(schema.contentPrompt)
          .where(and(...promptConds))
          .orderBy(asc(schema.contentPrompt.scheduledAt))
          .limit(500)
          .all()
      : db
          .select()
          .from(schema.contentPrompt)
          .orderBy(asc(schema.contentPrompt.scheduledAt))
          .limit(500)
          .all();

    // 覆盖判定不能只看「落在当前日期窗内」的成稿：成稿 scheduledAt 若与提示词不一致
    // （或日期字符串格式导致窗过滤漏掉），提示词仍会被合成 prompt: 伪帖，点击只能进活动页。
    const promptIds = promptRows.map((p) => p.id);
    const linkedPromptIds =
      promptIds.length > 0
        ? db
            .select({ promptId: schema.generatedContent.promptId })
            .from(schema.generatedContent)
            .where(inArray(schema.generatedContent.promptId, promptIds))
            .all()
            .map((r) => r.promptId)
            .filter((id): id is string => Boolean(id))
        : [];
    const coveredPromptIds = new Set([
      ...generatedRows.map((g) => g.promptId).filter((id): id is string => Boolean(id)),
      ...linkedPromptIds,
    ]);

    const generatedContents = [
      ...generatedRows.map((g) => this.mapGeneratedRow(g)),
      // 尚未有成稿的排期提示词也出现在日历上（前端只消费 generatedContents）
      ...promptRows
        .filter((p) => p.scheduledAt && !coveredPromptIds.has(p.id))
        .map((p) => this.mapPromptAsCalendarPost(p)),
    ].sort((a, b) => String(a.scheduledAt || '').localeCompare(String(b.scheduledAt || '')));

    return { campaigns, generatedContents };
  }

  publishConfigGet(platform: string) {
    const key = `social.publish.${platform}`;
    const row = getDb().select().from(schema.appConfig).where(eq(schema.appConfig.key, key)).get();
    return { platform, config: row ? parseJson(row.value, {}) : {} };
  }

  publishConfigSave(body: { platform?: string; config?: Record<string, unknown> }) {
    const platform = String(body.platform || '').trim();
    if (!platform) badRequest('platform 不能为空');
    const key = `social.publish.${platform}`;
    const now = nowIso();
    const db = getDb();
    const existing = db.select().from(schema.appConfig).where(eq(schema.appConfig.key, key)).get();
    if (existing) {
      db.update(schema.appConfig).set({ value: toJson(body.config || {}), updatedAt: now }).where(eq(schema.appConfig.key, key)).run();
    } else {
      db.insert(schema.appConfig).values({ key, value: toJson(body.config || {}), updatedAt: now }).run();
    }
    return { saved: true, platform };
  }

  publishConfigDelete(platform: string) {
    getDb().delete(schema.appConfig).where(eq(schema.appConfig.key, `social.publish.${platform}`)).run();
    return { deleted: true };
  }

  oauthComplete(platform: string, body: Record<string, unknown>) {
    return this.publishConfigSave({ platform, config: body });
  }

  aiGenerate(_body: Record<string, unknown>) {
    return { text: 'AI 生成功能需在完整 Worker 中执行', success: false };
  }

  contentPieces() {
    return this.listCampaigns().flatMap((c) =>
      getDb()
        .select()
        .from(schema.generatedContent)
        .where(eq(schema.generatedContent.campaignId, c.id))
        .all(),
    );
  }

  /**
   * Python `upload_social_asset_payload` — copy bytes into `<data>/upload/YYYY-MM-DD/` and insert Asset.
   */
  uploadSocialAsset(opts: {
    fileName: string;
    contentType?: string | null;
    fileBytes: Buffer;
    title?: string | null;
    durationSec?: number | null;
  }) {
    let ownerId: string;
    try {
      ownerId = requireOwnerUserId();
    } catch (err) {
      badRequest(err instanceof Error ? err.message : '未找到默认用户，请先完成桌面登录');
    }

    const safeName = sanitizeUploadFileName(opts.fileName);
    const now = new Date();
    const dateFolder = formatUploadDateFolder(now);
    const uploadsDir = join(getUploadRootDir(), dateFolder);
    mkdirSync(uploadsDir, { recursive: true });

    const savedName = `${now.getTime()}_${randomBytes(16).toString('hex')}_${safeName}`;
    const savedPath = join(uploadsDir, savedName);
    const fileBytes = opts.fileBytes;
    if (!fileBytes.length) badRequest('本地文件为空');

    writeFileSync(savedPath, fileBytes);

    const assetId = randomBytes(16).toString('hex');
    const extension = (extname(safeName).toLowerCase().replace(/^\./, '') || 'bin');
    const mimeType = (opts.contentType || '').trim() || guessMimeType(safeName);
    const fileCategory = guessAssetCategory(mimeType, safeName);
    const storageKey = `upload/${dateFolder}/${savedName}`.replace(/\\/g, '/');
    const publicUrl = createSocialAssetPublicUrl(assetId, savedName);
    const nowIsoStr = nowIso();
    const metadata: Record<string, unknown> = {
      publicUrl,
      relativePath: storageKey,
      uploadedAt: nowIsoStr,
      uploadSource: 'social',
    };
    if (opts.durationSec != null && Number.isFinite(opts.durationSec)) {
      metadata.durationSec = opts.durationSec;
    }

    const title =
      String(opts.title || '')
        .trim() || basename(safeName, extname(safeName)) || 'asset';

    getDb()
      .insert(schema.asset)
      .values({
        id: assetId,
        uploadedById: ownerId,
        folderId: null,
        title,
        description: null,
        storageKey,
        mimeType,
        fileSize: fileBytes.length,
        extension,
        fileCategory,
        purpose: toJson(['marketing']),
        tags: toJson([]),
        originalName: safeName,
        metadata: toJson(metadata),
        status: 'active',
        createdAt: nowIsoStr,
        updatedAt: nowIsoStr,
        deletedAt: null,
      })
      .run();

    return {
      assetId,
      title,
      fileName: safeName,
      mimeType,
      fileSize: fileBytes.length,
      fileCategory,
      storageKey,
      publicUrl,
      durationSec: metadata.durationSec ?? null,
    };
  }

  /**
   * Python `import_local_social_asset_payload` — register an existing local file as Social Asset.
   */
  importLocalAsset(pathInput: string, title?: string | null) {
    const source = resolveLocalSourceFile(pathInput);
    const fileBytes = readFileSync(source);
    if (!fileBytes.length) badRequest('本地文件为空');
    const fileName = basename(source);
    return this.uploadSocialAsset({
      fileName,
      contentType: guessMimeType(fileName),
      fileBytes,
      title: title ?? null,
    });
  }

  /**
   * Python `get_social_asset_file_payload` — serve Asset by id from upload root + storageKey.
   */
  getAssetFilePayload(assetId: string): { path: string; mimeType: string; fileName: string } {
    const row = getDb()
      .select()
      .from(schema.asset)
      .where(and(eq(schema.asset.id, assetId), isNull(schema.asset.deletedAt)))
      .get();
    if (!row) notFound('Asset not found');
    if (!row.storageKey || row.storageKey.startsWith('web://')) notFound('Asset file not found');
    const filePath = resolveUnderUploadRoot(row.storageKey);
    if (!existsSync(filePath)) notFound('Asset file not found');
    return {
      path: filePath,
      mimeType: row.mimeType || 'application/octet-stream',
      fileName: row.originalName || basename(filePath),
    };
  }

  getAssetFilePathPayload(assetId: string) {
    const payload = this.getAssetFilePayload(assetId);
    return { filePath: payload.path, folderPath: dirname(payload.path) };
  }

  /** Python `get_resource_file` — MediaResource under upload root. */
  getMediaResourceFilePayload(resourceId: string): {
    path: string;
    mimeType: string;
    fileName: string;
  } {
    const row = getDb()
      .select()
      .from(schema.mediaResource)
      .where(eq(schema.mediaResource.id, resourceId))
      .get();
    if (!row || row.deletedAt || row.status === 'deleted') notFound('素材不存在');
    let storageKey = row.storageKey;
    // Python backfill: file resource without storageKey → match Asset by originalName
    if (!storageKey && row.resourceType === 'file' && row.originalName) {
      const asset = getDb()
        .select()
        .from(schema.asset)
        .where(and(eq(schema.asset.originalName, row.originalName), isNull(schema.asset.deletedAt)))
        .get();
      storageKey = asset?.storageKey ?? null;
    }
    if (!storageKey) notFound('文件路径不存在');
    const filePath = resolveUnderUploadRoot(storageKey);
    if (!existsSync(filePath)) notFound('文件不存在');
    return {
      path: filePath,
      mimeType: row.mimeType || 'application/octet-stream',
      fileName: row.originalName || basename(filePath),
    };
  }

  getMediaResourceFilePathPayload(resourceId: string) {
    const payload = this.getMediaResourceFilePayload(resourceId);
    return { filePath: payload.path, folderPath: dirname(payload.path) };
  }

  openFileStream(filePath: string) {
    return createReadStream(filePath);
  }

  /** 活动详情「添加网页」：走远端 parser fetch-url。 */
  async fetchWebpage(urlInput: string) {
    const url = normalizeHttpUrl(urlInput);
    const result = await this.parser.fetchUrl(url, 120_000);
    if (!result.success) {
      badRequest(result.error || '网页抓取失败');
    }
    const content = String(result.content || '').trim();
    const title = String(result.title || '').trim() || url;
    return {
      url,
      title,
      content,
      summary: summarizeText(content),
      source: String(result.source || url),
    };
  }

  /**
   * 活动详情「上传文件」：落盘为 Social Asset 后调 parser parse-file。
   * 失败时返回 success:false（前端 toast），不抛 HTTP 错。
   */
  async parseUploadedFile(file: {
    originalname?: string;
    mimetype?: string;
    size?: number;
    buffer?: Buffer;
  }) {
    const fileName = sanitizeUploadFileName(file?.originalname || 'upload.bin');
    const suffix = extname(fileName).toLowerCase() || '';
    const emptyFail = (error: string) => ({
      success: false as const,
      fileName,
      suffix,
      fileSize: Number(file?.size || 0),
      content: '',
      summary: '',
      error,
    });

    if (!file?.buffer?.length) {
      return emptyFail('未收到上传文件');
    }

    let uploaded: ReturnType<SocialService['uploadSocialAsset']>;
    try {
      uploaded = this.uploadSocialAsset({
        fileName,
        contentType: file.mimetype || guessMimeType(fileName),
        fileBytes: file.buffer,
        title: basename(fileName, extname(fileName)) || fileName,
      });
    } catch (err) {
      return emptyFail(err instanceof Error ? err.message : '文件上传失败');
    }

    const absPath = resolveUnderUploadRoot(uploaded.storageKey);
    const parsed = await this.parser.parseFile(absPath, 300_000);
    if (!parsed.success) {
      return {
        success: false as const,
        fileName: uploaded.fileName,
        suffix: extname(uploaded.fileName).toLowerCase() || suffix,
        fileSize: uploaded.fileSize,
        content: '',
        summary: '',
        error: parsed.error || '文件解析失败',
        assetId: uploaded.assetId,
        storageKey: uploaded.storageKey,
        publicUrl: uploaded.publicUrl,
      };
    }

    const content = String(parsed.text || '').trim();
    return {
      success: true as const,
      fileName: uploaded.fileName,
      suffix: extname(uploaded.fileName).toLowerCase() || suffix,
      fileSize: uploaded.fileSize,
      content,
      summary: summarizeText(content),
      error: null,
      assetId: uploaded.assetId,
      storageKey: uploaded.storageKey,
      publicUrl: uploaded.publicUrl,
    };
  }

  private requireCampaign(campaignId: string) {
    const row = getDb()
      .select()
      .from(schema.socialCampaign)
      .where(and(eq(schema.socialCampaign.id, campaignId), isNull(schema.socialCampaign.deletedAt)))
      .get();
    if (!row) notFound('活动不存在');
    return row;
  }

  private mapCampaignResourceItem(
    row: typeof schema.mediaResource.$inferSelect,
    sortOrder: number,
  ) {
    return {
      id: row.id,
      authorId: row.authorId,
      resourceType: row.resourceType === 'url' ? ('url' as const) : ('file' as const),
      originalName: row.originalName,
      mimeType: row.mimeType,
      fileSize: row.fileSize,
      extension: row.extension,
      storageKey: row.storageKey,
      sourceUrl: row.sourceUrl,
      parsedContent: row.parsedContent,
      parsedSummary: row.parsedSummary,
      isParsed: Boolean(row.isParsed),
      parsedAt: row.parsedAt,
      title: row.title,
      description: row.description,
      thumbnailUrl: row.thumbnailUrl,
      metadata: parseJson(row.metadata, {} as Record<string, unknown>),
      status: row.status,
      sortOrder,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  listCampaignResources(campaignId: string) {
    this.requireCampaign(campaignId);
    const links = getDb()
      .select()
      .from(schema.campaignResource)
      .where(eq(schema.campaignResource.campaignId, campaignId))
      .orderBy(asc(schema.campaignResource.sortOrder))
      .all();
    const out: ReturnType<SocialService['mapCampaignResourceItem']>[] = [];
    for (const link of links) {
      const res = getDb()
        .select()
        .from(schema.mediaResource)
        .where(
          and(
            eq(schema.mediaResource.id, link.resourceId),
            isNull(schema.mediaResource.deletedAt),
          ),
        )
        .get();
      if (!res || res.status === 'deleted') continue;
      out.push(this.mapCampaignResourceItem(res, link.sortOrder));
    }
    return out;
  }

  addCampaignResource(campaignId: string, body: Record<string, unknown>) {
    this.requireCampaign(campaignId);
    const type = String(body.type || '').trim();
    if (type !== 'file' && type !== 'url') badRequest('type 须为 file 或 url');

    const now = nowIso();
    const resourceId = randomUUID();
    const authorId = resolveAuthorId();
    const title = body.title != null ? String(body.title).trim() || null : null;
    const content = body.content != null ? String(body.content) : null;
    const summary =
      body.summary != null ? String(body.summary) : content ? summarizeText(content) : null;
    const isParsed = Boolean(content && content.trim());

    let originalName: string | null = null;
    let mimeType: string | null = null;
    let fileSize: number | null = null;
    let extension: string | null = null;
    let storageKey: string | null = null;
    let sourceUrl: string | null = null;
    const metadata: Record<string, unknown> = {};

    if (type === 'url') {
      sourceUrl = normalizeHttpUrl(String(body.url || body.sourceUrl || ''));
      originalName = title || sourceUrl;
      metadata.source = 'webpage_fetch';
    } else {
      originalName = String(body.fileName || body.originalName || 'file').trim() || 'file';
      mimeType = body.mimeType != null ? String(body.mimeType) : guessMimeType(originalName);
      fileSize =
        body.fileSize != null && Number.isFinite(Number(body.fileSize))
          ? Number(body.fileSize)
          : null;
      extension = (extname(originalName).toLowerCase().replace(/^\./, '') || null) as string | null;
      storageKey = body.storageKey != null ? String(body.storageKey).trim() || null : null;
      if (body.assetId) metadata.assetId = String(body.assetId);
      metadata.source = 'file_parse';
    }

    getDb()
      .insert(schema.mediaResource)
      .values({
        id: resourceId,
        authorId,
        resourceType: type,
        originalName,
        mimeType,
        fileSize,
        extension,
        storageKey,
        sourceUrl,
        parsedContent: content,
        parsedSummary: summary,
        isParsed,
        parsedAt: isParsed ? now : null,
        title: title || originalName,
        description: null,
        thumbnailUrl: null,
        metadata: toJson(metadata),
        status: 'active',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .run();

    const maxSort = getDb()
      .select()
      .from(schema.campaignResource)
      .where(eq(schema.campaignResource.campaignId, campaignId))
      .orderBy(desc(schema.campaignResource.sortOrder))
      .get();
    const sortOrder = (maxSort?.sortOrder ?? -1) + 1;

    getDb()
      .insert(schema.campaignResource)
      .values({
        id: randomUUID(),
        campaignId,
        resourceId,
        sortOrder,
        createdAt: now,
      })
      .run();

    return { success: true, resourceId };
  }

  deleteCampaignResource(campaignId: string, resourceId: string) {
    this.requireCampaign(campaignId);
    const link = getDb()
      .select()
      .from(schema.campaignResource)
      .where(
        and(
          eq(schema.campaignResource.campaignId, campaignId),
          eq(schema.campaignResource.resourceId, resourceId),
        ),
      )
      .get();
    if (!link) notFound('资源不存在');

    getDb()
      .delete(schema.campaignResource)
      .where(eq(schema.campaignResource.id, link.id))
      .run();

    const now = nowIso();
    getDb()
      .update(schema.mediaResource)
      .set({ status: 'deleted', deletedAt: now, updatedAt: now })
      .where(eq(schema.mediaResource.id, resourceId))
      .run();

    return { success: true };
  }
}
