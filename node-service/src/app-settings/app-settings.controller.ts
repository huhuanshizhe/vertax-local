import { Body, Controller, Get, Inject, Param, Patch } from '@nestjs/common';
import { AppSettingsService } from './app-settings.service.js';

@Controller('/api/app-settings')
export class AppSettingsController {
  constructor(@Inject(AppSettingsService) private readonly service: AppSettingsService) {}

  @Get()
  list() {
    return this.service.listMap();
  }

  @Get('/:key')
  one(@Param('key') key: string) {
    return this.service.getOne(key);
  }

  @Patch()
  patch(@Body() body: Record<string, unknown>) {
    return this.service.patch(body || {});
  }
}
