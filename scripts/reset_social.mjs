#!/usr/bin/env node
/**
 * 清空社媒营销已生成/发布内容数据。
 *
 * Nest 主表：GeneratedContent（及遗留 SocialPost / PostVersion，若库中仍存在）。
 * 不删：SocialAccount、Asset、MarketingStrategy、活动配置。
 *
 * 用法：node scripts/reset_social.mjs
 */
import {
  countRows,
  deleteAll,
  loadEnv,
  openSqlite,
  resolveSqlitePath,
  tableExists,
} from './_lib/runtime.mjs';

function resetSocialDb(db) {
  const counts = {
    generated_contents: countRows(db, 'GeneratedContent'),
    content_prompts: countRows(db, 'ContentPrompt'),
    social_posts: countRows(db, 'SocialPost'),
    post_versions: countRows(db, 'PostVersion'),
  };

  const tx = db.transaction(() => {
    // 先删遗留帖子版本/帖子（若有）
    deleteAll(db, 'PostVersion');
    deleteAll(db, 'SocialPost');
    // Nest 生成内容
    deleteAll(db, 'GeneratedContent');
    deleteAll(db, 'ContentPrompt');
  });
  tx();

  // 仅报告实际存在过的表
  if (!tableExists(db, 'SocialPost')) counts.social_posts = 0;
  if (!tableExists(db, 'PostVersion')) counts.post_versions = 0;
  return counts;
}

async function main() {
  loadEnv();
  console.log('正在重置社媒内容发布数据...');
  console.log(`  sqlite=${resolveSqlitePath()}`);

  const db = openSqlite();
  try {
    const counts = resetSocialDb(db);
    console.log('重置完成：');
    console.log(`  - 生成内容 (GeneratedContent): ${counts.generated_contents}`);
    console.log(`  - 内容提示 (ContentPrompt): ${counts.content_prompts}`);
    console.log(`  - 遗留发布帖子 (SocialPost): ${counts.social_posts}`);
    console.log(`  - 遗留平台版本 (PostVersion): ${counts.post_versions}`);
    console.log('  说明: 未清空社媒账号 (SocialAccount)、素材 (Asset)、策略/活动。');
    return 0;
  } finally {
    db.close();
  }
}

try {
  process.exit(await main());
} catch (err) {
  console.error(`重置失败: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
