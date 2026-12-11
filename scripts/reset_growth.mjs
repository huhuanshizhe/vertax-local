#!/usr/bin/env node
/**
 * 清空增长系统：主题集群内容、内容规划、内容库 + Redis 同步状态 + BullMQ。
 *
 * 用法：node scripts/reset_growth.mjs
 */
import {
  countRows,
  deleteAll,
  deleteRedisKeys,
  loadEnv,
  openSqlite,
  purgeBullmqDefault,
  resolveSqlitePath,
  tableExists,
} from './_lib/runtime.mjs';

const GROWTH_REDIS_PATTERNS = ['growth:topic-sync-status:*'];

const DEFAULT_TOPIC_CONTENT = {
  topicCluster: {
    name: '',
    customerUnderstanding: [],
    buyerUnderstanding: [],
    questionDirections: [],
    publishingDirections: [],
    clusters: [],
  },
  openQuestions: [],
  confidence: null,
  evidenceIds: [],
  lastSyncedAt: null,
};

function resetGrowthDb(db) {
  const counts = {
    growth_contents: countRows(db, 'growth_contents'),
    content_plans: countRows(db, 'content_plans'),
    growth_topic_clusters: countRows(db, 'growth_topic_clusters'),
  };

  const tx = db.transaction(() => {
    deleteAll(db, 'growth_contents');
    deleteAll(db, 'content_plans');
    if (tableExists(db, 'growth_topic_clusters')) {
      db.prepare(
        `UPDATE growth_topic_clusters SET content = ?, source_meta = NULL, updated_at = ?`,
      ).run(JSON.stringify(DEFAULT_TOPIC_CONTENT), new Date().toISOString());
    }
  });
  tx();
  return counts;
}

async function main() {
  loadEnv();
  console.log('正在重置增长系统数据...');
  console.log(`  sqlite=${resolveSqlitePath()}`);

  let counts;
  const db = openSqlite();
  try {
    counts = resetGrowthDb(db);
  } finally {
    db.close();
  }

  counts.redis_growth_keys = await deleteRedisKeys(GROWTH_REDIS_PATTERNS);
  const queue = await purgeBullmqDefault();
  counts.queue_obliterated = queue.obliterated ? 1 : 0;
  counts.queue_bull_keys = queue.bullKeys;
  counts.queue_legacy_keys = queue.legacyCeleryKeys;

  console.log('重置完成：');
  console.log('  [主题]');
  console.log(`    - 主题集群 (growth_topic_clusters): ${counts.growth_topic_clusters} 条已清空内容`);
  console.log('  [内容规划]');
  console.log(`    - 内容规划 (content_plans): ${counts.content_plans}`);
  console.log('  [内容库]');
  console.log(`    - 内容条目 (growth_contents): ${counts.growth_contents}`);
  console.log('  [Redis]');
  console.log(`    - 主题同步状态: ${counts.redis_growth_keys}`);
  console.log('  [队列]');
  console.log(`    - BullMQ obliterate: ${counts.queue_obliterated ? 'ok' : 'skip'}`);
  console.log(`    - bull:default:* 删除: ${counts.queue_bull_keys}`);
  console.log(`    - 遗留 celery key 删除: ${counts.queue_legacy_keys}`);
  console.log('  重要: 请重启应用或 queue worker，否则内存里 prefetch 的旧任务仍可能执行一次。');
  return 0;
}

try {
  process.exit(await main());
} catch (err) {
  console.error(`重置失败: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
