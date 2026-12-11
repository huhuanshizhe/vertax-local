#!/usr/bin/env node
/**
 * 清空获客雷达：发现/补全记录、候选池、外联库 + 相关 Redis 状态 + BullMQ。
 *
 * 用法：node scripts/reset_radar.mjs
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

const OUTREACH_REDIS_PATTERNS = [
  'outreach:contact-search-status:*',
  'outreach:dossier-status:*',
  'outreach:pack-status:*',
  'outreach:opportunity-status:*',
  'outreach:email-draft-status:*',
  'outreach:linkedin-draft-status:*',
  'outreach:whatsapp-draft-status:*',
];

const RADAR_REDIS_PATTERNS = ['radar:intelligence-status:*'];

function resetRadarDb(db) {
  const counts = {
    outreach_records: countRows(db, 'outreach_records'),
    prospect_dossiers: countRows(db, 'prospect_dossiers'),
    outreach_packs: countRows(db, 'outreach_packs'),
    prospect_contacts: countRows(db, 'ProspectContact'),
    prospect_companies: countRows(db, 'ProspectCompany'),
    radar_enrichment_runs: countRows(db, 'py_radar_enrichment_runs'),
    radar_candidates: countRows(db, 'py_radar_candidates'),
    radar_discovery_runs: countRows(db, 'py_radar_discovery_runs'),
  };

  const tx = db.transaction(() => {
    deleteAll(db, 'outreach_records');
    deleteAll(db, 'prospect_dossiers');
    deleteAll(db, 'outreach_packs');
    deleteAll(db, 'ProspectContact');
    deleteAll(db, 'ProspectCompany');
    deleteAll(db, 'py_radar_enrichment_runs');
    deleteAll(db, 'py_radar_candidates');
    deleteAll(db, 'py_radar_discovery_runs');

    if (tableExists(db, 'py_radar_discovery_settings')) {
      db.prepare(
        `UPDATE py_radar_discovery_settings SET
          discovery_lock_token = NULL,
          discovery_locked_at = NULL,
          discovery_next_run_at = NULL,
          last_discovery_run_at = NULL,
          last_discovery_finished_at = NULL,
          last_discovery_error = NULL,
          last_enrichment_scan_at = NULL`,
      ).run();
    }
  });
  tx();
  return counts;
}

async function main() {
  loadEnv();
  console.log('正在重置获客雷达数据...');
  console.log(`  sqlite=${resolveSqlitePath()}`);

  let counts;
  const db = openSqlite();
  try {
    counts = resetRadarDb(db);
  } finally {
    db.close();
  }

  counts.redis_outreach_keys = await deleteRedisKeys(OUTREACH_REDIS_PATTERNS);
  counts.redis_radar_keys = await deleteRedisKeys(RADAR_REDIS_PATTERNS);

  const queue = await purgeBullmqDefault();
  counts.queue_obliterated = queue.obliterated ? 1 : 0;
  counts.queue_bull_keys = queue.bullKeys;
  counts.queue_legacy_keys = queue.legacyCeleryKeys;

  console.log('重置完成：');
  console.log('  [工作台]');
  console.log(`    - 最近发现记录 (py_radar_discovery_runs): ${counts.radar_discovery_runs}`);
  console.log(`    - 候选补全记录 (py_radar_enrichment_runs): ${counts.radar_enrichment_runs}`);
  console.log(`    - 外联任务 Redis 状态: ${counts.redis_outreach_keys}`);
  console.log(`    - 候选情报 Redis 状态: ${counts.redis_radar_keys}`);
  console.log('  [候选池]');
  console.log(`    - 候选公司 (py_radar_candidates): ${counts.radar_candidates}`);
  console.log('  [外联库]');
  console.log(`    - 外联公司 (ProspectCompany): ${counts.prospect_companies}`);
  console.log(`    - 联系人 (ProspectContact): ${counts.prospect_contacts}`);
  console.log(`    - 背调简报 (prospect_dossiers): ${counts.prospect_dossiers}`);
  console.log(`    - 外联方案 (outreach_packs): ${counts.outreach_packs}`);
  console.log(`    - 外联记录 (outreach_records): ${counts.outreach_records}`);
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
