import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../db/index.js';
import { parseJson, toJson, nowIso } from '../common/json.js';

const SOCIAL_MODE_KEY = 'social.integration_mode';
/** 全局调试模式：开启后社媒发布走 opencli --dry-run，成功即视为发布成功 */
export const DEBUG_MODE_KEY = 'app.debug_mode';

@Injectable()
export class AppSettingsService {
  ensureDefaults() {
    const db = getDb();
    const row = db.select().from(schema.appConfig).where(eq(schema.appConfig.key, SOCIAL_MODE_KEY)).get();
    if (!row) {
      db.insert(schema.appConfig)
        .values({ key: SOCIAL_MODE_KEY, value: toJson('browser'), description: null, updatedAt: nowIso() })
        .run();
    }
    const debugRow = db.select().from(schema.appConfig).where(eq(schema.appConfig.key, DEBUG_MODE_KEY)).get();
    if (!debugRow) {
      db.insert(schema.appConfig)
        .values({
          key: DEBUG_MODE_KEY,
          value: toJson(false),
          description: '调试模式：社媒发布 dry-run',
          updatedAt: nowIso(),
        })
        .run();
    }
  }

  /** 供 job / 发布链路读取；未配置视为关闭 */
  isDebugModeEnabled(): boolean {
    this.ensureDefaults();
    const row = getDb().select().from(schema.appConfig).where(eq(schema.appConfig.key, DEBUG_MODE_KEY)).get();
    if (!row) return false;
    const v = parseJson<unknown>(row.value, row.value);
    return v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true';
  }

  listMap() {
    this.ensureDefaults();
    const db = getDb();
    const rows = db.select().from(schema.appConfig).all();
    const out: Record<string, unknown> = {};
    for (const r of rows) out[r.key] = parseJson(r.value, r.value);
    return out;
  }

  getOne(key: string) {
    const db = getDb();
    const row = db.select().from(schema.appConfig).where(eq(schema.appConfig.key, key)).get();
    if (!row) throw new NotFoundException(`配置不存在: ${key}`);
    return {
      key: row.key,
      value: parseJson(row.value, row.value),
      description: row.description,
      updatedAt: row.updatedAt,
    };
  }

  patch(body: Record<string, unknown>) {
    if (!body || typeof body !== 'object' || !Object.keys(body).length) {
      throw new BadRequestException('请求体必须是非空对象');
    }
    const db = getDb();
    for (const [rawKey, rawValue] of Object.entries(body)) {
      const key = String(rawKey || '').trim();
      if (!key) throw new BadRequestException('配置 key 不能为空');
      let value = rawValue;
      if (key === SOCIAL_MODE_KEY) {
        const mode = String(rawValue || '').trim().toLowerCase();
        if (mode !== 'browser' && mode !== 'api') {
          throw new BadRequestException('social.integration_mode 仅支持 browser 或 api');
        }
        value = mode;
      }
      if (key === DEBUG_MODE_KEY) {
        value = rawValue === true || rawValue === 1 || rawValue === '1' || String(rawValue).toLowerCase() === 'true';
      }
      const existing = db.select().from(schema.appConfig).where(eq(schema.appConfig.key, key)).get();
      if (existing) {
        db.update(schema.appConfig)
          .set({ value: toJson(value), updatedAt: nowIso() })
          .where(eq(schema.appConfig.key, key))
          .run();
      } else {
        db.insert(schema.appConfig)
          .values({ key, value: toJson(value), description: null, updatedAt: nowIso() })
          .run();
      }
    }
    return this.listMap();
  }
}
