import { Module } from '@nestjs/common';
import { DecisionCenterController } from './decision-center.controller.js';
import { DecisionCenterService } from './decision-center.service.js';

@Module({
  controllers: [DecisionCenterController],
  providers: [DecisionCenterService],
})
export class DecisionCenterModule {}
