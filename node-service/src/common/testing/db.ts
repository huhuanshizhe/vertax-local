/**
 * 测试 DB 基座：每个用例/套件用独立临时目录的 SQLite，跑完清理。
 * 从旧 test/helpers/temp-db.ts 迁入，旧文件仅做转发以兼容历史 import。
 */
import { eq } from 'drizzle-orm';
import { mkdtempSync, rmSync, existsSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { closeDb, getDb, schema } from '../../db/index.js';
import { runMigrations } from '../../db/migrate.js';
import { parseSqliteDatabaseUrl, resolveSqlitePath, toSqliteDatabaseUrl } from '../../db/sqlite-path.js';
import { nowIso } from '../../common/json.js';

export type TempDbHandle = {
  dir: string;
  dbPath: string;
  databaseUrl: string;
  /** When true, cleanupTempDb must not delete the directory (stack orchestrator owns lifecycle). */
  shared?: boolean;
};

/** Resolve repo root (parent of node-service) for VERTAX_APP_ROOT / workspace. */
export function resolveRepoRoot(): string {
  const cwd = process.cwd();
  if (isRepoRoot(cwd)) return cwd;
  const parent = resolve(cwd, '..');
  if (isRepoRoot(parent)) return parent;
  return parent;
}

function isRepoRoot(dir: string): boolean {
  return existsSync(join(dir, 'portable')) || existsSync(join(dir, 'package-lock.json'));
}

/** Load OPENAI/LLM keys from repo `.env.local` if present (does not override existing env). */
export function loadRepoEnvLocal(): void {
  const envPath = join(resolveRepoRoot(), '.env.local');
  if (!existsSync(envPath)) return;
  const text = readFileSync(envPath, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

export function hasLlmApiKey(): boolean {
  return Boolean((process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || '').trim());
}

export function isStackDbMode(): boolean {
  const flag = (process.env.VERTAX_STACK_DB || '').trim().toLowerCase();
  if (flag === '1' || flag === 'true' || flag === 'yes') return true;
  return Boolean((process.env.VERTAX_STACK_DATABASE_URL || '').trim());
}

/**
 * Fresh migrated SQLite for unit tests — or attach shared stack DB when VERTAX_STACK_DB=1 /
 * VERTAX_STACK_DATABASE_URL is set (orchestrator owns the directory lifecycle).
 */
export function prepareTempDb(prefix = 'vertax-unit-'): TempDbHandle {
  const stackUrl = (process.env.VERTAX_STACK_DATABASE_URL || '').trim();
  const stackMode = isStackDbMode();

  if (stackMode && (stackUrl || process.env.DATABASE_URL)) {
    const databaseUrl = stackUrl || String(process.env.DATABASE_URL);
    process.env.DATABASE_URL = databaseUrl;
    const resolved =
      parseSqliteDatabaseUrl(databaseUrl) || join(process.env.VERTAX_DATA_DIR || tmpdir(), 'vertax.db');
    process.env.VERTAX_DATA_DIR = process.env.VERTAX_DATA_DIR || dirname(resolved);
    process.env.VERTAX_APP_ROOT = process.env.VERTAX_APP_ROOT || resolveRepoRoot();
    closeDb();
    mkdirSync(dirname(resolved), { recursive: true });
    runMigrations(resolved);
    closeDb();
    return {
      dir: process.env.VERTAX_DATA_DIR!,
      dbPath: resolved,
      databaseUrl,
      shared: true,
    };
  }

  const dir = mkdtempSync(join(tmpdir(), prefix));
  const dbPath = join(dir, 'vertax.db');
  const databaseUrl = toSqliteDatabaseUrl(dbPath);
  process.env.DATABASE_URL = databaseUrl;
  process.env.VERTAX_DATA_DIR = dir;
  process.env.VERTAX_APP_ROOT = resolveRepoRoot();
  closeDb();
  const resolved = resolveSqlitePath();
  runMigrations(resolved);
  closeDb();
  return { dir, dbPath: resolved, databaseUrl, shared: false };
}

export function cleanupTempDb(handle: TempDbHandle | null | undefined): void {
  closeDb();
  if (handle?.shared || isStackDbMode()) {
    const stackUrl = (process.env.VERTAX_STACK_DATABASE_URL || '').trim();
    if (stackUrl) process.env.DATABASE_URL = stackUrl;
    return;
  }
  if (handle?.dir) {
    try {
      rmSync(handle.dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
  delete process.env.DATABASE_URL;
  delete process.env.VERTAX_DATA_DIR;
}

export function seedOwnerUser(userId = 'unit-owner-1', name = '单元测试用户'): void {
  const now = nowIso();
  const existing = getDb().select().from(schema.clientLoginUser).where(eq(schema.clientLoginUser.id, 1)).get();
  if (existing) {
    getDb()
      .update(schema.clientLoginUser)
      .set({ userId, name, updatedAt: now })
      .where(eq(schema.clientLoginUser.id, 1))
      .run();
    return;
  }
  getDb()
    .insert(schema.clientLoginUser)
    .values({
      id: 1,
      userId,
      name,
      email: 'unit@test.local',
      phone: '',
      company: 'Unit Co',
      loggedInAt: now,
      updatedAt: now,
    })
    .run();
}

export function seedTaskSettings(opts?: {
  discoveryEnabled?: boolean;
  discoveryInfoEnabled?: boolean;
  kbEnabled?: boolean;
  growthEnabled?: boolean;
}): void {
  const now = nowIso();
  const existing = getDb().select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get();
  if (!existing) {
    getDb()
      .insert(schema.taskSettings)
      .values({
        id: 1,
        discoveryEnabled: opts?.discoveryEnabled ?? false,
        discoveryInfoEnabled: opts?.discoveryInfoEnabled ?? false,
        kbEnabled: opts?.kbEnabled ?? true,
        growthEnabled: opts?.growthEnabled ?? true,
        updatedAt: now,
      })
      .run();
    return;
  }
  getDb()
    .update(schema.taskSettings)
    .set({
      discoveryEnabled: opts?.discoveryEnabled ?? existing.discoveryEnabled,
      discoveryInfoEnabled: opts?.discoveryInfoEnabled ?? existing.discoveryInfoEnabled,
      kbEnabled: opts?.kbEnabled ?? existing.kbEnabled,
      growthEnabled: opts?.growthEnabled ?? existing.growthEnabled,
      updatedAt: now,
    })
    .where(eq(schema.taskSettings.id, 1))
    .run();
}
