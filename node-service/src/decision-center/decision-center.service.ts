import { Injectable } from '@nestjs/common';
import { getSqlite } from '../db/index.js';
import { nowIso, parseJson } from '../common/json.js';

type Tone = 'accent' | 'success' | 'warning' | 'neutral';
type Priority = 'P0' | 'P1' | 'P2';

type ProfileContent = {
  companyName?: string | null;
  companyIntro?: string | null;
  coreProducts?: unknown[];
  techAdvantages?: unknown[];
  scenarios?: unknown[];
  differentiators?: unknown[];
  targetIndustries?: unknown[];
  targetRegions?: unknown[];
  buyerPersonas?: unknown[];
  painPoints?: unknown[];
  buyingTriggers?: unknown[];
};

type DashboardStats = {
  knowledgeCompleteness: number;
  totalLeads: number;
  highIntentLeads: number;
  totalContents: number;
  pendingContents: number;
  growthDraft: number;
  growthReady: number;
  pendingTasks: number;
  blockedTasks: number;
  socialConnectedCount: number;
  failedPosts: number;
  scheduledSoon: number;
  pendingReviewCandidates: number;
  qualifiedUnimported: number;
  plansInReview: number;
  profileExists: boolean;
};

type TenantInfo = {
  companyName: string | null;
  socialConnectedCount: number;
  isPublishingSetupPending: boolean;
  workspaceName: string;
};

type Action = {
  id: string;
  priority: Priority;
  module: string;
  title: string;
  description: string;
  action: string;
  actionLink: string;
};

type RawStats = {
  profile_content: ProfileContent | null;
  profile_exists: boolean;
  growth_draft: number;
  growth_ready: number;
  total_contents: number;
  pending_contents: number;
  social_connected_count: number;
  high_intent_leads: number;
  pending_review_candidates: number;
  qualified_unimported: number;
  plans_in_review: number;
  total_leads: number;
  failed_posts: number;
  scheduled_soon: number;
};

function safeCount(sql: string, params: unknown[] = []): number {
  try {
    const sqlite = getSqlite();
    const row = sqlite.prepare(sql).get(...params) as { c?: number } | undefined;
    return Number(row?.c || 0);
  } catch {
    return 0;
  }
}

function hasProfileContent(content: ProfileContent | null): boolean {
  if (!content) return false;
  return Boolean(
    content.companyName ||
      content.companyIntro ||
      (content.coreProducts && content.coreProducts.length > 0) ||
      (content.techAdvantages && content.techAdvantages.length > 0) ||
      (content.scenarios && content.scenarios.length > 0) ||
      (content.differentiators && content.differentiators.length > 0),
  );
}

function loadProfileContent(): { content: ProfileContent | null; exists: boolean } {
  try {
    const sqlite = getSqlite();
    const row = sqlite
      .prepare(`SELECT * FROM company_profile WHERE profile_key = ? LIMIT 1`)
      .get('default') as Record<string, unknown> | undefined;
    if (!row) return { content: null, exists: false };
    const content: ProfileContent = {
      companyName: typeof row.company_name === 'string' ? row.company_name : '',
      companyIntro: typeof row.company_intro === 'string' ? row.company_intro : '',
      coreProducts: parseJson(row.core_products, []),
      techAdvantages: parseJson(row.tech_advantages, []),
      scenarios: parseJson(row.scenarios, []),
      differentiators: parseJson(row.differentiators, []),
      targetIndustries: parseJson(row.target_industries, []),
      targetRegions: parseJson(row.target_regions, []),
      buyerPersonas: parseJson(row.buyer_personas, []),
      painPoints: parseJson(row.pain_points, []),
      buyingTriggers: parseJson(row.buying_triggers, []),
    };
    return { content, exists: hasProfileContent(content) };
  } catch {
    return { content: null, exists: false };
  }
}

/** Python `repository.gather_raw_stats` */
function gatherRawStats(): RawStats {
  const { content, exists } = loadProfileContent();
  const growthDraft = safeCount(
    `SELECT COUNT(*) AS c FROM growth_contents WHERE deleted_at IS NULL AND status = 'draft'`,
  );
  const growthReady = safeCount(
    `SELECT COUNT(*) AS c FROM growth_contents WHERE deleted_at IS NULL AND status = 'ready'`,
  );
  const totalContents = safeCount(`SELECT COUNT(*) AS c FROM growth_contents WHERE deleted_at IS NULL`);
  const socialConnected = safeCount(`SELECT COUNT(*) AS c FROM "SocialAccount" WHERE "isActive" = 1`);
  // Python: effective tier A + status in (candidate, pending_review)
  const highIntent = safeCount(
    `SELECT COUNT(*) AS c FROM py_radar_candidates
     WHERE UPPER(COALESCE(tier, '')) = 'A'
       AND status IN ('candidate', 'pending_review')`,
  );
  const pendingReview = safeCount(
    `SELECT COUNT(*) AS c FROM py_radar_candidates WHERE status = 'pending_review'`,
  );
  // Python: status=candidate, imported_at IS NULL, effective tier in A/B
  const qualifiedUnimported = safeCount(
    `SELECT COUNT(*) AS c FROM py_radar_candidates
     WHERE status = 'candidate'
       AND imported_at IS NULL
       AND UPPER(COALESCE(tier, '')) IN ('A', 'B')`,
  );
  const plansInReview = safeCount(
    `SELECT COUNT(*) AS c FROM content_plans
     WHERE deleted_at IS NULL AND status IN ('draft', 'in_progress')`,
  );
  const totalLeads = safeCount(`SELECT COUNT(*) AS c FROM "ProspectCompany"`);

  return {
    profile_content: content,
    profile_exists: exists,
    growth_draft: growthDraft,
    growth_ready: growthReady,
    total_contents: totalContents,
    pending_contents: growthDraft + growthReady,
    social_connected_count: socialConnected,
    high_intent_leads: highIntent,
    pending_review_candidates: pendingReview,
    qualified_unimported: qualifiedUnimported,
    plans_in_review: plansInReview,
    total_leads: totalLeads,
    failed_posts: 0,
    scheduled_soon: 0,
  };
}

function countScore(count: number, target: number, weight: number): number {
  if (target <= 0) return 0;
  return (Math.min(count, target) / target) * weight;
}

/** Python `rules.calculate_profile_completeness` */
function calculateProfileCompleteness(profile: ProfileContent | null): number {
  if (!profile) return 0;
  let score = 0;
  score += profile.companyName ? 10 : 0;
  score += profile.companyIntro ? 15 : 0;
  score += countScore((profile.coreProducts || []).length, 3, 15);
  score += countScore((profile.techAdvantages || []).length, 3, 12);
  score += countScore((profile.scenarios || []).length, 3, 10);
  score += countScore((profile.differentiators || []).length, 3, 10);
  score += countScore((profile.targetIndustries || []).length, 3, 8);
  score += countScore((profile.targetRegions || []).length, 2, 5);
  score += countScore((profile.buyerPersonas || []).length, 2, 8);
  score += countScore((profile.painPoints || []).length, 3, 9);
  score += countScore((profile.buyingTriggers || []).length, 3, 8);
  return Math.min(Math.round(score), 100);
}

/** Python `rules.build_dashboard_stats` */
function buildDashboardStats(raw: RawStats): DashboardStats {
  const knowledgeCompleteness = calculateProfileCompleteness(raw.profile_content);
  const highIntent = raw.high_intent_leads;
  const pendingContents = raw.pending_contents;
  const socialConnected = raw.social_connected_count;
  const failedPosts = raw.failed_posts;
  const pendingReview = raw.pending_review_candidates;
  const plansInReview = raw.plans_in_review;

  let pendingTasks = 0;
  let blockedTasks = 0;

  if (!raw.profile_exists) {
    pendingTasks += 1;
    blockedTasks += 1;
  } else if (knowledgeCompleteness < 50) {
    pendingTasks += 1;
  }
  if (highIntent > 0) pendingTasks += 1;
  if (pendingContents > 0) pendingTasks += 1;
  if (pendingReview > 0) pendingTasks += 1;
  if (plansInReview > 0) pendingTasks += 1;
  if (socialConnected === 0) {
    pendingTasks += 1;
    blockedTasks += 1;
  }
  if (failedPosts > 0) {
    pendingTasks += 1;
    blockedTasks += 1;
  }

  return {
    knowledgeCompleteness,
    totalLeads: raw.total_leads,
    highIntentLeads: highIntent,
    totalContents: raw.total_contents,
    pendingContents,
    growthDraft: raw.growth_draft,
    growthReady: raw.growth_ready,
    pendingTasks,
    blockedTasks,
    socialConnectedCount: socialConnected,
    failedPosts,
    scheduledSoon: raw.scheduled_soon,
    pendingReviewCandidates: pendingReview,
    qualifiedUnimported: raw.qualified_unimported,
    plansInReview,
    profileExists: raw.profile_exists,
  };
}

function buildTenantInfo(stats: DashboardStats, profileContent: ProfileContent | null): TenantInfo {
  let companyName: string | null = null;
  if (profileContent && typeof profileContent.companyName === 'string' && profileContent.companyName.trim()) {
    companyName = profileContent.companyName.trim();
  }
  const socialCount = stats.socialConnectedCount;
  return {
    companyName,
    socialConnectedCount: socialCount,
    isPublishingSetupPending: socialCount === 0,
    workspaceName: companyName || 'VertaX 决策中心',
  };
}

export function buildPendingActions(stats: DashboardStats): Action[] {
  const actions: Action[] = [];

  if (stats.failedPosts > 0) {
    actions.push({
      id: 'social-failed',
      priority: 'P0',
      module: '社媒营销',
      title: `${stats.failedPosts} 条内容发布失败`,
      description: '发布失败会阻断外部触达节奏，建议尽快处理并重试。',
      action: '重新发布',
      actionLink: '/customer/social',
    });
  }
  if (!stats.profileExists) {
    actions.push({
      id: 'knowledge-profile',
      priority: 'P1',
      module: '知识中心',
      title: '创建企业能力画像',
      description: '企业档案是出海表达与 AI 判断的基础，需要优先补齐。',
      action: '立即创建',
      actionLink: '/customer/knowledge/company',
    });
  }
  if (stats.socialConnectedCount === 0) {
    actions.push({
      id: 'social-accounts',
      priority: 'P1',
      module: '社媒营销',
      title: '社媒账号未授权',
      description: '先打通一个可持续的外部触达通路，再放大内容成果。',
      action: '授权接入',
      actionLink: '/customer/social/accounts',
    });
  }
  if (stats.highIntentLeads > 0) {
    actions.push({
      id: 'leads-follow',
      priority: 'P1',
      module: '获客雷达',
      title: `${stats.highIntentLeads} 条 Tier A 高意向候选待跟进`,
      description: '已有较强需求信号，建议进入筛选和触达节奏。',
      action: '查看候选',
      actionLink: '/customer/radar/candidates?tier=A',
    });
  }
  if (stats.qualifiedUnimported > 0) {
    actions.push({
      id: 'radar-qualified',
      priority: 'P1',
      module: '外联推进',
      title: `${stats.qualifiedUnimported} 个 Tier A/B 候选待导入外联`,
      description: '候选已具备外联价值，导入后可继续联系人搜索与背调。',
      action: '去外联',
      actionLink: '/customer/radar/prospects',
    });
  }
  if (stats.pendingReviewCandidates > 0) {
    actions.push({
      id: 'radar-review',
      priority: 'P1',
      module: '获客雷达',
      title: `${stats.pendingReviewCandidates} 个候选待审查`,
      description: '待审查候选会阻塞后续外联推进，建议尽快完成分级判断。',
      action: '去审查',
      actionLink: '/customer/radar/candidates?status=pending_review',
    });
  }
  if (stats.growthDraft > 0) {
    actions.push({
      id: 'content-draft',
      priority: 'P2',
      module: '增长系统',
      title: `${stats.growthDraft} 篇内容草稿待完善`,
      description: '草稿内容尚未进入发布链路，可优先补齐并提交就绪。',
      action: '去编辑',
      actionLink: '/customer/growth/contents?status=draft',
    });
  }
  if (stats.growthReady > 0) {
    actions.push({
      id: 'content-ready',
      priority: 'P2',
      module: '增长系统',
      title: `${stats.growthReady} 篇内容待发布`,
      description: '内容已就绪，可安排发布或进入社媒排期。',
      action: '去发布',
      actionLink: '/customer/growth/contents?status=ready',
    });
  }
  if (stats.plansInReview > 0) {
    actions.push({
      id: 'plans-review',
      priority: 'P2',
      module: '增长系统',
      title: `${stats.plansInReview} 项内容规划待审查`,
      description: '规划确认后内容生成会更聚焦，建议尽快完成审查。',
      action: '去审查',
      actionLink: '/customer/growth/plans',
    });
  }
  if (stats.scheduledSoon > 0) {
    actions.push({
      id: 'social-scheduled',
      priority: 'P2',
      module: '社媒营销',
      title: `${stats.scheduledSoon} 条帖子将在 24 小时内发布`,
      description: '请确认排期内容与账号状态，避免定时发布失败。',
      action: '查看计划',
      actionLink: '/customer/social',
    });
  }

  return actions.slice(0, 6);
}

export function buildJourneyStage(stats: DashboardStats, tenantInfo: TenantInfo, actions: Action[]) {
  const knowledge = stats.knowledgeCompleteness;
  const highIntent = stats.highIntentLeads;

  if (tenantInfo.isPublishingSetupPending) {
    return {
      label: '出海启动期',
      status: '基础通路待打通',
      detail: '外部触达通路尚未建立，建议先完成社媒授权，再推进内容与商机动作。',
      tone: 'warning' as Tone,
    };
  }
  if (knowledge < 60) {
    return {
      label: '市场认知建设期',
      status: '市场表达待加强',
      detail: '企业表达基础仍需补强，优先完善档案、证据与内容方向。',
      tone: 'accent' as Tone,
    };
  }
  if (highIntent > 0 || actions.length > 0) {
    return {
      label: '商机推进期',
      status: '需要聚焦跟进',
      detail: '高意向信号或待决事项已浮现，当前重点是加快判断、触达与审批闭环。',
      tone: 'warning' as Tone,
    };
  }
  return {
    label: '增长资产建设期',
    status: '系统稳定运行',
    detail: '基础模块运转正常，可继续积累内容资产并扩大有效触达。',
    tone: 'success' as Tone,
  };
}

function buildCapabilityRows(stats: DashboardStats) {
  const knowledge = stats.knowledgeCompleteness;
  const totalContents = stats.totalContents;
  const pendingContents = stats.pendingContents;
  const socialCount = stats.socialConnectedCount;
  const highIntent = stats.highIntentLeads;

  return [
    {
      label: '市场表达基础',
      value: `${knowledge}%`,
      detail:
        knowledge >= 60
          ? '对外表达已有稳定底座，可继续增强案例与行业场景。'
          : '需要继续明确价值、场景和客户方向。',
      status: (knowledge >= 60 ? 'success' : 'accent') as Tone,
    },
    {
      label: '市场声量成果',
      value: `${totalContents} 篇`,
      detail:
        pendingContents > 0
          ? `仍有 ${pendingContents} 项内容待推进到最终发布。`
          : '当前表达节奏平稳。',
      status: (pendingContents > 0 ? 'warning' : 'success') as Tone,
    },
    {
      label: '主动触达通路',
      value: `${socialCount} 个`,
      detail: socialCount > 0 ? '外部触达已经可以开始推进。' : '先打通一个可持续触达渠道。',
      status: (socialCount > 0 ? 'success' : 'warning') as Tone,
    },
    {
      label: '商机推进',
      value: `${highIntent} 条`,
      detail: highIntent > 0 ? '已有高意向候选，建议进入跟进节奏。' : '继续寻找更明确的需求信号。',
      status: (highIntent > 0 ? 'warning' : 'neutral') as Tone,
    },
  ];
}

export function buildMetrics(stats: DashboardStats, actions: Action[]) {
  const knowledge = stats.knowledgeCompleteness;
  const highIntent = stats.highIntentLeads;
  const pendingContents = stats.pendingContents;
  const actionCount = actions.length;

  return [
    {
      label: '出海准备度',
      value: `${knowledge}%`,
      detail: knowledge >= 60 ? '基础表达与知识结构已较稳定' : '需要继续完善表达基础',
      href: '/customer/knowledge/company',
      tone: 'accent' as Tone,
    },
    {
      label: '高意向线索',
      value: `${highIntent} 条`,
      detail: highIntent > 0 ? '建议优先安排跟进节奏' : '当前没有高优候选',
      href: '/customer/radar/candidates?tier=A',
      tone: 'success' as Tone,
    },
    {
      label: '待推进表达',
      value: `${pendingContents} 篇`,
      detail: pendingContents > 0 ? '还有市场表达未进入发布' : '内容节奏较为平稳',
      href: '/customer/growth/contents',
      tone: 'warning' as Tone,
    },
    {
      label: '待决事项',
      value: `${actionCount} 项`,
      detail: actionCount > 0 ? '需要你明确方向或审批' : '当前没有待拍板事项',
      href: '/customer/home',
      tone: 'neutral' as Tone,
    },
  ];
}

function buildSystemRows(stats: DashboardStats, tenantInfo: TenantInfo) {
  const knowledge = stats.knowledgeCompleteness;
  const highIntent = stats.highIntentLeads;
  const pendingContents = stats.pendingContents;
  const publishingPending = tenantInfo.isPublishingSetupPending;

  return [
    {
      label: '发布准备',
      value: publishingPending ? '待完成' : '已就绪',
      status: (publishingPending ? 'warning' : 'success') as Tone,
      href: '/customer/social/accounts',
    },
    {
      label: '表达基础',
      value: `${knowledge}%`,
      status: (knowledge >= 60 ? 'success' : 'accent') as Tone,
      href: '/customer/knowledge/company',
    },
    {
      label: '线索跟进',
      value: `${highIntent} 条高意向`,
      status: (highIntent > 0 ? 'warning' : 'success') as Tone,
      href: '/customer/radar/candidates?tier=A',
    },
    {
      label: '市场表达',
      value: `${pendingContents} 篇待发布`,
      status: (pendingContents > 0 ? 'accent' : 'success') as Tone,
      href: '/customer/growth/contents',
    },
  ];
}

function buildWorkbenchRows(stats: DashboardStats, tenantInfo: TenantInfo, actions: Action[]) {
  const pendingTasks = stats.pendingTasks;
  const blockedTasks = stats.blockedTasks;
  const totalContents = stats.totalContents;
  const taskValue = pendingTasks + blockedTasks;

  return [
    {
      label: '待拍板事项',
      value: `${actions.length} 项`,
      status: (actions.length ? 'warning' : 'success') as Tone,
      href: '/customer/home',
    },
    {
      label: '内容库存',
      value: `${totalContents} 篇`,
      status: 'accent' as Tone,
      href: '/customer/growth/contents',
    },
    {
      label: '待处理任务',
      value: `${taskValue} 项`,
      status: (blockedTasks > 0 ? 'warning' : pendingTasks > 0 ? 'accent' : 'success') as Tone,
      href: '/customer/radar',
    },
    {
      label: '当前工作区',
      value: String(tenantInfo.workspaceName || 'VertaX 决策中心'),
      status: 'neutral' as Tone,
      href: '/customer/home',
    },
  ];
}

export function buildRulesBriefing(stats: DashboardStats, tenantInfo: TenantInfo, actions: Action[]) {
  const highlights: string[] = [];
  const recommendations: string[] = [];
  const companyName = tenantInfo.companyName || '企业';

  if (stats.profileExists) {
    highlights.push('企业能力画像已建立，可支撑对外表达与 AI 判断。');
  }
  if (stats.totalContents > 0) {
    highlights.push(`已有 ${stats.totalContents} 篇增长内容资产，可继续转化为触达动作。`);
  }
  if (stats.highIntentLeads > 0) {
    highlights.push(`当前识别到 ${stats.highIntentLeads} 条 Tier A 高意向候选，可进入跟进节奏。`);
  }
  if (stats.totalLeads > 0) {
    highlights.push(`外联库已有 ${stats.totalLeads} 家商机公司，可继续推进触达。`);
  }
  if (!highlights.length) {
    highlights.push('出海系统已就绪，可从企业档案与内容规划开始积累资产。');
  }

  if (tenantInfo.isPublishingSetupPending) {
    recommendations.push('先打通一个外部触达通路，让内容成果能够持续对外曝光。');
  } else if (actions.length) {
    recommendations.push('把待拍板事项压缩到最少，优先处理 P0/P1 动作。');
  } else {
    recommendations.push('保持市场表达和商机跟进并行推进，避免只做汇报不做动作。');
  }

  if (stats.plansInReview > 0) {
    recommendations.push(`有 ${stats.plansInReview} 项内容规划待审查，建议尽快确认方向。`);
  }
  recommendations.push('让 AI 助理直接给出下一步动作，再把事项推进到对应模块执行。');

  const summary = stats.profileExists
    ? `${companyName} 的出海推进主线已整理完成，当前优先减少阻塞、放大有效动作。`
    : '系统初始化中，建议先完善企业画像与知识基础。';

  return {
    summary,
    highlights: highlights.slice(0, 3),
    recommendations: recommendations.slice(0, 3),
    mode: 'rules' as const,
  };
}

/**
 * Decision center — port of Python decision_center service/rules/repository.
 * Endpoints: GET /api/decision-center/core, GET /api/decision-center/briefing?mode=rules|ai
 */
@Injectable()
export class DecisionCenterService {
  getCore() {
    const raw = gatherRawStats();
    const stats = buildDashboardStats(raw);
    const tenantInfo = buildTenantInfo(stats, raw.profile_content);
    const actions = buildPendingActions(stats);
    const stage = buildJourneyStage(stats, tenantInfo, actions);
    const capabilityRows = buildCapabilityRows(stats);
    const metrics = buildMetrics(stats, actions);
    const systemRows = buildSystemRows(stats, tenantInfo);
    const workbenchRows = buildWorkbenchRows(stats, tenantInfo, actions);
    const rulesBriefing = buildRulesBriefing(stats, tenantInfo, actions);

    return {
      stats,
      tenantInfo,
      actions,
      stage,
      capabilityRows,
      metrics,
      systemRows,
      workbenchRows,
      rulesBriefing,
      generatedAt: nowIso(),
    };
  }

  getBriefing(mode: string) {
    const core = this.getCore();
    // AI briefing: Nest 暂无 chat_with_llm，与 Python 失败路径一致回退 rules
    const briefing =
      mode === 'ai'
        ? { ...core.rulesBriefing, mode: 'rules' as const }
        : { ...core.rulesBriefing, mode: 'rules' as const };

    return {
      briefing,
      generatedAt: nowIso(),
    };
  }
}
