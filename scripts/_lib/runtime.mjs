/**
 * Shared helpers for maint scripts under scripts/*.mjs
 * Uses node-service deps (better-sqlite3 / ioredis / bullmq / dotenv).
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '../..');

const requireNs = createRequire(path.join(REPO_ROOT, 'node-service/package.json'));

export function loadEnv() {
  const dotenv = requireNs('dotenv');
  dotenv.config({ path: path.join(REPO_ROOT, '.env.example') });
  dotenv.config({ path: path.join(REPO_ROOT, '.env') });
  dotenv.config({ path: path.join(REPO_ROOT, '.env.local'), override: true });

  if (!process.env.VERTAX_APP_ROOT?.trim()) {
    process.env.VERTAX_APP_ROOT = REPO_ROOT;
  }
  if (!process.env.VERTAX_DATA_DIR?.trim()) {
    process.env.VERTAX_DATA_DIR = path.join(process.env.VERTAX_APP_ROOT, 'data');
  }
  if (!process.env.VERTAX_LOG_DIR?.trim()) {
    process.env.VERTAX_LOG_DIR = path.join(process.env.VERTAX_APP_ROOT, 'logs');
  }
  if (!process.env.REDIS_URL?.trim()) {
    process.env.REDIS_URL = 'redis://127.0.0.1:6380/0';
  }
}

export function resolveSqlitePath() {
  const dataDir = (process.env.VERTAX_DATA_DIR || path.join(REPO_ROOT, 'data')).trim();
  return path.join(dataDir, 'vertax.db');
}

export function openSqlite() {
  const Database = requireNs('better-sqlite3');
  const dbPath = resolveSqlitePath();
  if (!fs.existsSync(dbPath)) {
    throw new Error(`SQLite 不存在: ${dbPath}`);
  }
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}

export function tableExists(db, name) {
  const row = db
    .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name = ?`)
    .get(name);
  return Boolean(row);
}

export function countRows(db, table) {
  if (!tableExists(db, table)) return 0;
  const row = db.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get();
  return Number(row?.c || 0);
}

export function deleteAll(db, table) {
  if (!tableExists(db, table)) return 0;
  const before = countRows(db, table);
  db.prepare(`DELETE FROM "${table}"`).run();
  return before;
}

export function redisConnection() {
  const url = process.env.REDIS_URL || 'redis://127.0.0.1:6380/0';
  const base = {
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    lazyConnect: true,
    enableOfflineQueue: false,
    showFriendlyErrorStack: true,
    retryStrategy: () => null,
  };
  try {
    const u = new URL(url);
    return {
      ...base,
      host: u.hostname || '127.0.0.1',
      port: Number(u.port || 6379),
      password: u.password || undefined,
      db: Number((u.pathname || '/0').replace('/', '') || 0),
    };
  } catch {
    return { ...base, host: '127.0.0.1', port: 6380 };
  }
}

function createRedisClient() {
  const IORedis = requireNs('ioredis');
  const client = new IORedis(redisConnection());
  client.on('error', () => {
    /* swallow: scripts report failures via thrown errors */
  });
  return client;
}

async function withRedis(fn) {
  const client = createRedisClient();
  try {
    await client.connect();
    return await fn(client);
  } finally {
    try {
      client.disconnect();
    } catch {
      /* ignore */
    }
  }
}

export async function deleteRedisKeys(patterns) {
  try {
    return await withRedis(async (client) => {
      let deleted = 0;
      for (const pattern of patterns) {
        let cursor = '0';
        do {
          const [next, keys] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
          cursor = next;
          if (keys.length) {
            deleted += await client.del(...keys);
          }
        } while (cursor !== '0');
      }
      return deleted;
    });
  } catch (err) {
    console.warn(`[redis] 跳过 key 清理: ${err instanceof Error ? err.message : String(err)}`);
    return 0;
  }
}

/** Obliterate BullMQ `default` queue (+ leftover bull:default:* keys). */
export async function purgeBullmqDefault() {
  const { Queue } = requireNs('bullmq');
  const connection = redisConnection();
  let obliterated = false;
  const queue = new Queue('default', { connection });
  try {
    await queue.obliterate({ force: true });
    obliterated = true;
  } catch (err) {
    console.warn(`[purge_queue] obliterate: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    await queue.close().catch(() => undefined);
  }

  let bullKeys = 0;
  let legacyCelery = 0;
  try {
    await withRedis(async (client) => {
      const patterns = ['bull:default:*', 'celery-task-meta-*', 'unacked', 'unacked_index'];
      for (const pattern of patterns) {
        if (!pattern.includes('*')) {
          legacyCelery += await client.del(pattern);
          continue;
        }
        let cursor = '0';
        do {
          const [next, keys] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
          cursor = next;
          if (keys.length) {
            const n = await client.del(...keys);
            if (pattern.startsWith('bull:')) bullKeys += n;
            else legacyCelery += n;
          }
        } while (cursor !== '0');
      }
    });
  } catch (err) {
    console.warn(`[purge_queue] redis scan: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { obliterated, bullKeys, legacyCeleryKeys: legacyCelery };
}

export { requireNs };
