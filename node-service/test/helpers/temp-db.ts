import { eq } from 'drizzle-orm';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { closeDb, getDb, schema } from '../../src/db/index.js';
import { runMigrations } from '../../src/db/migrate.js';
import { resolveSqlitePath, toSqliteDatabaseUrl } from '../../src/db/sqlite-path.js';
import { nowIso } from '../../src/common/json.js';

export type TempDbHandle = {
  dir: string;
  dbPath: string;
  databaseUrl: string;
};

/** Resolve repo root (parent of node-service) for VERTAX_APP_ROOT / workspace. */
export function resolveRepoRoot(): string {
  const cwd = process.cwd();
  if (existsSync(join(cwd, 'pnpm-workspace.yaml'))) return cwd;
  const parent = resolve(cwd, '..');
  if (existsSync(join(parent, 'pnpm-workspace.yaml'))) return parent;
  return parent;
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

/**
 * Fresh migrated SQLite for unit tests.
 * Points `DATABASE_URL=sqlite:///<abs-temp>/vertax.db`（与生产同一解析路径），
 * 并设 VERTAX_DATA_DIR / VERTAX_APP_ROOT（upload、workspace 等）。
 */
export function prepareTempDb(prefix = 'vertax-unit-'): TempDbHandle {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const dbPath = join(dir, 'vertax.db');
  const databaseUrl = toSqliteDatabaseUrl(dbPath);
  process.env.DATABASE_URL = databaseUrl;
  process.env.VERTAX_DATA_DIR = dir;
  process.env.VERTAX_APP_ROOT = resolveRepoRoot();
  closeDb();
  // 走 resolveSqlitePath，确认 DATABASE_URL 生效
  const resolved = resolveSqlitePath();
  runMigrations(resolved);
  closeDb();
  return { dir, dbPath: resolved, databaseUrl };
}

export function cleanupTempDb(handle: TempDbHandle | null | undefined): void {
  closeDb();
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
