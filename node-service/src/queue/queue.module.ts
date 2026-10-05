import { DynamicModule, Global, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { DEFAULT_QUEUE_NAME, isQueueDisabled } from './queue.constants.js';
import { JobsService } from './jobs.service.js';

export function redisConnection() {
  const url = process.env.REDIS_URL || 'redis://127.0.0.1:6380/0';
  try {
    const u = new URL(url);
    return {
      host: u.hostname || '127.0.0.1',
      port: Number(u.port || 6379),
      password: u.password || undefined,
      db: Number((u.pathname || '/0').replace('/', '') || 0),
      maxRetriesPerRequest: null as null,
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    };
  } catch {
    return {
      host: '127.0.0.1',
      port: 6380,
      maxRetriesPerRequest: null as null,
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    };
  }
}

@Global()
@Module({})
export class QueueModule {
  static forRoot(): DynamicModule {
    if (isQueueDisabled()) {
      return {
        module: QueueModule,
        global: true,
        providers: [JobsService],
        exports: [JobsService],
      };
    }
    return {
      module: QueueModule,
      global: true,
      imports: [
        BullModule.forRoot({
          connection: redisConnection(),
        }),
        BullModule.registerQueue({
          name: DEFAULT_QUEUE_NAME,
          defaultJobOptions: {
            attempts: 1,
          },
        }),
      ],
      providers: [JobsService],
      exports: [BullModule, JobsService],
    };
  }
}
