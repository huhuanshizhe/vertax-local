import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { isAuthLicenseEnforced } from '../auth/auth.service.js';
import { getDb, schema } from '../db/index.js';
import { parseJson, toJson, nowIso } from '../common/json.js';
import { isDiscoveryEnabled } from '../common/task-guard.js';
import {
  getOrCreateSettings,
  syncDiscoveryNextRunAfterFlagChange,
} from '../radar/radar.repository.js';
import { UNLIMITED_LEADS } from '../radar/radar.constants.js';

const SINGLETON_ID = 1;

/** Align with python-service `auth_license_bypass` when VERTAX_ENFORCE_AUTH_LICENSE=false. */
const MOCK_LICENSE = {
  code: 'VERTAX-DEV-MOCK-LICENSE',
  customer_name: 'Vertax Dev Mock',
  modules: ['radar', 'social', 'growth'] as string[],
  period: 'year',
  monthly_leads_limit: 2 ** 31 - 1,
  expires_at: '2099-09-09T23:59:59+08:00',
  user_id: 'vertax-dev-mock-user',
};

export type LicenseUpsertBody = {
  code: string;
  customer_name: string;
  modules: string[];
  period: string;
  monthly_leads_limit: number;
  expires_at: string;
  payload?: Record<string, unknown> | null;
};

@Injectable()
export class LicenseService {
  private rowToCheck(row: typeof schema.clientLicense.$inferSelect | undefined) {
    if (!row) return { status: 'none' };
    const modules = parseJson<string[]>(row.modules, []);
    const payload = parseJson<Record<string, unknown> | null>(row.payload, null);
    return {
      status: row.status || 'none',
      id: row.id,
      code: row.code,
      customer_name: row.customerName,
      modules,
      period: row.period,
      monthly_leads_limit: row.monthlyLeadsLimit,
      expires_at: row.expiresAt,
      activated_at: row.activatedAt,
      updated_at: row.updatedAt,
      payload:
        payload ??
        ({
          customer_name: row.customerName,
          modules,
          period: row.period,
          expires_at: row.expiresAt,
          monthly_leads_limit: row.monthlyLeadsLimit,
        } as Record<string, unknown>),
    };
  }

  getCheck() {
    if (!isAuthLicenseEnforced()) {
      return this.ensureMockLicense();
    }
    const db = getDb();
    const row = db.select().from(schema.clientLicense).where(eq(schema.clientLicense.id, SINGLETON_ID)).get();
    return this.rowToCheck(row);
  }

  /**
   * DEV bypass：写入 active mock 授权（与 Python `ensure_mock_auth_and_license` 对齐）。
   * 侧栏「未授权」来自 check-license status=none；关强校验时必须落库 mock。
   *
   * 重要：页面轮询 check-license 会反复调用本方法。已有 mock 授权时不得再
   * activateAcquisition（会强制打开 discovery_enabled，冲掉雷达页「暂停」）。
   */
  ensureMockLicense() {
    const db = getDb();
    const existing = db
      .select()
      .from(schema.clientLicense)
      .where(eq(schema.clientLicense.id, SINGLETON_ID))
      .get();
    if (existing?.code === MOCK_LICENSE.code && existing.status === 'active') {
      // 已种子化：只保证雷达余量为无限，不改 task_settings 开关
      const settings = getOrCreateSettings('default');
      db.update(schema.pyRadarDiscoverySettings)
        .set({ monthlyLeadsRemaining: UNLIMITED_LEADS, updatedAt: nowIso() })
        .where(eq(schema.pyRadarDiscoverySettings.id, settings.id))
        .run();
      return this.rowToCheck(existing);
    }

    const now = nowIso();
    const payload = {
      v: 1,
      customer_name: MOCK_LICENSE.customer_name,
      modules: MOCK_LICENSE.modules,
      period: MOCK_LICENSE.period,
      expires_at: MOCK_LICENSE.expires_at,
      monthly_leads_limit: MOCK_LICENSE.monthly_leads_limit,
      ext: {
        user_id: MOCK_LICENSE.user_id,
        license_type: 'dev_mock',
        license_id: 'dev-mock',
      },
      mock: true,
      refreshed_at: now,
    };
    return this.upsert(
      {
        code: MOCK_LICENSE.code,
        customer_name: MOCK_LICENSE.customer_name,
        modules: MOCK_LICENSE.modules,
        period: MOCK_LICENSE.period,
        monthly_leads_limit: MOCK_LICENSE.monthly_leads_limit,
        expires_at: MOCK_LICENSE.expires_at,
        payload,
      },
      { activateAcquisition: true },
    );
  }

  upsert(body: LicenseUpsertBody, opts?: { activateAcquisition?: boolean }) {
    const db = getDb();
    const now = nowIso();
    const values = {
      id: SINGLETON_ID,
      code: body.code,
      customerName: body.customer_name,
      modules: toJson(body.modules),
      period: body.period,
      monthlyLeadsLimit: body.monthly_leads_limit,
      expiresAt: body.expires_at,
      status: 'active',
      activatedAt: now,
      updatedAt: now,
      payload: body.payload != null ? toJson(body.payload) : null,
    };
    const existing = db.select().from(schema.clientLicense).where(eq(schema.clientLicense.id, SINGLETON_ID)).get();
    if (existing) {
      db.update(schema.clientLicense).set(values).where(eq(schema.clientLicense.id, SINGLETON_ID)).run();
    } else {
      db.insert(schema.clientLicense).values(values).run();
    }
    // 正式激活/兑换默认打开获客开关；巡检/重复 mock 种子不得覆盖用户「暂停」
    if (opts?.activateAcquisition !== false) {
      this.activateAcquisition();
    }
    // DEV mock：刷新雷达月度余量为「无限」
    if (!isAuthLicenseEnforced()) {
      const settings = getOrCreateSettings('default');
      db.update(schema.pyRadarDiscoverySettings)
        .set({ monthlyLeadsRemaining: UNLIMITED_LEADS, updatedAt: now })
        .where(eq(schema.pyRadarDiscoverySettings.id, settings.id))
        .run();
    }
    const row = db.select().from(schema.clientLicense).where(eq(schema.clientLicense.id, SINGLETON_ID)).get();
    return this.rowToCheck(row);
  }

  clear() {
    if (!isAuthLicenseEnforced()) return this.getCheck();
    const db = getDb();
    db.delete(schema.clientLicense).where(eq(schema.clientLicense.id, SINGLETON_ID)).run();
    this.deactivateAcquisition();
    return { status: 'none' };
  }

  activateAcquisition() {
    const db = getDb();
    const now = nowIso();
    const previousEnabled = isDiscoveryEnabled();
    const row = db.select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get();
    if (!row) {
      db.insert(schema.taskSettings)
        .values({
          id: 1,
          discoveryEnabled: true,
          discoveryInfoEnabled: true,
          kbEnabled: true,
          growthEnabled: true,
          socialAutoGenerateEnabled: true,
          socialAutoPublishEnabled: true,
          updatedAt: now,
        })
        .run();
    } else {
      db.update(schema.taskSettings)
        .set({ discoveryEnabled: true, discoveryInfoEnabled: true, updatedAt: now })
        .where(eq(schema.taskSettings.id, 1))
        .run();
    }
    syncDiscoveryNextRunAfterFlagChange(previousEnabled, true);
  }

  deactivateAcquisition() {
    const db = getDb();
    const now = nowIso();
    const previousEnabled = isDiscoveryEnabled();
    db.update(schema.taskSettings)
      .set({ discoveryEnabled: false, discoveryInfoEnabled: false, updatedAt: now })
      .where(eq(schema.taskSettings.id, 1))
      .run();
    syncDiscoveryNextRunAfterFlagChange(previousEnabled, false);
  }

  evaluateExpiry() {
    const db = getDb();
    const row = db.select().from(schema.clientLicense).where(eq(schema.clientLicense.id, SINGLETON_ID)).get();
    if (!row) return;
    const exp = Date.parse(row.expiresAt);
    if (!Number.isFinite(exp)) return;
    if (exp < Date.now() && row.status === 'active') {
      db.update(schema.clientLicense)
        .set({ status: 'expired', updatedAt: nowIso() })
        .where(eq(schema.clientLicense.id, SINGLETON_ID))
        .run();
      this.deactivateAcquisition();
    }
  }
}
