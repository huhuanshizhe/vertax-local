import { Body, Controller, Get, Headers, Inject, Patch, Post, Put, UnauthorizedException } from '@nestjs/common';
import { unlockWithCode, verifyUnlockToken } from './task-settings.access.js';
import { TaskSettingsService } from './task-settings.service.js';

@Controller('/api/task-settings')
export class TaskSettingsController {
  constructor(@Inject(TaskSettingsService) private readonly service: TaskSettingsService) {}

  private auth(token?: string) {
    try {
      verifyUnlockToken(token);
    } catch (e) {
      if (e instanceof UnauthorizedException) throw e;
      throw e;
    }
  }

  @Post('/unlock')
  unlock(@Body() body: { code: string }) {
    return unlockWithCode(body?.code || '');
  }

  @Get()
  get(@Headers('x-task-settings-token') token?: string) {
    this.auth(token);
    return this.service.getPayload();
  }

  @Patch()
  patch(
    @Headers('x-task-settings-token') token: string | undefined,
    @Body()
    body: {
      discovery_enabled?: boolean;
      discovery_info_enabled?: boolean;
      kb_enabled?: boolean;
      growth_enabled?: boolean;
      social_auto_generate_enabled?: boolean;
      social_auto_publish_enabled?: boolean;
    },
  ) {
    this.auth(token);
    return this.service.patch(body || {});
  }

  @Put('/monthly-leads-remaining')
  monthly(
    @Headers('x-task-settings-token') token: string | undefined,
    @Body() body: { monthly_leads_remaining?: number | string | null },
  ) {
    this.auth(token);
    return this.service.setMonthlyLeadsRemaining(body?.monthly_leads_remaining ?? null);
  }

  @Put('/discovery-interval')
  interval(
    @Headers('x-task-settings-token') token: string | undefined,
    @Body() body: { discovery_interval_minutes: number | string },
  ) {
    this.auth(token);
    return this.service.setDiscoveryInterval(body.discovery_interval_minutes);
  }

  @Put('/discovery-provider')
  provider(
    @Headers('x-task-settings-token') token: string | undefined,
    @Body() body: { discovery_provider: string },
  ) {
    this.auth(token);
    return this.service.setDiscoveryProvider(body.discovery_provider);
  }

  @Post('/purge')
  async purge(
    @Headers('x-task-settings-token') token: string | undefined,
    @Body() body: { group: string },
  ) {
    this.auth(token);
    return this.service.purge(body?.group);
  }
}
