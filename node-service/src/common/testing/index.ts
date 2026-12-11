/**
 * 公共测试基座入口。新测试统一从这里引，不要再深引 test/helpers。
 *
 * - db.ts    临时隔离 SQLite + seed
 * - app.ts   进程内 supertest app 工厂（不监听端口）
 *
 * 真实 Redis + worker 的队列 e2e 基建（queue-e2e / job-wait）仍在 test/helpers/，
 * 由队列类 e2e 直接引用，不纳入生产编译。
 */
export * from './db.js';
export * from './app.js';
export * from './http-errors.js';
export * from './llm-env.js';
