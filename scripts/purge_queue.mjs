#!/usr/bin/env node
/**
 * 清空 BullMQ（queue=default）在 Redis 中的任务与相关 key。
 *
 * 适用：reset_radar / reset_growth 等清库后，避免 worker 继续消费旧任务。
 * 建议先停 worker，再跑本脚本，最后重启 worker。
 *
 * 用法：node scripts/purge_queue.mjs
 */
import {
  loadEnv,
  purgeBullmqDefault,
} from './_lib/runtime.mjs';

async function main() {
  loadEnv();
  console.log('正在清空 BullMQ 队列与 Redis 任务缓存...');
  console.log('提示: 请先停掉 queue worker，purge 后再启动。');
  console.log('说明: Redis 清了之后，Worker 内存里 prefetch 的旧任务仍可能跑完，必须重启 Worker。');

  const result = await purgeBullmqDefault();
  console.log('清理完成：');
  console.log(`  - BullMQ obliterate(default): ${result.obliterated ? 'ok' : 'skipped/failed（Redis 可能未启动）'}`);
  console.log(`  - Redis bull:default:* 删除: ${result.bullKeys}`);
  console.log(`  - 遗留 celery/unacked key 删除: ${result.legacyCeleryKeys}`);
  if (!result.obliterated && result.bullKeys === 0) {
    console.log('  [提示] 若 Redis 未开，请先 start-service-redis.bat 后再执行本脚本。');
    return 1;
  }
  console.log('  [下一步] 重启 Nest worker（start-service-worker.bat 或桌面壳）。');
  return 0;
}

process.exit(await main());
