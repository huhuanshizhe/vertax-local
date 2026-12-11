import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JobHandlersModule } from './queue/job-handlers.module.js';
import { QueueModule } from './queue/queue.module.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Worker-only Nest context: consumes `default` job queue. */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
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
    JobHandlersModule,
  ],
})
export class WorkerModule {}
