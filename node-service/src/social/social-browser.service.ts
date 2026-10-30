import { Injectable, Logger } from '@nestjs/common';
import { YunLoginApiError, YunLoginBrowser } from '@woosau/fingerprint-browser-control';
import { desc, eq } from 'drizzle-orm';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve as pathResolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { badRequest, notFound } from '../common/errors.js';
import { nowIso, parseJson, toJson } from '../common/json.js';
import { getDb, schema } from '../db/index.js';

const FPB_CONFIG_KEY = 'social.fpb.config';
const LEGACY_DONUT_CONFIG_KEY = 'social.donut.config';
const DEFAULT_FPB_BASE_URL = 'http://localhost:50213';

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

export type FpbConfig = {
  apiToken: string;
  binPath: string;
};

function resolveOpencliMain(): string {
  const require = createRequire(import.meta.url);
  // package exports "." -> dist/src/main.js
  const main = require.resolve('@woosau/opencli');
  return main;
}

/** 审计日志 / Nest 日志用的可复制命令行（含空格参数加引号） */
function formatSpawnCommand(executable: string, args: string[]): string {
  const quote = (s: string) => {
    const t = String(s ?? '');
    if (!t) return '""';
    if (!/[\s"\\]/.test(t)) return t;
    return `"${t.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  };
  return [executable, ...args].map(quote).join(' ');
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

/** getCdp 返回完整地址如 http://localhost:9222；解析失败或 null → 未打开 */
function parseCdpPort(cdp: string | null): number | null {
  if (!cdp) return null;
  try {
    const port = Number(new URL(cdp).port);
    return port > 0 ? port : null;
  } catch {
    return null;
  }
}

@Injectable()
export class SocialBrowserService {
  private readonly logger = new Logger(SocialBrowserService.name);
  /** 进行中的 opencli 子进程：groupId:platform → ChildProcess */
  private readonly opencliProcs = new Map<string, ChildProcess>();
  /** 用户请求取消的 auth 任务（含 ensureProfileCdp 等待阶段） */
  private readonly opencliCancelKeys = new Set<string>();

  private opencliAuthKey(groupId: string, platform: string): string {
    return `${groupId}:${String(platform || '').trim().toLowerCase()}`;
  }

  private isOpencliCancelled(key: string): boolean {
    return this.opencliCancelKeys.has(key);
  }

  private killOpencliChild(child: ChildProcess): void {
    if (child.killed || child.exitCode != null) return;
    const pid = child.pid;
    try {
      child.kill('SIGTERM');
    } catch {
      /* ignore */
    }
    // Windows 下杀掉进程树，避免 node→opencli 残留
    if (process.platform === 'win32' && pid) {
      try {
        spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      } catch {
        /* ignore */
      }
    }
  }

  private getFpbBaseUrl(): string {
    return String(process.env.FPB_BASE_URL || '').trim() || DEFAULT_FPB_BASE_URL;
  }

  /** binPath 须为 exe 绝对路径 */
  private resolveFpbExePath(binPath: string): string {
    const raw = String(binPath || '').trim();
    if (!raw) return '';
    const resolved = pathResolve(raw);
    if (!/\.exe$/i.test(resolved)) return '';
    if (!existsSync(resolved)) return resolved; // 允许尚未落地时仍传入构造（启动时再校验）
    try {
      if (!statSync(resolved).isFile()) return '';
    } catch {
      return '';
    }
    return resolved;
  }

  private readConfigRow(key: string) {
    return getDb().select().from(schema.appConfig).where(eq(schema.appConfig.key, key)).get();
  }

  private writeConfig(key: string, value: FpbConfig, description: string) {
    const db = getDb();
    const now = nowIso();
    const existing = this.readConfigRow(key);
    if (existing) {
      db.update(schema.appConfig)
        .set({ value: toJson(value), updatedAt: now, description })
        .where(eq(schema.appConfig.key, key))
        .run();
    } else {
      db.insert(schema.appConfig)
        .values({
          key,
          value: toJson(value),
          description,
          updatedAt: now,
        })
        .run();
    }
  }

  /** 读 FPB 配置；兼容旧 key social.donut.config 并迁移 */
  getFpbConfig(): FpbConfig {
    let row = this.readConfigRow(FPB_CONFIG_KEY);
    if (!row) {
      const legacy = this.readConfigRow(LEGACY_DONUT_CONFIG_KEY);
      if (legacy) {
        const parsed = parseJson<{ apiToken?: string; binPath?: string }>(legacy.value ?? '{}', {});
        const migrated: FpbConfig = {
          apiToken: String(parsed.apiToken || ''),
          binPath: String(parsed.binPath || ''),
        };
        this.writeConfig(FPB_CONFIG_KEY, migrated, 'FPB fingerprint browser config');
        getDb().delete(schema.appConfig).where(eq(schema.appConfig.key, LEGACY_DONUT_CONFIG_KEY)).run();
        return migrated;
      }
    }
    const parsed = parseJson<{ apiToken?: string; binPath?: string }>(row?.value ?? '{}', {});
    return {
      apiToken: String(parsed.apiToken || ''),
      binPath: String(parsed.binPath || ''),
    };
  }

  getFpbConfigPublic() {
    const cfg = this.getFpbConfig();
    return {
      apiToken: cfg.apiToken,
      binPath: cfg.binPath,
      hasToken: Boolean(cfg.apiToken),
      baseUrl: this.getFpbBaseUrl(),
    };
  }

  saveFpbConfig(body: { apiToken?: string; binPath?: string }) {
    const prev = this.getFpbConfig();
    const next: FpbConfig = {
      apiToken: body.apiToken != null ? String(body.apiToken).trim() : prev.apiToken,
      binPath: body.binPath != null ? String(body.binPath).trim() : prev.binPath,
    };
    this.writeConfig(FPB_CONFIG_KEY, next, 'FPB fingerprint browser config');
    // 清理可能残留的旧 key
    const legacy = this.readConfigRow(LEGACY_DONUT_CONFIG_KEY);
    if (legacy) {
      getDb().delete(schema.appConfig).where(eq(schema.appConfig.key, LEGACY_DONUT_CONFIG_KEY)).run();
    }
    return this.getFpbConfigPublic();
  }

  private createFpbClient(): YunLoginBrowser {
    const cfg = this.getFpbConfig();
    const exePath = this.resolveFpbExePath(cfg.binPath);
    if (!exePath) badRequest('请先配置指纹浏览器 exe 路径');
    return new YunLoginBrowser({
      exePath,
      baseUrl: this.getFpbBaseUrl(),
      ...(cfg.apiToken ? { token: cfg.apiToken } : {}),
    });
  }

  async getBrowserStatus() {
    const cfg = this.getFpbConfig();
    const configured = Boolean(cfg.binPath);
    if (!configured) {
      return {
        running: false,
        configured: false,
        available: false as boolean | null,
        message: '未配置指纹浏览器 exe 路径',
      };
    }
    try {
      const client = this.createFpbClient();
      const running = await client.isRunning();
      if (!running) {
        return {
          running: false,
          configured: true,
          available: null as boolean | null,
        };
      }
      try {
        const available = await client.isAvailable();
        return {
          running: true,
          configured: true,
          available,
          ...(available ? {} : { message: '指纹浏览器 API 不可用，请检查客户端是否已就绪' }),
        };
      } catch (err) {
        if (err instanceof YunLoginApiError && err.status === 401) {
          return {
            running: true,
            configured: true,
            available: false,
            message: 'API Token 不正确，请检查浏览器配置',
          };
        }
        this.logger.warn(`FPB isAvailable failed: ${err instanceof Error ? err.message : err}`);
        return {
          running: true,
          configured: true,
          available: false,
          message: err instanceof Error ? err.message : '无法探测指纹浏览器 API',
        };
      }
    } catch (err) {
      this.logger.warn(`FPB isRunning failed: ${err instanceof Error ? err.message : err}`);
      return {
        running: false,
        configured: true,
        available: null as boolean | null,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async startBrowser() {
    const cfg = this.getFpbConfig();
    const exePath = this.resolveFpbExePath(cfg.binPath);
    if (!exePath) badRequest('请先配置指纹浏览器 exe 路径');
    if (!existsSync(exePath)) badRequest('指纹浏览器 exe 不存在，请重新选择路径');
    const client = this.createFpbClient();
    await client.start();
    return this.getBrowserStatus();
  }

  async listProfiles() {
    const client = this.createFpbClient();
    // @woosau/fingerprint-browser-control YunLoginBrowser.listProfiles()
    // → YunLogin API: shopseriallist + shopdetaillist（id/name）
    // Name is live-only; SQLite bindings store profileId, not a name snapshot.
    const { profiles, total } = await client.listProfiles();
    const enriched = await Promise.all(
      profiles.map(async (p) => {
        let port: number | null = null;
        try {
          port = parseCdpPort(await client.getCdp(p.id));
        } catch (err) {
          this.logger.warn(`FPB getCdp(${p.id}) failed: ${err instanceof Error ? err.message : err}`);
        }
        return {
          id: p.id,
          name: p.name,
          remoteDebuggingPort: port,
          isOpen: port != null,
        };
      }),
    );
    return { total, profiles: enriched };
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
    // Only profileId is authoritative; profileName column kept nullable for legacy rows, not updated.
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
          profileName: null,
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
          profileName: null,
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

  /** 返回 getCdp 完整地址（如 http://127.0.0.1:9222）；必要时先 openProfile */
  private async ensureProfileCdp(profileId: string, opts?: { cancelKey?: string }): Promise<string> {
    const client = this.createFpbClient();
    const throwIfCancelled = () => {
      if (opts?.cancelKey && this.isOpencliCancelled(opts.cancelKey)) {
        badRequest('已取消');
      }
    };
    throwIfCancelled();
    let cdp = String((await client.getCdp(profileId)) || '').trim() || null;
    if (!cdp || parseCdpPort(cdp) == null) {
      throwIfCancelled();
      await client.openProfile(profileId);
      for (let i = 0; i < 20; i++) {
        throwIfCancelled();
        await new Promise((r) => setTimeout(r, 500));
        cdp = String((await client.getCdp(profileId)) || '').trim() || null;
        if (cdp && parseCdpPort(cdp) != null) break;
      }
    }
    throwIfCancelled();
    if (!cdp || parseCdpPort(cdp) == null) {
      badRequest('无法获取 profile 的 CDP 地址，请先打开窗口');
    }
    return cdp!;
  }

  async openWindow(groupId: string, platformRaw: string) {
    const platform = assertBrowserPlatform(platformRaw);
    const binding = this.requireBinding(groupId, platform);
    const homeUrl = PLATFORM_HOME_URL[platform];
    const client = this.createFpbClient();
    await client.openProfile(binding.profileId!);
    let cdp: string | null = null;
    for (let i = 0; i < 20; i++) {
      cdp = String((await client.getCdp(binding.profileId!)) || '').trim() || null;
      if (cdp && parseCdpPort(cdp) != null) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    const port = parseCdpPort(cdp);
    return {
      ok: true,
      profileId: binding.profileId,
      remoteDebuggingPort: port,
      isOpen: port != null,
      url: homeUrl,
    };
  }

  private async spawnOpencli(
    args: string[],
    opts?: {
      trackKey?: string;
      onStdoutChunk?: (chunk: string) => void;
      onStderrChunk?: (chunk: string) => void;
    },
  ): Promise<{ ok: boolean; cancelled: boolean; stdout: string; stderr: string; exitCode: number | null }> {
    const mainJs = resolveOpencliMain();
    const trackKey = opts?.trackKey;
    return new Promise((resolve) => {
      if (trackKey) {
        const prev = this.opencliProcs.get(trackKey);
        if (prev) this.killOpencliChild(prev);
        if (this.isOpencliCancelled(trackKey)) {
          resolve({ ok: false, cancelled: true, stdout: '', stderr: '已取消', exitCode: null });
          return;
        }
      }
      const child = spawn(process.execPath, [mainJs, ...args], {
        env: { ...process.env },
        windowsHide: true,
      });
      if (trackKey) this.opencliProcs.set(trackKey, child);
      let stdout = '';
      let stderr = '';
      child.stdout?.on('data', (d) => {
        const chunk = String(d);
        stdout += chunk;
        opts?.onStdoutChunk?.(chunk);
      });
      child.stderr?.on('data', (d) => {
        const chunk = String(d);
        stderr += chunk;
        opts?.onStderrChunk?.(chunk);
      });
      child.on('error', (err) => {
        if (trackKey && this.opencliProcs.get(trackKey) === child) this.opencliProcs.delete(trackKey);
        resolve({
          ok: false,
          cancelled: Boolean(trackKey && this.isOpencliCancelled(trackKey)),
          stdout,
          stderr: err.message,
          exitCode: null,
        });
      });
      child.on('close', (code) => {
        if (trackKey && this.opencliProcs.get(trackKey) === child) this.opencliProcs.delete(trackKey);
        const cancelled = Boolean(trackKey && this.isOpencliCancelled(trackKey));
        resolve({
          ok: code === 0 && !cancelled,
          cancelled,
          stdout,
          stderr,
          exitCode: code,
        });
      });
    });
  }

  /** 将 chunk 按行切分，保留不完整尾行；过滤 [verbose] */
  private makeLineSplitter(onLine: (line: string) => void): {
    feed: (chunk: string) => void;
    flush: () => void;
  } {
    let buf = '';
    const emit = (raw: string) => {
      const line = raw.trimEnd();
      if (!line) return;
      if (line.startsWith('[verbose]')) return;
      onLine(line);
    };
    return {
      feed: (chunk: string) => {
        buf += chunk;
        const parts = buf.split(/\r?\n/);
        buf = parts.pop() ?? '';
        for (const raw of parts) emit(raw);
      },
      flush: () => {
        if (!buf) return;
        emit(buf);
        buf = '';
      },
    };
  }

  /** Parse last JSON object from opencli stdout (whole blob or last JSONL line). */
  private parseOpencliStdoutJson(stdout: string): unknown | null {
    const text = String(stdout || '').trim();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i]!;
        if (!line.startsWith('{') && !line.startsWith('[')) continue;
        try {
          return JSON.parse(line);
        } catch {
          /* continue */
        }
      }
    }
    return null;
  }

  /**
   * opencli 2.x wraps payloads as `{ ok, data: {...} }`; 1.x was flat.
   * Unwrap so callers read identity/publish fields from the inner object.
   */
  private unwrapOpencliPayload(raw: unknown): Record<string, unknown> | null {
    const row = Array.isArray(raw) ? raw[0] : raw;
    if (!row || typeof row !== 'object') return null;
    const obj = row as Record<string, unknown>;
    if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
      const inner = obj.data as Record<string, unknown>;
      return { ...inner, ok: obj.ok ?? inner.ok };
    }
    return obj;
  }

  private parseOpencliPublishResult(stdout: string): {
    success: boolean;
    status?: string;
    url?: string | null;
    postId?: string | null;
    message?: string;
  } {
    const raw = this.parseOpencliStdoutJson(stdout);
    if (!raw) {
      return { success: false, message: String(stdout || '').trim().slice(0, 500) || 'opencli 无输出' };
    }
    const obj = this.unwrapOpencliPayload(raw);
    if (!obj) {
      return { success: false, message: '无法解析 opencli 发布结果' };
    }
    const status = String(obj.status || '').toLowerCase();
    const url = obj.url != null ? String(obj.url) : null;
    const postId =
      obj.post_id != null
        ? String(obj.post_id)
        : obj.postId != null
          ? String(obj.postId)
          : null;
    const success =
      status === 'published' ||
      status === 'success' ||
      status === 'ok' ||
      status === 'dry-run' ||
      status === 'dry_run' ||
      status === 'dryrun' ||
      Boolean(url && status !== 'failed' && status !== 'error') ||
      (obj.ok === true && status !== 'failed' && status !== 'error');
    return { success, status: status || undefined, url, postId };
  }

  /**
   * 浏览器发布：opencli --cdp-endpoint <cdp> <site> publish … -f json（不加 -v）
   */
  async publish(
    groupId: string,
    platformRaw: string,
    opts: {
      text: string;
      images?: string[];
      videos?: string[];
      onLine?: (line: string) => void;
      /** 调试模式：传 opencli --dry-run，不真实发帖 */
      dryRun?: boolean;
    },
  ): Promise<{
    ok: boolean;
    cancelled: boolean;
    dryRun?: boolean;
    url?: string | null;
    postId?: string | null;
    status?: string;
    error?: string;
    stdout: string;
    stderr: string;
  }> {
    const platform = assertBrowserPlatform(platformRaw);
    const binding = this.requireBinding(groupId, platform);
    const trackKey = this.opencliAuthKey(groupId, platform);
    this.opencliCancelKeys.delete(trackKey);
    const dryRun = Boolean(opts.dryRun);
    try {
      const cdp = await this.ensureProfileCdp(binding.profileId!, { cancelKey: trackKey });
      const site = mapPlatformToOpencli(platform);
      const args: string[] = ['--cdp-endpoint', cdp, site, 'publish'];
      const text = String(opts.text || '').trim();
      if (text) args.push(text);
      const images = (opts.images || []).map((p) => String(p || '').trim()).filter(Boolean);
      const videos = (opts.videos || []).map((p) => String(p || '').trim()).filter(Boolean);
      if (images.length) args.push('--images', images.join(','));
      if (videos.length) args.push('--videos', videos.join(','));
      if (dryRun) args.push('--dry-run');
      args.push('--format', 'json');

      const mainJs = resolveOpencliMain();
      const cmdLine = formatSpawnCommand(process.execPath, [mainJs, ...args]);
      // 发布审计日志首行：完整执行命令
      opts.onLine?.(`$ ${cmdLine}`);
      this.logger.log(`opencli publish ${platform}: ${cmdLine}`);
      if (dryRun) opts.onLine?.('[调试模式] 使用 dry-run，不会真实发帖');

      const onLine = opts.onLine;
      let stdoutSplitter: { feed: (c: string) => void; flush: () => void } | undefined;
      let stderrSplitter: { feed: (c: string) => void; flush: () => void } | undefined;
      if (onLine) {
        const emitProgress = (line: string) => {
          const t = line.trim();
          if (!t) return;
          if (t.startsWith('{') || t.startsWith('[')) return; // 终态 JSON 不进审计进度
          onLine(t);
        };
        stdoutSplitter = this.makeLineSplitter(emitProgress);
        stderrSplitter = this.makeLineSplitter(emitProgress);
      }

      const result = await this.spawnOpencli(args, {
        trackKey,
        onStdoutChunk: stdoutSplitter ? (c) => stdoutSplitter!.feed(c) : undefined,
        onStderrChunk: stderrSplitter ? (c) => stderrSplitter!.feed(c) : undefined,
      });
      stdoutSplitter?.flush();
      stderrSplitter?.flush();

      if (result.cancelled || this.isOpencliCancelled(trackKey)) {
        return {
          ok: false,
          cancelled: true,
          dryRun,
          error: '已取消',
          stdout: result.stdout,
          stderr: result.stderr,
        };
      }

      const parsed = this.parseOpencliPublishResult(result.stdout);
      // dry-run：解析成功，或进程 exit 0，均视为发布成功
      if (parsed.success || (dryRun && result.ok)) {
        return {
          ok: true,
          cancelled: false,
          dryRun,
          url: parsed.url,
          postId: parsed.postId,
          status: parsed.status || (dryRun ? 'dry-run' : undefined),
          stdout: result.stdout,
          stderr: result.stderr,
        };
      }
      const detail =
        result.stderr?.trim() ||
        parsed.message ||
        (result.ok ? '发布未成功' : `opencli publish 失败 (exit ${result.exitCode})`);
      return {
        ok: false,
        cancelled: false,
        dryRun,
        url: parsed.url,
        postId: parsed.postId,
        status: parsed.status,
        error: detail.slice(0, 800),
        stdout: result.stdout,
        stderr: result.stderr,
      };
    } finally {
      this.opencliCancelKeys.delete(trackKey);
      const child = this.opencliProcs.get(trackKey);
      if (child) this.opencliProcs.delete(trackKey);
    }
  }

  /** 取消进行中的 login/whoami（杀掉 opencli spawn；等待 CDP 时也会中断） */
  cancelOpencliAuth(groupId: string, platformRaw: string) {
    const platform = assertBrowserPlatform(platformRaw);
    const key = this.opencliAuthKey(groupId, platform);
    this.opencliCancelKeys.add(key);
    const child = this.opencliProcs.get(key);
    if (child) {
      this.killOpencliChild(child);
      this.opencliProcs.delete(key);
    }
    return { cancelled: true };
  }

  private parseOpencliIdentity(stdout: string): {
    connected: boolean;
    accountName: string | null;
    meta: Record<string, unknown>;
    message?: string;
  } {
    const text = String(stdout || '').trim();
    const raw = this.parseOpencliStdoutJson(text);
    if (!raw) {
      return { connected: false, accountName: null, meta: {}, message: text.slice(0, 500) || 'opencli 无输出' };
    }
    const obj = this.unwrapOpencliPayload(raw);
    if (!obj) {
      return { connected: false, accountName: null, meta: {}, message: '无法解析 opencli 结果' };
    }
    const loggedIn = obj.logged_in === true || obj.loggedIn === true || obj.ok === true;
    // Prefer handle fields over display `name` (name often scrapes UI chrome like「账号菜单」).
    const pick = (...keys: string[]) => {
      for (const key of keys) {
        const v = obj[key];
        if (v == null) continue;
        const s = String(v).trim();
        if (s) return s;
      }
      return null;
    };
    const accountName = pick(
      'username',
      'nickname',
      'screen_name',
      'vanity',
      'public_id',
      'name',
      'user_id',
      'id',
    );
    return {
      connected: Boolean(loggedIn || accountName),
      accountName,
      meta: obj,
    };
  }

  private async runOpencliAuth(groupId: string, platformRaw: string, action: 'login' | 'whoami') {
    const platform = assertBrowserPlatform(platformRaw);
    const binding = this.requireBinding(groupId, platform);
    const trackKey = this.opencliAuthKey(groupId, platform);
    this.opencliCancelKeys.delete(trackKey);
    try {
      const cdp = await this.ensureProfileCdp(binding.profileId!, { cancelKey: trackKey });
      const site = mapPlatformToOpencli(platform);
      // --cdp-endpoint 是 opencli 根级参数，必须放在 site/action 之前
      // 正确：opencli --cdp-endpoint <url> facebook login -f json
      // 错误：opencli facebook login --cdp-endpoint <url>（unknown option）
      const result = await this.spawnOpencli(
        ['--cdp-endpoint', cdp, site, action, '--format', 'json'],
        { trackKey },
      );
      if (result.cancelled || this.isOpencliCancelled(trackKey)) {
        badRequest('已取消');
      }
      const parsed = this.parseOpencliIdentity(result.stdout);
      if (!result.ok && !parsed.connected) {
        const detail = result.stderr || parsed.message || `opencli ${action} 失败`;
        badRequest(detail.slice(0, 800));
      }
      const now = nowIso();
      // Keep previous accountName if opencli says connected but returned no identity fields.
      const nextAccountName =
        parsed.accountName ||
        (parsed.connected ? binding.accountName || null : null);
      getDb()
        .update(schema.socialBrowserBinding)
        .set({
          connected: parsed.connected,
          accountName: nextAccountName,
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
        remoteDebuggingPort: parseCdpPort(cdp),
        identity: parsed,
      };
    } finally {
      this.opencliCancelKeys.delete(trackKey);
      const child = this.opencliProcs.get(trackKey);
      if (child) {
        this.opencliProcs.delete(trackKey);
      }
    }
  }

  login(groupId: string, platform: string) {
    return this.runOpencliAuth(groupId, platform, 'login');
  }

  whoami(groupId: string, platform: string) {
    return this.runOpencliAuth(groupId, platform, 'whoami');
  }
}
