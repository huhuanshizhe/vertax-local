/**
 * 进程内 Nest app 工厂：supertest 打 createApp()，不监听端口，临时 SQLite 隔离。
 * 对应测试约定：HTTP 集成用 *.api.spec.ts，DB 用隔离临时实例。
 */
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../app.module.js';
import { closeDb } from '../../db/index.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedOwnerUser,
  seedTaskSettings,
  type TempDbHandle,
} from './db.js';

export type TestApp = {
  app: INestApplication;
  /** supertest 绑定的 server，直接 `await api.get('/health')` */
  api: ReturnType<typeof request>;
  tmp: TempDbHandle;
  close: () => Promise<void>;
};

export interface CreateTestAppOptions {
  /** 自动 seed 登录用户 + taskSettings，默认 true */
  seed?: boolean;
  /** 禁用 BullMQ（无 Redis 也能跑），默认 true；需要真实队列时传 false 并自行准备 Redis */
  disableQueue?: boolean;
  /** 临时 DB 前缀 */
  prefix?: string;
  /** seed taskSettings 开关 */
  kbEnabled?: boolean;
  growthEnabled?: boolean;
  discoveryEnabled?: boolean;
  discoveryInfoEnabled?: boolean;
}

/**
 * 装配整体 AppModule 到临时 SQLite，不 listen。
 * 用例结束必须 `await app.close()`（或用 afterAll 调 close）。
 */
export async function createTestApp(opts: CreateTestAppOptions = {}): Promise<TestApp> {
  const {
    seed = true,
    disableQueue = true,
    prefix = 'vertax-api-',
    kbEnabled = true,
    growthEnabled = true,
    discoveryEnabled = false,
    discoveryInfoEnabled = true,
  } = opts;

  if (disableQueue) process.env.VERTAX_DISABLE_QUEUE = '1';
  const tmp = prepareTempDb(prefix);

  if (seed) {
    seedOwnerUser('api-owner', 'API测试用户');
    seedTaskSettings({ kbEnabled, growthEnabled, discoveryEnabled, discoveryInfoEnabled });
  }
  closeDb();

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  await app.init();

  const api = request(app.getHttpServer());
  return {
    app,
    api,
    tmp,
    close: async () => {
      await app.close();
      closeDb();
      cleanupTempDb(tmp);
    },
  };
}
