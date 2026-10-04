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

  @Get('/update-status/stream')
  updateStream(@Query('profileKey') profileKey: string, @Res() res: Response) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.write(this.service.updateStatusStream(profileKey));
    res.end();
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
