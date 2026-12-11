import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppController } from './app.controller.js';
import { AuthModule } from './auth/auth.module.js';
import { LicenseModule } from './license/license.module.js';
import { TaskSettingsModule } from './task-settings/task-settings.module.js';
import { AppSettingsModule } from './app-settings/app-settings.module.js';
import { AssistantModule } from './assistant/assistant.module.js';
import { DecisionCenterModule } from './decision-center/decision-center.module.js';
import { SystemController } from './system/system.controller.js';
import { ScheduleAppModule } from './schedule/schedule-app.module.js';
import { QueueModule } from './queue/queue.module.js';
import { CompanyProfileModule } from './company-profile/company-profile.module.js';
import { GrowthModule } from './growth/growth.module.js';
import { KbModule } from './kb/kb.module.js';
import { SocialModule } from './social/social.module.js';
import { RadarModule } from './radar/radar.module.js';
import { OutreachModule } from './outreach/outreach.module.js';
import { AgentModule } from './agent/agent.module.js';

// dist/app.module.js → 仓库根；cwd 在 node-service 时 ../.env.local 也可
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Nest：数组靠前的文件优先（勿把 .env.example 放在 .env.local 前面）
      envFilePath: [
        path.join(repoRoot, '.env.local'),
        path.join(repoRoot, '.env'),
        path.join(repoRoot, '.env.example'),
        '../.env.local',
        '../.env',
        '../.env.example',
      ],
    }),
    QueueModule.forRoot(),
    ScheduleAppModule,
    AuthModule,
    LicenseModule,
    TaskSettingsModule,
    AppSettingsModule,
    AssistantModule,
    DecisionCenterModule,
    KbModule,
    CompanyProfileModule,
    GrowthModule,
    SocialModule,
    RadarModule,
    OutreachModule,
    AgentModule,
  ],
  controllers: [AppController, SystemController],
})
export class AppModule {}
