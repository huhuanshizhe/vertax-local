import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../db/index.js';
import { nowIso } from '../common/json.js';
import { JobsService } from '../queue/jobs.service.js';
import { JOB_NAMES } from '../queue/queue.constants.js';
import * as radarRepo from '../radar/radar.repository.js';

const GROUP_META = {
  discovery: {
    flag: 'discovery_enabled',
    label: '获客自动发现',
    description: '定时/手动发现候选公司并写入候选池。关闭后仍可在工作台手动发起发现。',
    task_names: [JOB_NAMES.RADAR_DISCOVER],
    queues: ['default'],
  },
  discovery_info: {
    flag: 'discovery_info_enabled',
    label: '候选情报与外联补全',
    description: '候选 enrichment、联系人扫描、公司档案等后续情报任务。',
    task_names: [
      JOB_NAMES.RADAR_ENRICH,
      JOB_NAMES.OUTREACH_CONTACTS,
      JOB_NAMES.OUTREACH_DOSSIER,
    ],
    queues: ['default'],
  },
  kb: {
    flag: 'kb_enabled',
    label: '知识库解析',
    description: '资料上传后的解析、摘要与入库任务。',
    task_names: [JOB_NAMES.KB_PARSE, JOB_NAMES.KB_EVIDENCE],
    queues: ['default'],
  },
  growth: {
    flag: 'growth_enabled',
    label: '内容增长',
    description: '主题/规划/内容相关的后台生成任务。',
    task_names: [JOB_NAMES.GROWTH_SYNC_TOPICS],
    queues: ['default'],
  },
} as const;

@Injectable()
export class TaskSettingsService {
  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

  private ensureRow() {
    const db = getDb();
    let row = db.select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get();
    if (!row) {
      const now = nowIso();
      db.insert(schema.taskSettings)
        .values({
          id: 1,
          discoveryEnabled: false,
          discoveryInfoEnabled: false,
          kbEnabled: true,
          growthEnabled: true,
          socialAutoGenerateEnabled: true,
          socialAutoPublishEnabled: true,
          updatedAt: now,
        })
        .run();
      row = db.select().from(schema.taskSettings).where(eq(schema.taskSettings.id, 1)).get()!;
    }
    return row;
  }

  getPayload() {
    const settings = this.ensureRow();
    const db = getDb();
    const radar = db.select().from(schema.pyRadarDiscoverySettings).limit(1).get();
    const remaining = radar?.monthlyLeadsRemaining ?? -1;
    return {
      discovery_enabled: Boolean(settings.discoveryEnabled),
      discovery_info_enabled: Boolean(settings.discoveryInfoEnabled),
      kb_enabled: Boolean(settings.kbEnabled),
      growth_enabled: Boolean(settings.growthEnabled),
      social_auto_generate_enabled: settings.socialAutoGenerateEnabled !== false,
      social_auto_publish_enabled: settings.socialAutoPublishEnabled !== false,
      updated_at: settings.updatedAt,
      groups: [
        {
          key: 'discovery',
          ...GROUP_META.discovery,
          enabled: Boolean(settings.discoveryEnabled),
        },
        {
          key: 'discovery_info',
          ...GROUP_META.discovery_info,
          enabled: Boolean(settings.discoveryInfoEnabled),
        },
        {
          key: 'kb',
          ...GROUP_META.kb,
          enabled: Boolean(settings.kbEnabled),
        },
        {
          key: 'growth',
          ...GROUP_META.growth,
          enabled: Boolean(settings.growthEnabled),
        },
      ],
      monthly_leads_remaining: remaining,
      monthly_leads_unlimited: remaining === -1,
      monthly_leads_remaining_display: remaining === -1 ? null : remaining,
      discovery_interval_minutes: radar?.discoveryIntervalMinutes ?? 30,
      discovery_provider: radar?.discoveryProvider ?? 'local',
      discovery_providers: [
        {
          id: 'local',
          label: '本地调用 AI',
          description: '本机并发 Exa/Tavily 等渠道检索，再用 LLM 抽取公司入候选池。',
        },
        {
          id: 'online',
          label: '线上获客 API',
          description: '调用 aihuokeagent 公开扫描接口获取公司列表，规则映射后入候选池。',
        },
      ],
      leadgen_service_api_configured: Boolean(
        (process.env.LEADGEN_SERVICE_API_URL || '').trim(),
      ),
    };
  }

  patch(body: {
    discovery_enabled?: boolean;
    discovery_info_enabled?: boolean;
    kb_enabled?: boolean;
    growth_enabled?: boolean;
    social_auto_generate_enabled?: boolean;
    social_auto_publish_enabled?: boolean;
  }) {
    const row = this.ensureRow();
    const db = getDb();
    const previousDiscoveryEnabled = Boolean(row.discoveryEnabled);
    const next = {
      discoveryEnabled: body.discovery_enabled ?? row.discoveryEnabled,
      discoveryInfoEnabled: body.discovery_info_enabled ?? row.discoveryInfoEnabled,
      kbEnabled: body.kb_enabled ?? row.kbEnabled,
      growthEnabled: body.growth_enabled ?? row.growthEnabled,
      socialAutoGenerateEnabled:
        body.social_auto_generate_enabled !== undefined
          ? Boolean(body.social_auto_generate_enabled)
          : row.socialAutoGenerateEnabled !== false,
      socialAutoPublishEnabled:
        body.social_auto_publish_enabled !== undefined
          ? Boolean(body.social_auto_publish_enabled)
          : row.socialAutoPublishEnabled !== false,
      updatedAt: nowIso(),
    };
    db.update(schema.taskSettings).set(next).where(eq(schema.taskSettings.id, 1)).run();
    if (body.discovery_enabled !== undefined) {
      radarRepo.syncDiscoveryNextRunAfterFlagChange(
        previousDiscoveryEnabled,
        Boolean(next.discoveryEnabled),
      );
    }
    return this.getPayload();
  }

  async purge(group: string) {
    const g = (group || '').trim();
    if (!['discovery', 'discovery_info', 'kb', 'growth', 'all'].includes(g)) {
      throw new BadRequestException(`unknown group: ${g}`);
    }
    // Single job queue: drain all for `all`, otherwise drain (job-name filter not native)
    if (g === 'all') {
      await this.jobs.obliterate();
    } else {
      await this.jobs.drain();
    }
    return { ok: true, group: g };
  }

  setMonthlyLeadsRemaining(value: number | string | null) {
    const db = getDb();
    let row = db.select().from(schema.pyRadarDiscoverySettings).limit(1).get();
    if (!row) throw new BadRequestException('radar settings missing');
    let n: number;
    if (value === null || value === '' || value === undefined) n = -1;
    else n = Number(value);
    if (!Number.isFinite(n)) throw new BadRequestException('invalid monthly_leads_remaining');
    db.update(schema.pyRadarDiscoverySettings)
      .set({ monthlyLeadsRemaining: Math.trunc(n), updatedAt: nowIso() })
      .where(eq(schema.pyRadarDiscoverySettings.id, row.id))
      .run();
    return this.getPayload();
  }

  setDiscoveryInterval(minutes: number | string) {
    const n = Number(minutes);
    if (!Number.isFinite(n) || n < 1) throw new BadRequestException('invalid discovery_interval_minutes');
    radarRepo.patchDiscoverySettings('default', { intervalMinutes: Math.trunc(n) });
    return this.getPayload();
  }

  setDiscoveryProvider(provider: string) {
    const p = (provider || '').trim();
    if (!['local', 'online'].includes(p)) throw new BadRequestException('invalid discovery_provider');
    const db = getDb();
    const row = db.select().from(schema.pyRadarDiscoverySettings).limit(1).get();
    if (!row) throw new BadRequestException('radar settings missing');
    db.update(schema.pyRadarDiscoverySettings)
      .set({ discoveryProvider: p, updatedAt: nowIso() })
      .where(eq(schema.pyRadarDiscoverySettings.id, row.id))
      .run();
    return this.getPayload();
  }
}
