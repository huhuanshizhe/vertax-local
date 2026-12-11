import { Module } from '@nestjs/common';
import { TaskSettingsController } from './task-settings.controller.js';
import { TaskSettingsService } from './task-settings.service.js';

@Module({
  controllers: [TaskSettingsController],
  providers: [TaskSettingsService],
  exports: [TaskSettingsService],
})
export class TaskSettingsModule {}
