import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, desc, eq, gte, isNull, lte } from 'drizzle-orm';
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
import { nowIso, parseJson, toJson } from '../common/json.js';
import { generateImage, generateVideo, videoPromptDurationSec } from '../common/media-gen.js';
import { requireOwnerUserId } from '../common/owner.js';
import { getUploadRootDir, getWorkspaceDir } from '../common/paths.js';
import { getDb, schema } from '../db/index.js';
import { JobsService } from '../queue/jobs.service.js';
import { JOB_NAMES } from '../queue/queue.constants.js';
import {
  buildCampaignContext,
  collectCampaignMaterials,
  generateImagePrompt,
  generatePostCopy,
  generateTextPrompt,
  generateVideoPrompt,
  getBrandProfile,
  pickContentAngle,
} from './prompt-gen.js';

const AUTHOR = 'local';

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

/** Frontend calendar/campaign UI expects platform id string[]. */
function normalizePlatforms(raw: unknown): string[] {
  const parsed = typeof raw === 'string' ? parseJson<unknown>(raw, []) : raw;
  if (Array.isArray(parsed)) {
    return parsed.map((p) => String(p || '').trim()).filter(Boolean);
  }
  if (parsed && typeof parsed === 'object') {
    return Object.entries(parsed as Record<string, unknown>)
      .filter(([, v]) => v === true || v === 1 || v === '1' || typeof v === 'string')
      .map(([k, v]) => (typeof v === 'string' && v.trim() && v !== 'true' ? v.trim() : k.trim()))
      .filter(Boolean);
  }
  return [];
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

/** Public base for Asset.publicUrl (dev BACKEND_URL / prod PORT). */
function getApiPublicBaseUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_BACKEND_URL || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  const isProd = process.env.NODE_ENV === 'production';
  const port = process.env.BACKEND_PORT || process.env.PORT || (isProd ? '3375' : '18900');
  return `http://127.0.0.1:${port}`;
}

function createSocialAssetPublicUrl(assetId: string, fileName: string): string {
  const base = basename(String(fileName || '').trim()) || 'file';
  return `${getApiPublicBaseUrl()}/api/social/assets/${encodeURIComponent(assetId)}/${encodeURIComponent(base)}`;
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

  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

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
    return {
      ...c,
      platforms: parseJson(c.platforms, {}),
      metadata: parseJson(c.metadata, {}),
    };
  }

  listCampaigns() {
    const rows = getDb()
      .select()
      .from(schema.socialCampaign)
      .where(isNull(schema.socialCampaign.deletedAt))
      .orderBy(desc(schema.socialCampaign.updatedAt))
      .all();
    return rows.map((c) => this.mapCampaign(c));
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
    getDb()
      .insert(schema.socialCampaign)
      .values({
        id,
        authorId: AUTHOR,
        name,
        description: (body.description as string) || null,
        status: String(body.status || 'draft'),
        goal: (body.goal as string) || null,
        platforms: toJson(body.platforms ?? {}),
        platformType: (body.platformType as string) || null,
        startDate: (body.startDate as string) || null,
        endDate: (body.endDate as string) || null,
        metadata: toJson(body.metadata ?? {}),
        strategyId: (body.strategyId as string) || null,
        useSourceFiles: Boolean(body.useSourceFiles),
        useMediaFiles: Boolean(body.useMediaFiles),
        useBrandProfile: Boolean(body.useBrandProfile),
        coverImage: (body.coverImage as string) || null,
        accountGroupId: (body.accountGroupId as string) || (body.account_group_id as string) || null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.getCampaign(id);
  }

  patchCampaign(id: string, body: Record<string, unknown>) {
    const c = getDb().select().from(schema.socialCampaign).where(eq(schema.socialCampaign.id, id)).get();
    if (!c || c.deletedAt) notFound('活动不存在');
    const nextAccountGroupId =
      body.accountGroupId !== undefined
        ? (body.accountGroupId as string) || null
        : body.account_group_id !== undefined
          ? (body.account_group_id as string) || null
          : c.accountGroupId;
    getDb()
      .update(schema.socialCampaign)
      .set({
        name: body.name != null ? String(body.name) : c.name,
        description: body.description != null ? String(body.description) : c.description,
        status: body.status != null ? String(body.status) : c.status,
        platforms: body.platforms != null ? toJson(body.platforms) : c.platforms,
        metadata: body.metadata != null ? toJson(body.metadata) : c.metadata,
        startDate: body.startDate !== undefined ? ((body.startDate as string) || null) : c.startDate,
        endDate: body.endDate !== undefined ? ((body.endDate as string) || null) : c.endDate,
        accountGroupId: nextAccountGroupId,
        updatedAt: nowIso(),
      })
      .where(eq(schema.socialCampaign.id, id))
      .run();
    return this.getCampaign(id);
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
        coverImage: (body.coverImage as string) || null,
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
      .map((p) => ({ ...p, platforms: normalizePlatforms(p.platforms) }));
  }

  createPrompt(campaignId: string, body: Record<string, unknown>) {
    this.getCampaign(campaignId);
    const id = randomUUID();
    const now = nowIso();
    getDb()
      .insert(schema.contentPrompt)
      .values({
        id,
        campaignId,
        contentType: String(body.contentType || 'text'),
        status: 'generating',
        textPrompt: (body.textPrompt as string) || null,
        imagePrompt: (body.imagePrompt as string) || null,
        videoPrompt: (body.videoPrompt as string) || null,
        platforms: toJson(body.platforms ?? {}),
        generated: false,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    void this.jobs.enqueue(JOB_NAMES.SOCIAL_PROMPT, { campaignId, promptId: id });
    return this.getPrompt(id);
  }

  getPrompt(id: string) {
    const p = getDb().select().from(schema.contentPrompt).where(eq(schema.contentPrompt.id, id)).get();
    if (!p) notFound('内容提示不存在');
    return { ...p, platforms: normalizePlatforms(p.platforms) };
  }

  patchPrompt(campaignId: string, promptId: string, body: Record<string, unknown>) {
    const p = this.getPrompt(promptId);
    if (p.campaignId !== campaignId) badRequest('提示词不属于该活动');
    getDb()
      .update(schema.contentPrompt)
      .set({
        textPrompt: body.textPrompt != null ? String(body.textPrompt) : p.textPrompt,
        status: body.status != null ? String(body.status) : p.status,
        updatedAt: nowIso(),
      })
      .where(eq(schema.contentPrompt.id, promptId))
      .run();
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
      .map((g) => ({ ...g, platforms: normalizePlatforms(g.platforms) }));
  }

  getGenerated(id: string) {
    const g = getDb().select().from(schema.generatedContent).where(eq(schema.generatedContent.id, id)).get();
    if (!g) notFound('生成内容不存在');
    return { ...g, platforms: normalizePlatforms(g.platforms) };
  }

  async generateNow(campaignId: string, promptId?: string) {
    const campaign = this.getCampaign(campaignId);
    const prompt = promptId ? this.getPrompt(promptId) : null;
    if (prompt && prompt.campaignId !== campaignId) badRequest('提示词不属于该活动');
    const id = randomUUID();
    const now = nowIso();
    getDb()
      .insert(schema.generatedContent)
      .values({
        id,
        campaignId,
        promptId: promptId || null,
        contentType: prompt?.contentType || 'image_post',
        status: 'generating',
        reviewStatus: 'pending',
        title: '生成中…',
        textContent: '',
        platforms: toJson(prompt?.platforms ?? campaign.platforms ?? []),
        publishStatus: 'unpublished',
        accountGroupId: (campaign as { accountGroupId?: string | null }).accountGroupId || null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    await this.jobs.enqueue(JOB_NAMES.SOCIAL_CONTENT, { campaignId, generatedContentId: id, promptId });
    return this.getGenerated(id);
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
        .set({ status: 'failed', error: '提示词不属于该活动', updatedAt: nowIso() })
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
          generated: false,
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

      getDb()
        .update(schema.generatedContent)
        .set({
          status: 'completed',
          title: copy.title,
          textContent: copy.textContent,
          imageUrl,
          videoUrl,
          contentType,
          error: null,
          updatedAt: nowIso(),
        })
        .where(eq(schema.generatedContent.id, generatedContentId))
        .run();

      if (!prompt.generated) {
        getDb()
          .update(schema.contentPrompt)
          .set({ generated: true, updatedAt: nowIso() })
          .where(eq(schema.contentPrompt.id, prompt.id))
          .run();
      }

      return { status: 'completed', generated_content_id: generatedContentId };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`generate content failed ${generatedContentId}: ${message}`);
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
    }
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
      next.title = normalized || null;
    }
    if (updateText) {
      const raw = Object.prototype.hasOwnProperty.call(body, 'textContent')
        ? body.textContent
        : body.text_content;
      if (raw != null && typeof raw !== 'string') badRequest('textContent must be a string');
      const normalized = String(raw ?? '').trim();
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

  publishGenerated(id: string) {
    getDb()
      .update(schema.generatedContent)
      .set({ publishStatus: 'published', publishedAt: nowIso(), updatedAt: nowIso() })
      .where(eq(schema.generatedContent.id, id))
      .run();
    return { published: true, id };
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

    const coveredPromptIds = new Set(
      generatedRows.map((g) => g.promptId).filter((id): id is string => Boolean(id)),
    );

    const generatedContents = [
      ...generatedRows.map((g) => ({ ...g, platforms: normalizePlatforms(g.platforms) })),
      // 未生成成稿的排期提示词也要出现在日历上（前端只消费 generatedContents）
      ...promptRows
        .filter((p) => p.scheduledAt && !coveredPromptIds.has(p.id))
        .map((p) => ({
          id: `prompt:${p.id}`,
          campaignId: p.campaignId,
          promptId: p.id,
          contentType: p.contentType,
          status: p.generated ? 'completed' : p.status === 'failed' ? 'failed' : 'generating',
          reviewStatus: 'pending',
          title: null,
          textContent: p.textPrompt,
          imageUrl: null,
          videoUrl: null,
          scheduledAt: p.scheduledAt,
          platforms: normalizePlatforms(p.platforms),
          taskId: p.taskId,
          error: p.error,
          publishStatus: 'unpublished',
          publishedAt: null,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
          durationSec: p.durationSec,
        })),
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
}
