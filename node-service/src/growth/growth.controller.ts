import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { GrowthService } from './growth.service.js';

@Controller('/api/growth')
export class GrowthController {
  constructor(@Inject(GrowthService) private readonly service: GrowthService) {}

  @Get('/topics')
  topics() {
    return this.service.getTopics();
  }

  @Get('/topics/sync-status')
  syncStatus(@Query('profileKey') profileKey?: string) {
    return this.service.getSyncStatus(profileKey);
  }

  @Get('/topics/sync-status/stream')
  syncStream(@Query('profileKey') profileKey: string, @Res() res: Response) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.write(this.service.syncStatusStream(profileKey));
    res.end();
  }

  @Put('/topics')
  saveTopics(@Body() body: { content: Record<string, unknown>; source_meta?: Record<string, unknown> | null }) {
    return this.service.saveTopics(body);
  }

  @Post('/topics/sync-from-knowledge')
  syncFromKnowledge(@Body() body: { profileKey?: string; force?: boolean }) {
    return this.service.syncFromKnowledge(body);
  }

  @Get('/plans')
  plans(@Query('status') status?: string, @Query('limit') limit?: string) {
    return this.service.listPlans({ status, limit: limit ? Number(limit) : undefined });
  }

  @Post('/plans')
  createPlan(@Body() body: Record<string, unknown>) {
    return this.service.createPlan(body);
  }

  @Get('/plans/:plan_id')
  getPlan(@Param('plan_id') planId: string) {
    return this.service.getPlan(planId);
  }

  @Patch('/plans/:plan_id')
  patchPlan(@Param('plan_id') planId: string, @Body() body: Record<string, unknown>) {
    return this.service.patchPlan(planId, body);
  }

  @Post('/plans/generate')
  generatePlan(@Body() body: Record<string, unknown>) {
    return this.service.generatePlan(body);
  }

  @Post('/plans/from-persona')
  planFromPersona(@Body() body: Record<string, unknown>) {
    return this.service.planFromPersona(body);
  }

  @Delete('/plans/:plan_id')
  deletePlan(@Param('plan_id') planId: string) {
    return this.service.deletePlan(planId);
  }

  @Get('/contents/stats')
  contentStats() {
    return this.service.contentStats();
  }

  @Get('/contents')
  contents(@Query('status') status?: string, @Query('plan_id') planId?: string, @Query('limit') limit?: string) {
    return this.service.listContents({
      status,
      plan_id: planId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('/contents')
  createContent(@Body() body: Record<string, unknown>) {
    return this.service.createContent(body);
  }

  @Get('/contents/:content_id')
  getContent(@Param('content_id') contentId: string) {
    return this.service.getContent(contentId);
  }

  @Patch('/contents/:content_id')
  patchContent(@Param('content_id') contentId: string, @Body() body: Record<string, unknown>) {
    return this.service.patchContent(contentId, body);
  }

  @Delete('/contents/:content_id')
  deleteContent(@Param('content_id') contentId: string) {
    return this.service.deleteContent(contentId);
  }

  @Post('/contents/bulk-delete')
  bulkDelete(@Body() body: { ids?: string[] }) {
    return this.service.bulkDeleteContents(body);
  }

  @Post('/contents/generate-from-plan/:plan_id')
  generateFromPlan(@Param('plan_id') planId: string) {
    return this.service.generateFromPlan(planId);
  }

  @Get('/contents/:content_id/seo-score')
  seoScore(@Param('content_id') contentId: string) {
    return this.service.seoScore(contentId);
  }

  @Post('/contents/:content_id/optimize-geo')
  optimizeGeo(@Param('content_id') contentId: string) {
    return this.service.optimizeGeo(contentId);
  }

  @Post('/contents/:content_id/optimize-seo-meta')
  optimizeSeoMeta(@Param('content_id') contentId: string) {
    return this.service.optimizeSeoMeta(contentId);
  }
}
