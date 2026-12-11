import {
  Body,
  Controller,
  Get,
  HttpException,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { badRequest, notFound } from '../common/http-errors.js';
import { mapRadarBusinessError, RadarService } from './radar.service.js';
import { RadarBusinessError } from './radar.errors.js';

@Controller('/api/radar')
export class RadarController {
  constructor(@Inject(RadarService) private readonly service: RadarService) {}

  @Get('/workspace')
  workspace() {
    return this.service.getWorkspace();
  }

  @Patch('/workspace/discovery-settings')
  patchDiscovery(@Body() body: { enabled?: boolean; intervalMinutes?: number }) {
    return this.service.patchDiscoverySettings(body || {});
  }

  @Post('/workspace/discovery/run')
  async runDiscovery() {
    try {
      return await this.service.runDiscovery();
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '发起发现任务失败');
    }
  }

  @Get('/candidates')
  listCandidates(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('tier') tier?: string,
    @Query('limit') limit = '100',
    @Query('offset') offset = '0',
  ) {
    const lim = Math.min(200, Math.max(1, Number(limit) || 100));
    const off = Math.max(0, Number(offset) || 0);
    if (tier && !['A', 'B', 'C'].includes(tier)) badRequest('tier 须为 A、B 或 C');
    return this.service.listCandidates({ status, search, tier, limit: lim, offset: off });
  }

  @Post('/candidates/batch-delete')
  batchDelete(@Body() body: { ids?: string[] }) {
    return this.service.deleteCandidates(body?.ids || []);
  }

  @Get('/candidates/:candidateId')
  getCandidate(@Param('candidateId') candidateId: string) {
    try {
      return this.service.getCandidate(candidateId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      notFound('候选不存在');
    }
  }

  @Patch('/candidates/:candidateId')
  patchCandidate(@Param('candidateId') candidateId: string, @Body() body: Record<string, unknown>) {
    try {
      return this.service.updateCandidate(candidateId, body || {});
    } catch (e) {
      if (e instanceof HttpException) throw e;
      notFound('候选不存在');
    }
  }

  @Post('/candidates/:candidateId/review')
  review(
    @Param('candidateId') candidateId: string,
    @Body() body: { status: string; note?: string; reason?: string },
  ) {
    try {
      return this.service.reviewCandidate(candidateId, body);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '审核失败');
    }
  }

  @Post('/candidates/:candidateId/enrich')
  async enrich(@Param('candidateId') candidateId: string) {
    try {
      return await this.service.generateIntelligence(candidateId);
    } catch (e) {
      if (e instanceof RadarBusinessError) mapRadarBusinessError(e);
      if (e instanceof HttpException) throw e;
      notFound('候选不存在');
    }
  }

  @Get('/candidates/:candidateId/enrich-status')
  enrichStatus(@Param('candidateId') candidateId: string) {
    try {
      return this.service.getIntelligenceStatus(candidateId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      notFound('候选不存在');
    }
  }
}
