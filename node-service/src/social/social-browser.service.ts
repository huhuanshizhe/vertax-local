import { Injectable, Logger } from '@nestjs/common';
import { DonutApiError, DonutBrowser } from '@woosau/fingerprint-browser-control';
import { desc, eq } from 'drizzle-orm';
import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, resolve as pathResolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { badRequest, notFound } from '../common/errors.js';
import { nowIso, parseJson, toJson } from '../common/json.js';
import { getDb, schema } from '../db/index.js';

const DONUT_CONFIG_KEY = 'social.donut.config';
const DEFAULT_DONUT_BASE_URL = 'http://127.0.0.1:10108';

export const BROWSER_PLATFORMS = [
  'linkedin',
  'x',
  'facebook',
  'instagram',
  'youtube',
  'tiktok',
] as const;

export type BrowserPlatformId = (typeof BROWSER_PLATFORMS)[number];

const PLATFORM_HOME_URL: Record<string, string> = {
  linkedin: 'https://www.linkedin.com/',
  x: 'https://x.com/',
  facebook: 'https://www.facebook.com/',
  instagram: 'https://www.instagram.com/',
  youtube: 'https://www.youtube.com/',
  tiktok: 'https://www.tiktok.com/',
};

const PLATFORM_TO_OPENCLI: Record<string, string> = {
  linkedin: 'linkedin',
  x: 'twitter',
  twitter: 'twitter',
  facebook: 'facebook',
  instagram: 'instagram',
  youtube: 'youtube',
  tiktok: 'tiktok',
};

export type DonutConfig = {
  apiToken: string;
  binPath: string;
};

function resolveOpencliMain(): string {
  const require = createRequire(import.meta.url);
  // package exports "." -> dist/src/main.js
  const main = require.resolve('@woosau/opencli');
  return main;
}

function mapPlatformToOpencli(platform: string): string {
  const site = PLATFORM_TO_OPENCLI[String(platform || '').trim().toLowerCase()];
  if (!site) badRequest(`不支持的社媒平台: ${platform}`);
  return site;
}

function assertBrowserPlatform(platform: string): BrowserPlatformId {
  const p = String(platform || '').trim().toLowerCase();
  if (!(BROWSER_PLATFORMS as readonly string[]).includes(p)) {
    badRequest(`不支持的社媒平台: ${platform}`);
  }
  return p as BrowserPlatformId;
}

@Injectable()
export class SocialBrowserService {
  private readonly logger = new Logger(SocialBrowserService.name);

  private getDonutBaseUrl(): string {
    return String(process.env.DONUT_BASE_URL || '').trim() || DEFAULT_DONUT_BASE_URL;
  }

  getDonutConfig(): DonutConfig {
    const row = getDb()
      .select()
      .from(schema.appConfig)
      .where(eq(schema.appConfig.key, DONUT_CONFIG_KEY))
      .get();
    const parsed = parseJson<{ apiToken?: string; binPath?: string }>(row?.value ?? '{}', {});
    return {
      apiToken: String(parsed.apiToken || ''),
      binPath: String(parsed.binPath || ''),
    };
  }

  /** 返回给前端时脱敏 token */
  getDonutConfigPublic() {
    const cfg = this.getDonutConfig();
    return {
      apiToken: cfg.apiToken,
      binPath: cfg.binPath,
      hasToken: Boolean(cfg.apiToken),
      baseUrl: this.getDonutBaseUrl(),
    };
  }

  saveDonutConfig(body: { apiToken?: string; binPath?: string }) {
    const prev = this.getDonutConfig();
    const next: DonutConfig = {
      apiToken: body.apiToken != null ? String(body.apiToken).trim() : prev.apiToken,
      binPath: body.binPath != null ? String(body.binPath).trim() : prev.binPath,
    };
    const db = getDb();
    const existing = db.select().from(schema.appConfig).where(eq(schema.appConfig.key, DONUT_CONFIG_KEY)).get();
    const now = nowIso();
    if (existing) {
      db.update(schema.appConfig)
        .set({ value: toJson(next), updatedAt: now, description: 'Donut fingerprint browser config' })
        .where(eq(schema.appConfig.key, DONUT_CONFIG_KEY))
        .run();
    } else {
      db.insert(schema.appConfig)
        .values({
          key: DONUT_CONFIG_KEY,
          value: toJson(next),
          description: 'Donut fingerprint browser config',
          updatedAt: now,
        })
        .run();
    }
    return this.getDonutConfigPublic();
  }

  private createDonutClient(): DonutBrowser {
    const cfg = this.getDonutConfig();
    if (!cfg.apiToken) badRequest('请先配置指纹浏览器 API Token');
    const launch = this.resolveDonutLaunch(cfg.binPath);
    return new DonutBrowser({
      baseUrl: this.getDonutBaseUrl(),
      token: cfg.apiToken,
      ...(launch.exeName ? { exeName: launch.exeName } : {}),
    });
  }

  /** binPath 可为 exe 绝对路径或目录（兼容旧配置） */
  private resolveDonutLaunch(binPath: string): { dir: string; exeName?: string } {
    const raw = String(binPath || '').trim();
    if (!raw) return { dir: '' };
    const resolved = pathResolve(raw);
    const looksLikeFile =
      /\.exe$/i.test(resolved) ||
      (existsSync(resolved) && (() => {
        try {
          return statSync(resolved).isFile();
        } catch {
          return false;
        }
      })());
    if (looksLikeFile) {
      return { dir: dirname(resolved), exeName: basename(resolved) };
    }
    return { dir: resolved };
  }

  /** 将 getBrowsersVersions 原始返回规范为版本字符串列表 */
  private normalizeBrowserVersions(raw: unknown): string[] {
    if (raw == null) return [];
    if (Array.isArray(raw)) {
      return raw.map((v) => String(v ?? '').trim()).filter(Boolean);
    }
    if (typeof raw === 'object') {
      const entries = Object.entries(raw as Record<string, unknown>);
      if (entries.length === 0) return [];
      const out: string[] = [];
      for (const [key, value] of entries) {
        if (Array.isArray(value)) {
          for (const item of value) {
            const s = String(item ?? '').trim();
            if (s) out.push(s);
          }
        } else if (value != null && String(value).trim()) {
          // map: version -> meta，优先用 key（版本号）
          const k = String(key).trim();
          if (k && k !== 'versions' && k !== 'data') out.push(k);
          else out.push(String(value).trim());
        } else if (String(key).trim()) {
          out.push(String(key).trim());
        }
      }
      return out;
    }
    const single = String(raw).trim();
    return single ? [single] : [];
  }

  async getBrowserStatus() {
    const cfg = this.getDonutConfig();
    if (!cfg.apiToken) {
      return {
        running: false,
        configured: false,
        tokenOk: false,
        coreReady: false,
        versions: [] as string[],
        message: '未配置 API Token',
      };
    }
    try {
      const client = this.createDonutClient();
      const running = await client.isRunning();
      const configured = Boolean(cfg.apiToken && cfg.binPath);
      if (!running) {
        return {
          running: false,
          configured,
          tokenOk: null as boolean | null,
          coreReady: null as boolean | null,
          versions: [] as string[],
        };
      }

      // 运行中：探测 token + 浏览器核心
      try {
        const raw = await client.getBrowsersVersions();
        const versions = this.normalizeBrowserVersions(raw);
        if (versions.length === 0) {
          return {
            running: true,
            configured,
            tokenOk: true,
            coreReady: false,
            versions: [],
            message: '浏览器核心未下载，请在指纹浏览器中下载核心后再试',
          };
        }
        return {
          running: true,
          configured,
          tokenOk: true,
          coreReady: true,
          versions,
        };
      } catch (err) {
        if (err instanceof DonutApiError && err.status === 401) {
          return {
            running: true,
            configured,
            tokenOk: false,
            coreReady: false,
            versions: [] as string[],
            message: 'API Token 不正确，请检查浏览器配置',
          };
        }
        // 200 空体返回 undefined 已在上方处理；其它错误给出可读提示
        this.logger.warn(
          `Donut getBrowsersVersions failed: ${err instanceof Error ? err.message : err}`,
        );
        const status = err instanceof DonutApiError ? err.status : undefined;
        return {
          running: true,
          configured,
          tokenOk: status === 401 ? false : null,
          coreReady: false,
          versions: [] as string[],
          message:
            status === 401
              ? 'API Token 不正确，请检查浏览器配置'
              : '无法获取浏览器核心版本（可能核心未下载或接口异常）',
        };
      }
    } catch (err) {
      this.logger.warn(`Donut isRunning failed: ${err instanceof Error ? err.message : err}`);
      return {
        running: false,
        configured: Boolean(cfg.apiToken && cfg.binPath),
        tokenOk: null as boolean | null,
        coreReady: null as boolean | null,
        versions: [] as string[],
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async startBrowser() {
    const cfg = this.getDonutConfig();
    if (!cfg.apiToken) badRequest('请先配置指纹浏览器 API Token');
    if (!cfg.binPath) badRequest('请先配置指纹浏览器 exe 路径');
    const launch = this.resolveDonutLaunch(cfg.binPath);
    if (!launch.dir) badRequest('请先配置指纹浏览器 exe 路径');
    const client = this.createDonutClient();
    await client.start(launch.dir);
    return this.getBrowserStatus();
  }

  async listProfiles() {
    const client = this.createDonutClient();
    const { profiles, total } = await client.listProfilesWithProxies();
    return {
      total,
      profiles: profiles.map((p) => ({
        id: p.id,
        name: p.name,
        browser: p.browser,
        version: p.version,
        proxyId: p.proxy_id ?? null,
        remoteDebuggingPort: p.remote_debugging_port ?? null,
        isOpen: p.remote_debugging_port != null && Number(p.remote_debugging_port) > 0,
        proxy: p.proxy,
      })),
    };
  }

  // ── Account groups ──────────────────────────────────────────

  listGroups() {
    return getDb()
      .select()
      .from(schema.socialAccountGroup)
      .orderBy(desc(schema.socialAccountGroup.updatedAt))
      .all();
  }

  createGroup(body: { name?: string }) {
    const name = String(body.name || '').trim();
    if (!name) badRequest('分组名称不能为空');
    const id = randomUUID();
    const now = nowIso();
    getDb()
      .insert(schema.socialAccountGroup)
      .values({ id, name, createdAt: now, updatedAt: now })
      .run();
    return this.getGroup(id);
  }

  renameGroup(id: string, body: { name?: string }) {
    const row = getDb().select().from(schema.socialAccountGroup).where(eq(schema.socialAccountGroup.id, id)).get();
    if (!row) notFound('分组不存在');
    const name = String(body.name || '').trim();
    if (!name) badRequest('分组名称不能为空');
    getDb()
      .update(schema.socialAccountGroup)
      .set({ name, updatedAt: nowIso() })
      .where(eq(schema.socialAccountGroup.id, id))
      .run();
    return this.getGroup(id);
  }

  deleteGroup(id: string) {
    const row = getDb().select().from(schema.socialAccountGroup).where(eq(schema.socialAccountGroup.id, id)).get();
    if (!row) notFound('分组不存在');
    getDb().delete(schema.socialBrowserBinding).where(eq(schema.socialBrowserBinding.groupId, id)).run();
    getDb().delete(schema.socialAccountGroup).where(eq(schema.socialAccountGroup.id, id)).run();
    return { deleted: true };
  }

  private mapBinding(b: typeof schema.socialBrowserBinding.$inferSelect) {
    return {
      ...b,
      accountMeta: parseJson(b.accountMeta, {}),
    };
  }

  getGroup(id: string) {
    const group = getDb().select().from(schema.socialAccountGroup).where(eq(schema.socialAccountGroup.id, id)).get();
    if (!group) notFound('分组不存在');
    const bindings = getDb()
      .select()
      .from(schema.socialBrowserBinding)
      .where(eq(schema.socialBrowserBinding.groupId, id))
      .all()
      .map((b) => this.mapBinding(b));
    const byPlatform = new Map(bindings.map((b) => [b.platform, b]));
    const platforms = BROWSER_PLATFORMS.map((platform) => {
      const b = byPlatform.get(platform);
      return (
        b || {
          id: null,
          groupId: id,
          platform,
          profileId: null,
          profileName: null,
          connected: false,
          accountName: null,
          accountMeta: {},
          lastCheckedAt: null,
          createdAt: null,
          updatedAt: null,
        }
      );
    });
    return { ...group, platforms };
  }

  upsertBinding(groupId: string, platformRaw: string, body: { profileId?: string; profileName?: string }) {
    assertBrowserPlatform(platformRaw);
    const platform = String(platformRaw).trim().toLowerCase();
    const group = getDb().select().from(schema.socialAccountGroup).where(eq(schema.socialAccountGroup.id, groupId)).get();
    if (!group) notFound('分组不存在');
    const profileId = String(body.profileId || '').trim();
    if (!profileId) badRequest('请选择 profile');
    const profileName = String(body.profileName || '').trim() || profileId;
    const now = nowIso();
    const existing = getDb()
      .select()
      .from(schema.socialBrowserBinding)
      .where(eq(schema.socialBrowserBinding.groupId, groupId))
      .all()
      .find((b) => b.platform === platform);

    if (existing) {
      getDb()
        .update(schema.socialBrowserBinding)
        .set({
          profileId,
          profileName,
          // 换 profile 后视为未连接，需重新 login
          connected: existing.profileId === profileId ? existing.connected : false,
          accountName: existing.profileId === profileId ? existing.accountName : null,
          accountMeta: existing.profileId === profileId ? existing.accountMeta : '{}',
          updatedAt: now,
        })
        .where(eq(schema.socialBrowserBinding.id, existing.id))
        .run();
    } else {
      getDb()
        .insert(schema.socialBrowserBinding)
        .values({
          id: randomUUID(),
          groupId,
          platform,
          profileId,
          profileName,
          connected: false,
          accountName: null,
          accountMeta: '{}',
          lastCheckedAt: null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    }
    getDb()
      .update(schema.socialAccountGroup)
      .set({ updatedAt: now })
      .where(eq(schema.socialAccountGroup.id, groupId))
      .run();
    return this.getGroup(groupId);
  }

  clearBindingConnection(groupId: string, platformRaw: string) {
    assertBrowserPlatform(platformRaw);
    const platform = String(platformRaw).trim().toLowerCase();
    const existing = getDb()
      .select()
      .from(schema.socialBrowserBinding)
      .where(eq(schema.socialBrowserBinding.groupId, groupId))
      .all()
      .find((b) => b.platform === platform);
    if (!existing) notFound('尚未绑定该平台');
    getDb()
      .update(schema.socialBrowserBinding)
      .set({
        connected: false,
        accountName: null,
        accountMeta: '{}',
        lastCheckedAt: null,
        updatedAt: nowIso(),
      })
      .where(eq(schema.socialBrowserBinding.id, existing.id))
      .run();
    return this.getGroup(groupId);
  }

  /** 取消 profile 绑定（删除该平台绑定行） */
  clearBinding(groupId: string, platformRaw: string) {
    assertBrowserPlatform(platformRaw);
    const platform = String(platformRaw).trim().toLowerCase();
    const group = getDb().select().from(schema.socialAccountGroup).where(eq(schema.socialAccountGroup.id, groupId)).get();
    if (!group) notFound('分组不存在');
    const existing = getDb()
      .select()
      .from(schema.socialBrowserBinding)
      .where(eq(schema.socialBrowserBinding.groupId, groupId))
      .all()
      .find((b) => b.platform === platform);
    if (existing) {
      getDb().delete(schema.socialBrowserBinding).where(eq(schema.socialBrowserBinding.id, existing.id)).run();
      getDb()
        .update(schema.socialAccountGroup)
        .set({ updatedAt: nowIso() })
        .where(eq(schema.socialAccountGroup.id, groupId))
        .run();
    }
    return this.getGroup(groupId);
  }

  private requireBinding(groupId: string, platform: string) {
    const existing = getDb()
      .select()
      .from(schema.socialBrowserBinding)
      .where(eq(schema.socialBrowserBinding.groupId, groupId))
      .all()
      .find((b) => b.platform === platform);
    if (!existing?.profileId) badRequest('请先选择并绑定 fingerprint profile');
    return existing;
  }

  private async ensureProfilePort(profileId: string, homeUrl: string): Promise<number> {
    const client = this.createDonutClient();
    let profile = await client.getProfile(profileId);
    let port = profile.remote_debugging_port ?? null;
    if (port == null || Number(port) <= 0) {
      await client.openUrl(profileId, homeUrl);
      // 稍等 CDP 就绪
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 500));
        profile = await client.getProfile(profileId);
        port = profile.remote_debugging_port ?? null;
        if (port != null && Number(port) > 0) break;
      }
    }
    if (port == null || Number(port) <= 0) {
      badRequest('无法获取 profile 的 remote_debugging_port，请先打开窗口');
    }
    return Number(port);
  }

  async openWindow(groupId: string, platformRaw: string) {
    const platform = assertBrowserPlatform(platformRaw);
    const binding = this.requireBinding(groupId, platform);
    const homeUrl = PLATFORM_HOME_URL[platform];
    const client = this.createDonutClient();
    await client.openUrl(binding.profileId!, homeUrl);
    const profile = await client.getProfile(binding.profileId!);
    const port = profile.remote_debugging_port ?? null;
    return {
      ok: true,
      profileId: binding.profileId,
      remoteDebuggingPort: port,
      isOpen: port != null && Number(port) > 0,
      url: homeUrl,
    };
  }

  private async spawnOpencli(args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string; exitCode: number | null }> {
    const mainJs = resolveOpencliMain();
    return new Promise((resolve) => {
      const child = spawn(process.execPath, [mainJs, ...args], {
        env: { ...process.env },
        windowsHide: true,
      });
      let stdout = '';
      let stderr = '';
      child.stdout?.on('data', (d) => {
        stdout += String(d);
      });
      child.stderr?.on('data', (d) => {
        stderr += String(d);
      });
      child.on('error', (err) => {
        resolve({ ok: false, stdout, stderr: err.message, exitCode: null });
      });
      child.on('close', (code) => {
        resolve({ ok: code === 0, stdout, stderr, exitCode: code });
      });
    });
  }

  private parseOpencliIdentity(stdout: string): {
    connected: boolean;
    accountName: string | null;
    meta: Record<string, unknown>;
    message?: string;
  } {
    const text = String(stdout || '').trim();
    // try JSON lines / whole JSON
    let data: unknown = null;
    try {
      data = JSON.parse(text);
    } catch {
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          data = JSON.parse(lines[i]!);
          break;
        } catch {
          /* continue */
        }
      }
    }
    if (!data) {
      return { connected: false, accountName: null, meta: {}, message: text.slice(0, 500) || 'opencli 无输出' };
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== 'object') {
      return { connected: false, accountName: null, meta: {}, message: '无法解析 opencli 结果' };
    }
    const obj = row as Record<string, unknown>;
    const loggedIn = obj.logged_in === true || obj.loggedIn === true || obj.ok === true;
    const accountName =
      (obj.name as string) ||
      (obj.username as string) ||
      (obj.nickname as string) ||
      (obj.screen_name as string) ||
      (obj.vanity as string) ||
      (obj.public_id as string) ||
      (obj.user_id as string) ||
      (obj.id as string) ||
      null;
    return {
      connected: Boolean(loggedIn || accountName),
      accountName: accountName ? String(accountName) : null,
      meta: obj,
    };
  }

  private async runOpencliAuth(groupId: string, platformRaw: string, action: 'login' | 'whoami') {
    const platform = assertBrowserPlatform(platformRaw);
    const binding = this.requireBinding(groupId, platform);
    const homeUrl = PLATFORM_HOME_URL[platform];
    const port = await this.ensureProfilePort(binding.profileId!, homeUrl);
    const site = mapPlatformToOpencli(platform);
    const cdp = `http://127.0.0.1:${port}`;
    const result = await this.spawnOpencli([
      site,
      action,
      '--cdp-endpoint',
      cdp,
      '--format',
      'json',
    ]);
    const parsed = this.parseOpencliIdentity(result.stdout);
    if (!result.ok && !parsed.connected) {
      const detail = result.stderr || parsed.message || `opencli ${action} 失败`;
      badRequest(detail.slice(0, 800));
    }
    const now = nowIso();
    getDb()
      .update(schema.socialBrowserBinding)
      .set({
        connected: parsed.connected,
        accountName: parsed.accountName,
        accountMeta: toJson(parsed.meta),
        lastCheckedAt: now,
        updatedAt: now,
      })
      .where(eq(schema.socialBrowserBinding.id, binding.id))
      .run();
    return {
      ...this.getGroup(groupId),
      lastAction: action,
      opencliOk: result.ok,
      remoteDebuggingPort: port,
      identity: parsed,
    };
  }

  login(groupId: string, platform: string) {
    return this.runOpencliAuth(groupId, platform, 'login');
  }

  whoami(groupId: string, platform: string) {
    return this.runOpencliAuth(groupId, platform, 'whoami');
  }
}
