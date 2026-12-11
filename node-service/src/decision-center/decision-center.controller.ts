import { Controller, Get, Inject, Query } from '@nestjs/common';
import { DecisionCenterService } from './decision-center.service.js';

@Controller('/api/decision-center')
export class DecisionCenterController {
  constructor(@Inject(DecisionCenterService) private readonly service: DecisionCenterService) {}

  @Get('/core')
  core() {
    return this.service.getCore();
  }

  @Get('/briefing')
  briefing(@Query('mode') mode = 'rules') {
    return this.service.getBriefing(mode || 'rules');
  }
}
