/**
 * 一次性/可重复脚本：把主表 kb_embeddings 的 text_embedding 批量回填进 sqlite-vec 索引表
 * kb_embeddings_vec。幂等：先清空 vec0 表再全量重建。
 *
 * 用法（在 node-service 目录）：
 *   npx tsx scripts/rebuild-vec-index.mjs
 */
import { config } from 'dotenv';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../.env.local') });
config({ path: resolve(__dirname, '../../.env') });

const { getSqlite } = await import('../src/db/index.ts');
const { resolveSqlitePath } = await import('../src/db/sqlite-path.ts');
const { getSqliteVecExt } = await import('../src/common/paths.ts');

const VEC_TABLE = 'kb_embeddings_vec';
const TABLE = 'kb_embeddings';
const EMBEDDING_DIMS = 1024;

console.log('db', resolveSqlitePath());
const sqlite = getSqlite();

let ext = (process.env.SQLITE_VEC_EXTENSION || process.env.SQLITE_VEC_PATH || '').trim();
if (!ext || !existsSync(ext)) ext = getSqliteVecExt();
if (!existsSync(ext)) {
  throw new Error(`未找到 sqlite-vec 扩展: ${ext}`);
}
sqlite.loadExtension(ext);
console.log('sqlite-vec loaded:', ext);

sqlite.exec(`DROP TABLE IF EXISTS ${VEC_TABLE}`);
sqlite.exec(
  `CREATE VIRTUAL TABLE IF NOT EXISTS ${VEC_TABLE} USING vec0(embedding float[${EMBEDDING_DIMS}]);`,
);

const total = sqlite.prepare(`SELECT COUNT(*) c FROM ${TABLE} WHERE text_embedding IS NOT NULL`).get().c;
console.log('待回填向量:', total);

sqlite.exec(`DELETE FROM ${VEC_TABLE}`);
const insert = sqlite.prepare(`INSERT INTO ${VEC_TABLE}(rowid, embedding) VALUES (?, ?)`);
const rows = sqlite
  .prepare(`SELECT rowid, text_embedding FROM ${TABLE} WHERE text_embedding IS NOT NULL`)
  .all();

const rebuild = sqlite.transaction(() => {
  let n = 0;
  for (const r of rows) {
    insert.run(BigInt(r.rowid), r.text_embedding);
    n += 1;
  }
  return n;
});
const done = rebuild();
console.log('已写入 vec0 索引:', done);
