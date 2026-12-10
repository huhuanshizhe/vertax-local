import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { badRequest } from '../common/errors.js';
import { fixMultipartText } from '../common/multipart.js';
import { SocialBrowserService } from './social-browser.service.js';
import { SocialService } from './social.service.js';

@Controller('/api/social')
export class SocialController {
  constructor(
    @Inject(SocialService) private readonly service: SocialService,
    @Inject(SocialBrowserService) private readonly browser: SocialBrowserService,
  ) {}

  @Get('/accounts')
  accounts() {
    return this.service.listAccounts();
  }

  @Post('/accounts/linkedin/check-connect')
  linkedinCheck() {
    return this.service.checkConnect('linkedin');
  }

  @Post('/accounts/linkedin/connect')
  linkedinConnect(@Body() body: Record<string, unknown>) {
    return this.service.connectAccount('linkedin', body);
  }

  @Post('/accounts/x/check-connect')
  xCheck() {
    return this.service.checkConnect('x');
  }

  @Post('/accounts/x/connect')
  xConnect(@Body() body: Record<string, unknown>) {
    return this.service.connectAccount('x', body);
  }

  @Post('/accounts/facebook/check-connect')
  facebookCheck() {
    return this.service.checkConnect('facebook');
  }

  @Post('/accounts/facebook/connect')
  facebookConnect(@Body() body: Record<string, unknown>) {
    return this.service.connectAccount('facebook', body);
  }

  @Post('/accounts/youtube/check-connect')
  youtubeCheck() {
    return this.service.checkConnect('youtube');
  }

  @Post('/accounts/youtube/connect')
  youtubeConnect(@Body() body: Record<string, unknown>) {
    return this.service.connectAccount('youtube', body);
  }

  @Post('/accounts/tiktok/check-connect')
  tiktokCheck() {
    return this.service.checkConnect('tiktok');
  }

  @Post('/accounts/tiktok/connect')
  tiktokConnect(@Body() body: Record<string, unknown>) {
    return this.service.connectAccount('tiktok', body);
  }

  @Post('/ai/generate')
  aiGenerate(@Body() body: Record<string, unknown>) {
    return this.service.aiGenerate(body);
  }

  @Post('/ai/generate-media')
  aiGenerateMedia(@Body() body: Record<string, unknown>) {
    return this.service.aiGenerate(body);
  }

  @Post('/publish-config/test')
  publishTest(@Body() body: Record<string, unknown>) {
    return { ok: true, platform: body.platform || null };
  }

  @Post('/publish-config/save')
  publishSave(@Body() body: { platform?: string; config?: Record<string, unknown> }) {
    return this.service.publishConfigSave(body);
  }

  @Post('/publish-config/facebook/oauth/complete')
  fbOAuth(@Body() body: Record<string, unknown>) {
    return this.service.oauthComplete('facebook', body);
  }

  @Post('/publish-config/facebook/check')
  fbCheck() {
    return this.service.checkConnect('facebook');
  }

  @Post('/publish-config/linkedin/oauth/complete')
  liOAuth(@Body() body: Record<string, unknown>) {
    return this.service.oauthComplete('linkedin', body);
  }

  @Post('/publish-config/linkedin/check')
  liCheck() {
    return this.service.checkConnect('linkedin');
  }

  @Post('/publish-config/tiktok/oauth/complete')
  ttOAuth(@Body() body: Record<string, unknown>) {
    return this.service.oauthComplete('tiktok', body);
  }

  @Post('/publish-config/tiktok/check')
  ttCheck() {
    return this.service.checkConnect('tiktok');
  }

  @Post('/publish-config/x/oauth/complete')
  xOAuth(@Body() body: Record<string, unknown>) {
    return this.service.oauthComplete('x', body);
  }

  @Post('/publish-config/x/check')
  xOAuthCheck() {
    return this.service.checkConnect('x');
  }

  @Post('/publish-config/youtube/oauth/complete')
  ytOAuth(@Body() body: Record<string, unknown>) {
    return this.service.oauthComplete('youtube', body);
  }

  @Post('/publish-config/youtube/check')
  ytCheck() {
    return this.service.checkConnect('youtube');
  }

  @Get('/publish-config/:platform')
  publishGet(@Param('platform') platform: string) {
    return this.service.publishConfigGet(platform);
  }

  @Delete('/publish-config/:platform')
  publishDelete(@Param('platform') platform: string) {
    return this.service.publishConfigDelete(platform);
  }

  @Get('/content-pieces')
  contentPieces() {
    return this.service.contentPieces();
  }

  @Post('/assets/upload')
  @UseInterceptors(FileInterceptor('file'))
  assetsUpload(
    @UploadedFile()
    file: { originalname?: string; mimetype?: string; size?: number; buffer?: Buffer },
    @Body() body: { title?: string },
  ) {
    if (!file?.buffer?.length) badRequest('未收到上传文件');
    if (file) file.originalname = fixMultipartText(file.originalname) ?? file.originalname;
    if (body?.title) body.title = fixMultipartText(body.title) ?? body.title;
    return this.service.uploadSocialAsset({
      fileName: file.originalname || 'upload.bin',
      contentType: file.mimetype,
      fileBytes: file.buffer,
      title: body?.title ?? null,
    });
  }

  @Get('/media-proxy')
  async mediaProxy(@Query('url') url: string, @Res({ passthrough: true }) res: Response) {
    // Python: stream remote http(s) media for <img>/<video>
    const source = String(url || '').trim();
    if (!source) badRequest('缺少 url 参数');
    let parsed: URL;
    try {
      parsed = new URL(source);
    } catch {
      badRequest('无效的媒体地址');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      badRequest('仅支持 http/https 媒体地址');
    }
    const upstream = await fetch(source);
    if (!upstream.ok) {
      badRequest(`媒体读取失败: ${upstream.status}`);
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', upstream.headers.get('cache-control') || 'no-store');
    res.setHeader('Content-Length', String(buf.length));
    return new StreamableFile(buf);
  }

  @Post('/assets/import-local')
  importLocal(@Body() body: Record<string, unknown>) {
    const path = String(body.path || '').trim();
    if (!path) badRequest('path 不能为空');
    const title =
      typeof body.title === 'string' && body.title.trim() ? body.title.trim() : undefined;
    return this.service.importLocalAsset(path, title);
  }

  @Get('/assets/:asset_id/file')
  assetFile(@Param('asset_id') assetId: string, @Res({ passthrough: true }) res: Response) {
    return this.streamAsset(assetId, res);
  }

  @Get('/assets/:asset_id/file-path')
  assetFilePath(@Param('asset_id') assetId: string) {
    return this.service.getAssetFilePathPayload(assetId);
  }

  @Get('/assets/:asset_id/:file_name')
  assetNamedFile(
    @Param('asset_id') assetId: string,
    @Param('file_name') _fileName: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Python: file_name is display-only; lookup by asset_id
    return this.streamAsset(assetId, res);
  }

  private streamAsset(assetId: string, res: Response) {
    const payload = this.service.getAssetFilePayload(assetId);
    res.setHeader('Content-Type', payload.mimeType);
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(payload.fileName)}"`,
    );
    return new StreamableFile(this.service.openFileStream(payload.path));
  }

  @Get('/campaigns')
  campaigns(
    @Query('status') status?: string,
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.listCampaigns({
      status,
      offset: offset != null && offset !== '' ? Number(offset) : undefined,
      limit: limit != null && limit !== '' ? Number(limit) : undefined,
    });
  }

  @Get('/campaigns/:campaign_id')
  campaign(@Param('campaign_id') id: string) {
    return this.service.getCampaign(id);
  }

  @Post('/campaigns')
  createCampaign(@Body() body: Record<string, unknown>) {
    return this.service.createCampaign(body);
  }

  @Patch('/campaigns/:campaign_id')
  patchCampaign(@Param('campaign_id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.patchCampaign(id, body);
  }

  @Delete('/campaigns/:campaign_id')
  deleteCampaign(@Param('campaign_id') id: string) {
    return this.service.deleteCampaign(id);
  }

  @Post('/webpage/fetch')
  webpageFetch(@Body() body: { url?: string }) {
    return this.service.fetchWebpage(String(body?.url || ''));
  }

  @Post('/file/parse')
  @UseInterceptors(FileInterceptor('file'))
  fileParse(
    @UploadedFile()
    file: { originalname?: string; mimetype?: string; size?: number; buffer?: Buffer },
  ) {
    if (file) file.originalname = fixMultipartText(file.originalname) ?? file.originalname;
    return this.service.parseUploadedFile(file || {});
  }

  @Get('/campaigns/:campaign_id/content-prompts')
  prompts(@Param('campaign_id') campaignId: string) {
    return this.service.listPrompts(campaignId);
  }

  @Post('/campaigns/:campaign_id/content-prompts')
  createPrompt(@Param('campaign_id') campaignId: string, @Body() body: Record<string, unknown>) {
    return this.service.createPrompt(campaignId, body);
  }

  @Post('/campaigns/:campaign_id/content-prompts/:prompt_id/regenerate')
  regeneratePrompt(@Param('campaign_id') campaignId: string, @Param('prompt_id') promptId: string) {
    return this.service.regeneratePrompt(campaignId, promptId);
  }

  @Post('/campaigns/:campaign_id/content-prompts/:prompt_id/retry')
  retryPrompt(@Param('campaign_id') campaignId: string, @Param('prompt_id') promptId: string) {
    return this.service.retryPrompt(campaignId, promptId);
  }

  @Patch('/campaigns/:campaign_id/content-prompts/:prompt_id')
  patchPrompt(
    @Param('campaign_id') campaignId: string,
    @Param('prompt_id') promptId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.patchPrompt(campaignId, promptId, body);
  }

  @Delete('/campaigns/:campaign_id/content-prompts/:prompt_id')
  deletePrompt(@Param('campaign_id') campaignId: string, @Param('prompt_id') promptId: string) {
    return this.service.deletePrompt(campaignId, promptId);
  }

  @Get('/campaigns/:campaign_id/generated-contents')
  generated(@Param('campaign_id') campaignId: string) {
    return this.service.listGenerated(campaignId);
  }

  @Post('/campaigns/:campaign_id/generate-now')
  generateNow(@Param('campaign_id') campaignId: string) {
    return this.service.generateNow(campaignId);
  }

  @Post('/campaigns/:campaign_id/content-prompts/:prompt_id/generate-now')
  generateNowPrompt(
    @Param('campaign_id') campaignId: string,
    @Param('prompt_id') promptId: string,
  ) {
    return this.service.generateNow(campaignId, promptId);
  }

  @Post('/campaigns/:campaign_id/content-prompts/:prompt_id/regenerate-content')
  regenerateContent(
    @Param('campaign_id') campaignId: string,
    @Param('prompt_id') promptId: string,
  ) {
    return this.service.regenerateContentForPrompt(campaignId, promptId);
  }

  @Get('/generated-contents/:gc_id')
  getGenerated(@Param('gc_id') id: string) {
    return this.service.getGenerated(id);
  }

  @Post('/generated-contents/:gc_id/retry')
  retryGenerated(@Param('gc_id') id: string) {
    const g = this.service.getGenerated(id);
    if (g.promptId) {
      return this.service.regenerateContentForPrompt(g.campaignId, g.promptId);
    }
    return this.service.generateNow(g.campaignId);
  }

  @Patch('/generated-contents/:gc_id/review')
  reviewGenerated(@Param('gc_id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.patchGenerated(id, { reviewStatus: body.reviewStatus || body.review_status });
  }

  @Patch('/generated-contents/:gc_id/platforms')
  platformsGenerated(@Param('gc_id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.patchGenerated(id, { platforms: body.platforms });
  }

  @Patch('/generated-contents/:gc_id/scheduled-at')
  scheduleGenerated(@Param('gc_id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.patchGenerated(id, { scheduledAt: body.scheduledAt || body.scheduled_at });
  }

  @Patch('/generated-contents/:gc_id/text')
  textGenerated(@Param('gc_id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.patchGeneratedText(id, body || {});
  }

  @Patch('/generated-contents/:gc_id/account-group')
  accountGroupGenerated(@Param('gc_id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.patchGenerated(id, { accountGroupId: body.accountGroupId ?? body.account_group_id });
  }

  @Post('/generated-contents/:gc_id/publish')
  publish(@Param('gc_id') id: string) {
    return this.service.publishGenerated(id);
  }

  /** 浏览器真实发布：CAS + 入队 SOCIAL_PUBLISH（worker 执行 opencli） */
  @Post('/generated-contents/:gc_id/start-publish')
  startPublish(@Param('gc_id') id: string, @Body() body: Record<string, unknown>) {
    const accountGroupId = (body.accountGroupId ?? body.account_group_id) as string | undefined;
    const platforms = Array.isArray(body.platforms)
      ? body.platforms.map((p) => String(p))
      : undefined;
    return this.service.startBrowserPublish(id, { accountGroupId, platforms });
  }

  // ── Browser integration (FPB / YunLogin + opencli) ───────────

  @Get('/browser/status')
  browserStatus() {
    return this.browser.getBrowserStatus();
  }

  @Post('/browser/start')
  browserStart() {
    return this.browser.startBrowser();
  }

  @Get('/browser/profiles')
  browserProfiles() {
    return this.browser.listProfiles();
  }

  @Get('/browser/config')
  browserConfigGet() {
    return this.browser.getFpbConfigPublic();
  }

  @Put('/browser/config')
  browserConfigPut(@Body() body: { apiToken?: string; binPath?: string }) {
    return this.browser.saveFpbConfig(body || {});
  }

  @Get('/account-groups')
  listAccountGroups() {
    return this.browser.listGroups();
  }

  @Post('/account-groups')
  createAccountGroup(@Body() body: { name?: string }) {
    return this.browser.createGroup(body || {});
  }

  @Get('/account-groups/:group_id')
  getAccountGroup(@Param('group_id') id: string) {
    return this.browser.getGroup(id);
  }

  @Patch('/account-groups/:group_id')
  patchAccountGroup(@Param('group_id') id: string, @Body() body: { name?: string }) {
    return this.browser.renameGroup(id, body || {});
  }

  @Delete('/account-groups/:group_id')
  deleteAccountGroup(@Param('group_id') id: string) {
    return this.browser.deleteGroup(id);
  }

  @Put('/account-groups/:group_id/bindings/:platform')
  upsertBinding(
    @Param('group_id') groupId: string,
    @Param('platform') platform: string,
    @Body() body: { profileId?: string; profileName?: string },
  ) {
    return this.browser.upsertBinding(groupId, platform, body || {});
  }

  @Delete('/account-groups/:group_id/bindings/:platform')
  clearBinding(@Param('group_id') groupId: string, @Param('platform') platform: string) {
    return this.browser.clearBinding(groupId, platform);
  }

  @Delete('/account-groups/:group_id/bindings/:platform/connection')
  clearBindingConnection(@Param('group_id') groupId: string, @Param('platform') platform: string) {
    return this.browser.clearBindingConnection(groupId, platform);
  }

  @Post('/account-groups/:group_id/bindings/:platform/open-window')
  openBindingWindow(@Param('group_id') groupId: string, @Param('platform') platform: string) {
    return this.browser.openWindow(groupId, platform);
  }

  @Post('/account-groups/:group_id/bindings/:platform/login')
  loginBinding(@Param('group_id') groupId: string, @Param('platform') platform: string) {
    return this.browser.login(groupId, platform);
  }

  @Post('/account-groups/:group_id/bindings/:platform/whoami')
  whoamiBinding(@Param('group_id') groupId: string, @Param('platform') platform: string) {
    return this.browser.whoami(groupId, platform);
  }

  @Post('/account-groups/:group_id/bindings/:platform/cancel-auth')
  cancelBindingAuth(@Param('group_id') groupId: string, @Param('platform') platform: string) {
    return this.browser.cancelOpencliAuth(groupId, platform);
  }

  @Post('/generated-contents/:gc_id/publish-results')
  publishResults(@Param('gc_id') id: string, @Body() body: Record<string, unknown>) {
    return { id, results: body };
  }

  /** 单平台最近一次发布日志（关联键：帖子 id + 平台 key） */
  @Get('/generated-contents/:gc_id/publish-logs/:platform')
  getPlatformPublishLog(@Param('gc_id') id: string, @Param('platform') platform: string) {
    return this.service.getPlatformPublishLog(id, platform);
  }

  @Get('/campaigns/:campaign_id/resources')
  campaignResources(@Param('campaign_id') campaignId: string) {
    return this.service.listCampaignResources(campaignId);
  }

  @Delete('/campaigns/:campaign_id/resources/:resource_id')
  deleteResource(
    @Param('campaign_id') campaignId: string,
    @Param('resource_id') resourceId: string,
  ) {
    return this.service.deleteCampaignResource(campaignId, resourceId);
  }

  @Post('/campaigns/:campaign_id/resources')
  addResource(@Param('campaign_id') campaignId: string, @Body() body: Record<string, unknown>) {
    return this.service.addCampaignResource(campaignId, body || {});
  }

  @Get('/resources/:resource_id/file')
  resourceFile(@Param('resource_id') resourceId: string, @Res({ passthrough: true }) res: Response) {
    const payload = this.service.getMediaResourceFilePayload(resourceId);
    res.setHeader('Content-Type', payload.mimeType);
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(payload.fileName)}"`,
    );
    return new StreamableFile(this.service.openFileStream(payload.path));
  }

  @Get('/resources/:resource_id/file-path')
  resourceFilePath(@Param('resource_id') resourceId: string) {
    return this.service.getMediaResourceFilePathPayload(resourceId);
  }

  @Post('/campaigns/ai-generate-name')
  aiName(@Body() body: Record<string, unknown>) {
    return this.service.aiGenerateCampaignName(body || {});
  }

  @Post('/campaigns/ai-generate-theme')
  aiTheme(@Body() body: Record<string, unknown>) {
    return this.service.aiGenerateCampaignTheme(body || {});
  }

  @Post('/campaigns/ai-generate-audience')
  aiAudience(@Body() body: Record<string, unknown>) {
    return this.service.aiGenerateCampaignAudience(body || {});
  }

  @Get('/strategies')
  strategies(@Query('type') type?: string) {
    return this.service.listStrategies(type);
  }

  @Post('/strategies')
  createStrategy(@Body() body: Record<string, unknown>) {
    return this.service.createStrategy(body);
  }

  @Post('/strategies/ai-generate')
  aiStrategy(@Body() body: Record<string, unknown>) {
    return this.service.createStrategy({ name: 'AI 策略', description: String(body.prompt || '') });
  }

  @Get('/strategies/:strategy_id')
  strategy(@Param('strategy_id') id: string) {
    return this.service.getStrategy(id);
  }

  @Patch('/strategies/:strategy_id')
  patchStrategy(@Param('strategy_id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.patchStrategy(id, body);
  }

  @Delete('/strategies/:strategy_id')
  deleteStrategy(@Param('strategy_id') id: string) {
    return this.service.deleteStrategy(id);
  }

  @Post('/strategies/:strategy_id/toggle')
  toggleStrategy(@Param('strategy_id') id: string) {
    return this.service.toggleStrategy(id);
  }

  @Get('/calendar')
  calendar(@Query('start') start?: string, @Query('end') end?: string) {
    return this.service.calendar(start, end);
  }

  /** 正在生成的帖子（营销日历「正在生成」tab） */
  @Get('/calendar/generating-posts')
  generatingPosts() {
    return this.service.listGeneratingPosts();
  }

  /** 近 3 小时内完成发布的帖子（营销日历「最新发布」tab） */
  @Get('/calendar/recent-published-posts')
  recentPublishedPosts() {
    return this.service.listRecentPublishedPosts();
  }

  @Get('/automation-settings')
  getAutomationSettings() {
    return this.service.getSocialAutomationSettings();
  }

  @Patch('/automation-settings')
  patchAutomationSettings(
    @Body()
    body: {
      autoGenerateEnabled?: boolean;
      autoPublishEnabled?: boolean;
    },
  ) {
    return this.service.patchSocialAutomationSettings(body ?? {});
  }
}
