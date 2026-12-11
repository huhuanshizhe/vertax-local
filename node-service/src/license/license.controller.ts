import { Body, Controller, Delete, Get, Inject, Put } from '@nestjs/common';
import { LicenseService, type LicenseUpsertBody } from './license.service.js';

@Controller()
export class LicenseController {
  constructor(@Inject(LicenseService) private readonly license: LicenseService) {}

  @Get('/api/check-license')
  check() {
    return this.license.getCheck();
  }

  @Put('/api/check-license')
  put(@Body() body: LicenseUpsertBody) {
    return this.license.upsert(body);
  }

  @Delete('/api/check-license')
  del() {
    return this.license.clear();
  }
}
