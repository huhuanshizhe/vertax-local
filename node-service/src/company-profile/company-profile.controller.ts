import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CompanyProfileService } from './company-profile.service.js';

@Controller('/api/company-profile')
export class CompanyProfileController {
  constructor(@Inject(CompanyProfileService) private readonly service: CompanyProfileService) {}

  @Get('/current')
  current() {
    return this.service.getCurrent();
  }

  @Get('/bootstrap')
  bootstrap() {
    return this.service.getBootstrap();
  }

  /**
   * Long-lived SSE: poll analyzing flag until settle, then emit completed/failed.
   * (Nest has no Redis pubsub for company-profile like Python; polling replaces it.)
   */
  @Get('/update-status/stream')
  async updateStream(@Query('profileKey') profileKey: string, @Res() res: Response) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const key = profileKey || 'default';
    let closed = false;
    const writeEvent = (type: string) => {
      if (closed) return;
      const chunk = this.service.buildUpdateEvent(key, type);
      res.write(chunk);
    };

    writeEvent('snapshot');

    const started = Date.now();
    const maxMs = 12 * 60_000;
    const interval = setInterval(() => {
      if (closed) return;
      const status = this.service.getUpdateStatus(key);
      if (!status.isAnalyzing) {
        writeEvent(status.error ? 'failed' : 'completed');
        clearInterval(interval);
        if (!closed) {
          closed = true;
          res.end();
        }
        return;
      }
      if (Date.now() - started > maxMs) {
        writeEvent('expired');
        clearInterval(interval);
        if (!closed) {
          closed = true;
          res.end();
        }
        return;
      }
      writeEvent('snapshot');
    }, 2000);

    reqOnClose(res, () => {
      closed = true;
      clearInterval(interval);
    });
  }

  @Get('/analyzable-documents')
  analyzableDocuments() {
    return this.service.listAnalyzableDocuments();
  }

  @Get('/target-regions')
  targetRegions() {
    return this.service.targetRegions();
  }

  @Post('/update')
  update(@Body() body: { document_ids?: string[] }) {
    return this.service.startUpdate(body.document_ids);
  }

  @Post('/versions/save')
  saveVersion(@Body() body: { baseVersionId?: string; content?: Record<string, unknown>; changeNote?: string }) {
    return this.service.saveVersion(body);
  }

  @Post('/versions/:version_id/activate')
  activate(@Param('version_id') versionId: string, @Body() body?: { changeNote?: string }) {
    return this.service.activateVersion(versionId, body?.changeNote);
  }

  @Delete('/versions/:version_id')
  deleteVersion(@Param('version_id') versionId: string) {
    return this.service.deleteVersion(versionId);
  }

  @Patch('/current')
  patch(@Body() body: Record<string, unknown>) {
    return this.service.patchCurrent(body);
  }

  @Post('/reset')
  reset(@Body() body: { confirm?: boolean }) {
    return this.service.reset(body);
  }
}

function reqOnClose(res: Response, fn: () => void) {
  res.on('close', fn);
  res.req?.on?.('close', fn);
}
