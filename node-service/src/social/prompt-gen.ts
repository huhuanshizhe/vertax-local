/**
 * 社媒内容提示词 LLM 生成（对齐 Python social/tasks.py）。
 */
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { and, asc, eq, ne } from 'drizzle-orm';
import { createChatModel, readLlmEnv } from '../agent/llm.js';
import { parseJson } from '../common/json.js';
import { getDb, schema } from '../db/index.js';

export const CONTENT_ANGLES = [
  '产品功能深度解析',
  '客户成功案例分享',
  '行业趋势与洞察',
  '技术原理科普',
  '使用场景演示',
  '对比评测分析',
  '专家观点引用',
  '数据驱动论证',
  '痛点解决方案',
  '未来发展方向',
  '最佳实践指南',
  '常见误区澄清',
  'ROI 与投资回报分析',
  '实施步骤详解',
  '用户见证与评价',
] as const;

const MEDIA_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'ico', 'tiff', 'tif', 'avif', 'heic', 'heif',
  'mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v',
]);
const SOURCE_CONTENT_LIMIT = 4000;
const SOURCE_ITEM_LIMIT = 8;
const MEDIA_ITEM_LIMIT = 8;

export type BrandProfile = {
  companyName?: string | null;
  companyIntro?: string | null;
  coreProducts?: Array<Record<string, unknown>>;
  techAdvantages?: Array<Record<string, unknown>>;
  scenarios?: Array<Record<string, unknown>>;
  differentiators?: Array<Record<string, unknown>>;
  targetIndustries?: string[];
  buyerPersonas?: Array<Record<string, unknown>>;
  painPoints?: Array<Record<string, unknown>>;
};

export type CampaignLike = {
  name: string;
  description: string | null;
  goal: string | null;
  platforms: string[];
  useSourceFiles: boolean;
  useMediaFiles: boolean;
  useBrandProfile: boolean;
};

export type MediaResourceLike = {
  id: string;
  resourceType: string;
  originalName: string | null;
  mimeType: string | null;
  extension: string | null;
  sourceUrl: string | null;
  parsedContent: string | null;
  parsedSummary: string | null;
  title: string | null;
  description: string | null;
  status: string;
};

async function chatText(
  system: string,
  user: string,
  opts?: { temperature?: number; maxTokens?: number; timeout?: number },
): Promise<string> {
  const model = createChatModel({
    thinking: false,
    temperature: opts?.temperature ?? 0.4,
    timeout: opts?.timeout ?? 180_000,
    maxTokens: opts?.maxTokens ?? 2048,
  });
  const res = await model.invoke([new SystemMessage(system), new HumanMessage(user)]);
  const content = typeof res.content === 'string' ? res.content : String(res.content ?? '');
  return content.trim();
}

export async function chatTextWithMeta(
  system: string,
  user: string,
  opts?: { temperature?: number; maxTokens?: number; timeout?: number },
): Promise<{ content: string; model: string }> {
  const env = readLlmEnv();
  const content = await chatText(system, user, opts);
  return { content, model: env.model };
}

export function pickContentAngle(): string {
  return CONTENT_ANGLES[Math.floor(Math.random() * CONTENT_ANGLES.length)]!;
}

export function getBrandProfile(): BrandProfile | null {
  const profile = getDb()
    .select()
    .from(schema.companyProfile)
    .where(eq(schema.companyProfile.profileKey, 'default'))
    .get();
  if (!profile) return null;
  return {
    companyName: profile.companyName,
    companyIntro: profile.companyIntro,
    coreProducts: parseJson(profile.coreProducts, []),
    techAdvantages: parseJson(profile.techAdvantages, []),
    scenarios: parseJson(profile.scenarios, []),
    differentiators: parseJson(profile.differentiators, []),
    targetIndustries: parseJson(profile.targetIndustries, []),
    buyerPersonas: parseJson(profile.buyerPersonas, []),
    painPoints: parseJson(profile.painPoints, []),
  };
}

function isMediaResource(resource: MediaResourceLike): boolean {
  const mime = (resource.mimeType || '').toLowerCase();
  if (mime.startsWith('image/') || mime.startsWith('video/')) return true;
  let ext = (resource.extension || '').toLowerCase().replace(/^\./, '');
  if (!ext && resource.originalName && resource.originalName.includes('.')) {
    ext = resource.originalName.split('.').pop()!.toLowerCase();
  }
  return MEDIA_EXTENSIONS.has(ext);
}

export function loadCampaignResources(campaignId: string): MediaResourceLike[] {
  const links = getDb()
    .select()
    .from(schema.campaignResource)
    .where(eq(schema.campaignResource.campaignId, campaignId))
    .orderBy(asc(schema.campaignResource.sortOrder))
    .all();
  const out: MediaResourceLike[] = [];
  for (const link of links) {
    const res = getDb()
      .select()
      .from(schema.mediaResource)
      .where(and(eq(schema.mediaResource.id, link.resourceId), ne(schema.mediaResource.status, 'deleted')))
      .get();
    if (res) out.push(res);
  }
  return out;
}

export function collectCampaignMaterials(
  campaign: CampaignLike,
  campaignId: string,
): { sourceResources: MediaResourceLike[]; mediaResources: MediaResourceLike[] } {
  if (!campaign.useSourceFiles && !campaign.useMediaFiles) {
    return { sourceResources: [], mediaResources: [] };
  }
  const resources = loadCampaignResources(campaignId);
  const sourceResources: MediaResourceLike[] = [];
  const mediaResources: MediaResourceLike[] = [];
  for (const res of resources) {
    if (isMediaResource(res)) {
      if (campaign.useMediaFiles) mediaResources.push(res);
    } else if (campaign.useSourceFiles) {
      sourceResources.push(res);
    }
  }
  return { sourceResources, mediaResources };
}

function clipText(text: string | null | undefined, limit = SOURCE_CONTENT_LIMIT): string {
  const value = String(text || '').trim();
  if (value.length <= limit) return value;
  return `${value.slice(0, limit).trimEnd()}…`;
}

function formatSourceResources(resources: MediaResourceLike[]): string {
  const blocks: string[] = [];
  for (let i = 0; i < Math.min(resources.length, SOURCE_ITEM_LIMIT); i++) {
    const res = resources[i]!;
    const name = res.title || res.originalName || res.sourceUrl || `资料${i + 1}`;
    const kind = res.resourceType === 'url' ? '网页' : '文档';
    const text = clipText(res.parsedSummary || res.parsedContent || res.description);
    if (!text) continue;
    let header = `[${i + 1}] (${kind}) ${name}`;
    if (res.sourceUrl) header += `\n来源：${res.sourceUrl}`;
    blocks.push(`${header}\n内容：\n${text}`);
  }
  return blocks.join('\n\n');
}

function formatMediaResources(resources: MediaResourceLike[]): string {
  const lines: string[] = [];
  for (let i = 0; i < Math.min(resources.length, MEDIA_ITEM_LIMIT); i++) {
    const res = resources[i]!;
    const name = res.originalName || res.title || `媒体${i + 1}`;
    const mime = res.mimeType || 'unknown';
    const ext = (res.extension || '').toLowerCase();
    const kind =
      mime.startsWith('video/') || ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v'].includes(ext)
        ? '视频'
        : '图片';
    const desc = clipText(res.description || res.parsedSummary || res.parsedContent, 500);
    let line = `[${i + 1}] (${kind}) ${name} | 类型：${mime}`;
    if (desc) line += ` | 说明：${desc}`;
    lines.push(line);
  }
  return lines.join('\n');
}

export function buildCampaignContext(
  campaign: CampaignLike,
  brandProfile: BrandProfile | null,
  sourceResources: MediaResourceLike[],
  mediaResources: MediaResourceLike[],
): string {
  const parts: string[] = [];
  if (campaign.name) parts.push(`活动名称：${campaign.name}`);
  if (campaign.description) parts.push(`活动描述：${campaign.description}`);
  if (campaign.goal) parts.push(`活动目标：${campaign.goal}`);
  if (campaign.platforms.length) parts.push(`发布平台：${campaign.platforms.join(', ')}`);

  if (brandProfile) {
    const bp: string[] = [];
    if (brandProfile.companyName) bp.push(`企业名称：${brandProfile.companyName}`);
    if (brandProfile.companyIntro) bp.push(`企业简介：${brandProfile.companyIntro}`);
    if (brandProfile.coreProducts?.length) {
      const prods = brandProfile.coreProducts
        .map((p) => String(p.name || '').trim())
        .filter(Boolean)
        .join(', ');
      if (prods) bp.push(`核心产品：${prods}`);
    }
    if (brandProfile.techAdvantages?.length) {
      const techs = brandProfile.techAdvantages
        .map((t) => String(t.title || '').trim())
        .filter(Boolean)
        .join(', ');
      if (techs) bp.push(`技术优势：${techs}`);
    }
    if (brandProfile.scenarios?.length) {
      const scs = brandProfile.scenarios
        .map((s) => {
          const industry = String(s.industry || '').trim();
          const scenario = String(s.scenario || '').trim();
          return scenario ? `${industry}-${scenario}` : '';
        })
        .filter(Boolean)
        .join(', ');
      if (scs) bp.push(`应用场景：${scs}`);
    }
    if (brandProfile.differentiators?.length) {
      const diffs = brandProfile.differentiators
        .map((d) => String(d.point || '').trim())
        .filter(Boolean)
        .join(', ');
      if (diffs) bp.push(`差异化优势：${diffs}`);
    }
    if (brandProfile.targetIndustries?.length) {
      bp.push(`目标行业：${brandProfile.targetIndustries.join(', ')}`);
    }
    if (brandProfile.buyerPersonas?.length) {
      const personas = brandProfile.buyerPersonas
        .map((p) => String(p.role || '').trim())
        .filter(Boolean)
        .join(', ');
      if (personas) bp.push(`目标客户角色：${personas}`);
    }
    if (brandProfile.painPoints?.length) {
      const pains = brandProfile.painPoints
        .map((pp) => String(pp.pain || '').trim())
        .filter(Boolean)
        .join(', ');
      if (pains) bp.push(`客户痛点：${pains}`);
    }
    if (bp.length) parts.push(`企业档案：\n${bp.join('\n')}`);
  }

  const sourceText = formatSourceResources(sourceResources);
  if (sourceText) parts.push(`活动源文件资料（网页/文档，请充分参考）：\n${sourceText}`);
  const mediaText = formatMediaResources(mediaResources);
  if (mediaText) parts.push(`活动媒体文件（图片/视频参考）：\n${mediaText}`);

  return parts.length ? parts.join('\n') : '（无活动信息）';
}

function materialsHint(
  sourceResources: MediaResourceLike[],
  mediaResources: MediaResourceLike[],
): string {
  const hints: string[] = [];
  if (sourceResources.length) hints.push('活动源文件资料');
  if (mediaResources.length) hints.push('活动媒体文件');
  if (!hints.length) return '';
  return `若上下文包含${hints.join('、')}，请充分吸收其中的事实与卖点，写入提示词。`;
}

export async function generateTextPrompt(opts: {
  campaign: CampaignLike;
  contentType: string;
  angle?: string | null;
  brandProfile: BrandProfile | null;
  sourceResources: MediaResourceLike[];
  mediaResources: MediaResourceLike[];
}): Promise<string> {
  const context = buildCampaignContext(
    opts.campaign,
    opts.brandProfile,
    opts.sourceResources,
    opts.mediaResources,
  );
  const typeLabel = opts.contentType === 'image_post' ? '图文帖' : '视频帖';
  const visualLabel = opts.contentType === 'image_post' ? '配图' : '短视频';
  const angleInstruction = opts.angle
    ? `\n\n请从「${opts.angle}」的角度来撰写提示词，确保内容独特且有差异化。`
    : '';
  const platforms = opts.campaign.platforms.length
    ? opts.campaign.platforms.join(', ')
    : '目标社媒平台';
  const hint = materialsHint(opts.sourceResources, opts.mediaResources);

  const system =
    '你是一个社交媒体内容策划专家。根据提供的营销活动信息，生成一段用于指导 AI 撰写【单篇】帖子文案的提示词。\n\n' +
    '硬性要求：\n' +
    '1. 本提示词只对应 1 篇帖子，禁止出现「一组」「多篇」「N篇」「系列」「批量」等表述。\n' +
    '2. 任务目标必须是撰写 1 篇可直接发布的帖子文案，而不是一组内容计划。\n' +
    '3. 提示词应包含：角色设定、单篇任务目标、目标受众、文案风格、关键信息点、行动号召。\n' +
    '4. 必须写明本帖的「视觉方向」一小段（场景、主体、情绪），供后续配图/视频提示词对齐，避免文不对图。\n' +
    '5. 若提供了源文件/媒体资料，必须在提示词中体现可引用的事实、卖点或视觉方向。\n' +
    '6. 直接输出提示词内容，不要加任何前缀或解释。';

  const user =
    `以下是营销活动信息：\n${context}\n\n` +
    `请为「${typeLabel}」生成【仅针对 1 篇帖子】的文案提示词。` +
    `该帖子将发布到：${platforms}。` +
    `文案与后续${visualLabel}必须讲述同一卖点与场景，请在提示词中给出可落地的视觉方向。` +
    angleInstruction +
    (hint ? ` ${hint}` : '');

  return chatText(system, user, { maxTokens: 2048 });
}

export async function generateImagePrompt(opts: {
  campaign: CampaignLike;
  textPrompt: string;
  angle?: string | null;
  brandProfile: BrandProfile | null;
  sourceResources: MediaResourceLike[];
  mediaResources: MediaResourceLike[];
}): Promise<string> {
  const context = buildCampaignContext(
    opts.campaign,
    opts.brandProfile,
    opts.sourceResources,
    opts.mediaResources,
  );
  const angleInstruction = opts.angle
    ? `\n\n请从「${opts.angle}」的角度设计画面，确保视觉风格独特且有差异化。`
    : '';
  const hint = materialsHint(opts.sourceResources, opts.mediaResources);

  const system =
    '你是一位 AI 图片生成提示词专家。根据「同一篇帖」的文案提示词与活动信息，生成配图提示词。\n\n' +
    '硬性要求：\n' +
    '1. 画面必须与文案提示词讲述同一卖点、同一场景/主体、同一情绪；禁止另起一套无关视觉故事。\n' +
    '2. 优先落实文案提示词中的「视觉方向」；文案里点到的产品、角色、痛点要在画面中可辨认。\n' +
    '3. 提示词本身用中文撰写；画面内若有文字须全部为英文；若出现主标题，应与帖子标题主张一致。\n' +
    '4. 严禁画面出现任何按钮、CTA、行动号召条、「点击/了解更多/下载/Explore」类引导 UI 或二维码跳转暗示' +
    '——即使文案提示词含行动号召，也不要画进图里（行动号召只属于正文）。\n' +
    '5. 具体描述构图、色彩、风格、关键视觉元素与情绪氛围；描述要具体、生动。' +
    '禁止写入像素尺寸、分辨率（如 1024*1638）、宽高比数字等生成接口参数——这些由系统在提交时单独配置；' +
    '可用「竖构图/横构图」等创意表述，但不要写具体像素或 API size。\n' +
    '6. 若提供了源文件/媒体资料，画面应呼应其中的产品、场景或视觉参考。\n' +
    '7. 严禁画面出现二维码、条形码、水印、「AI生成」「AI 生成」「AI Generated」或任何生成标识。\n' +
    '8. 直接输出提示词内容，不要加任何前缀或解释。';

  const user =
    `以下是营销活动信息：\n${context}\n\n` +
    `以下是同一篇帖的文案提示词（必须对齐，勿跑题）：\n${opts.textPrompt.trim()}\n\n` +
    '请为该图文帖生成图片提示词。' +
    '只描述画面创意；不要写分辨率、像素尺寸等参数。' +
    '务必在提示词中写明：画面内文字均为英文；禁止按钮/CTA/行动引导 UI；禁止二维码；禁止任何 AI 生成水印/字样。' +
    angleInstruction +
    (hint ? ` ${hint}` : '');

  return chatText(system, user, { maxTokens: 2048 });
}

export async function generateVideoPrompt(opts: {
  campaign: CampaignLike;
  textPrompt: string;
  durationSec: number;
  angle?: string | null;
  brandProfile: BrandProfile | null;
  sourceResources: MediaResourceLike[];
  mediaResources: MediaResourceLike[];
}): Promise<string> {
  const context = buildCampaignContext(
    opts.campaign,
    opts.brandProfile,
    opts.sourceResources,
    opts.mediaResources,
  );
  const angleInstruction = opts.angle
    ? `\n\n请从「${opts.angle}」的角度设计分镜，确保镜头与叙事独特且有差异化。`
    : '';
  const hint = materialsHint(opts.sourceResources, opts.mediaResources);

  const system =
    '你是一名专业的 AI 视频分镜导演。' +
    '只输出用于后续单次文生视频（T2V）的详细分镜提示词，不要声称在画图、剪辑或逐镜单独出片。\n\n' +
    '硬性要求：\n' +
    '1. 故事源必须是用户提供的文案提示词与活动信息；镜头与旁白讲述同一卖点、场景/主体与情绪；' +
    '不得擅自改变人物、商品、图案或剧情。有源文件/媒体资料时，将其关键特征写入「主体」字段并保持一致。\n' +
    '2. 按人物动作、场景变化、剧情重点和商品卖点自然切镜，不按句子机械拆分；' +
    '每镜以一个主要动作或连续动作为主；保证前后镜人物、服装、商品、场景、位置、朝向与动作连续一致，' +
    '符合现实物理规律（禁止瞬移、穿模、肢体异常、物体凭空出现/消失）。\n' +
    '3. 景别、机位、构图、运镜按内容自选；重要动作、人物反应、商品卖点可用近景或特写。' +
    '运镜保持稳定（轻推/轻移/跟拍即可），禁止放射状狂模糊、万花筒、镜像残影、画面翻转复制等失控效果。' +
    '全片保持同一视觉风格与主体设定，禁止镜头间跳到无关美学世界观。' +
    '镜头数量自定，全部写在同一段输出中供一次成片，不要固定成「八张图」或要求逐张生成。\n' +
    '4. 每镜提示词不超过 5 句话，每句话不超过 3 个分句；除逗号、句号与括号字段结构外，少用其他符号。\n' +
    '5. 输出格式：每一镜以「Next Scene:」开头，后接 ' +
    '时长(开始-结束秒数)+主体（…）+场景（…）+运动（…）+美学控制（景别/机位/构图/运镜）+风格化（质感与光影）。' +
    '各镜时长字段必须连续覆盖 0 到目标成片总秒数，不超、不留空洞；' +
    '禁止写入画面比例、分辨率、帧率等生成接口参数。\n' +
    '6. 分镜字段（主体/场景/运动描述等）用中文撰写；画面内若有文字、旁白/对白/口播/字幕，' +
    '必须全部为可读英文：在该镜运动中写「English voiceover: …」或英文 on-screen text；' +
    '禁止中文汉字、中文语音或中文字幕；禁止乱码/不可读假字、虚构仪表盘或满屏假 UI 读数。' +
    '语音优化：只要真人自然英文口播，禁止机械音/合成音/AI腔；单一说话人、语速从容自然、近麦干净；画外音时闭嘴；勿叠声；环境声压低以保证对白可懂。\n' +
    '严禁引导性字幕/口播/CTA/招揽动作/二维码/外链暗示（正文行动号召不要做进视频）。\n' +
    '7. 严禁水印、「AI生成」「AI 生成」「AI Generated」；严禁虚构百分比/合规徽章类叠字；' +
    '严禁分屏竖缝、半帧重复、文字裁断或同一句叠字重复；' +
    '严禁手/肢体/道具畸形、穿模、粘连手指、结构不可能的机械件。\n' +
    '8. 直接输出多行 Next Scene: 正文，不要加任何前缀或解释。';

  const user =
    `目标成片时长：${opts.durationSec} 秒（各镜时长(开始-结束)须连续覆盖 0-${opts.durationSec}s）。\n\n` +
    `以下是营销活动信息：\n${context}\n\n` +
    `【原始剧情/视频描述】（同一篇帖的文案提示词，必须对齐，勿跑题）：\n` +
    `${opts.textPrompt.trim()}\n\n` +
    '请输出分镜提示词：每行以 Next Scene: 开头，字段为 ' +
    '时长+主体+场景+运动+美学控制+风格化。' +
    '旁白/口播/画面文字若有必须为可读英文（禁止汉字与乱码假 UI）；' +
    '运镜稳定、风格连贯、物理真实。' +
    '不要写比例、分辨率、帧率；不要开场白。' +
    angleInstruction +
    (hint ? ` ${hint}` : '');

  return chatText(system, user, { maxTokens: 3072 });
}

/** 帖子标题/正文硬上限（LLM 产出与 API/UI 共用）。 */
export const POST_TITLE_MAX_CHARS = 90;
export const POST_BODY_MAX_CHARS = 1500;

export function clampPostTitle(value: string | null | undefined): string | null {
  const t = String(value ?? '').trim();
  if (!t) return null;
  return t.length <= POST_TITLE_MAX_CHARS ? t : t.slice(0, POST_TITLE_MAX_CHARS);
}

export function clampPostBody(value: string | null | undefined): string | null {
  const t = String(value ?? '').trim();
  if (!t) return null;
  return t.length <= POST_BODY_MAX_CHARS ? t : t.slice(0, POST_BODY_MAX_CHARS);
}

export async function generatePostCopy(opts: {
  textPrompt: string;
  campaignContext: string;
  brandProfile: BrandProfile | null;
  hasMaterials: boolean;
}): Promise<{ title: string | null; textContent: string | null }> {
  let system =
    'You are a social media content expert. Write a high-quality social media post in English based on the provided prompt.\n\n' +
    'STRICT RULES:\n' +
    '1. ALL content must be in English.\n' +
    `2. Generate a short, catchy TITLE (hard max ${POST_TITLE_MAX_CHARS} characters) that hooks the reader.\n` +
    `3. Keep the body concise: 2-4 short paragraphs, each 1-3 sentences; hard max ${POST_BODY_MAX_CHARS} characters total for the body.\n` +
    '4. Use plain business language only - NO markdown, NO code blocks, NO hashtags symbols, NO emoji, NO bullet points, NO numbered lists.\n' +
    '5. Write like a human posting on social media - conversational, concise, engaging.\n' +
    '6. End with a clear call-to-action (CTA).\n' +
    '7. Output format: First line is the TITLE, then a blank line, then the body paragraphs separated by blank lines.\n' +
    "8. Do NOT include any prefix like 'Title:' or 'Body:' - just output the raw content.";
  if (opts.brandProfile) {
    system += '\n\nIncorporate the following company profile information naturally into the content.';
  }
  if (opts.hasMaterials) {
    system +=
      '\n\nWhen campaign source materials or media references are provided, ' +
      'ground the post in those facts and visual cues; do not invent conflicting claims.';
  }
  const user = `Post writing prompt:\n${opts.textPrompt}\n\nCampaign information:\n${opts.campaignContext}`;
  const raw = await chatText(system, user, { temperature: 0.8, maxTokens: 2048 });
  const idx = raw.indexOf('\n');
  if (idx < 0) {
    return { title: clampPostTitle(raw), textContent: null };
  }
  return {
    title: clampPostTitle(raw.slice(0, idx)),
    textContent: clampPostBody(raw.slice(idx + 1)),
  };
}
