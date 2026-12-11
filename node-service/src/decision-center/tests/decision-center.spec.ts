import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DecisionCenterService, buildMetrics, buildPendingActions, buildRulesBriefing, buildJourneyStage } from '../decision-center.service.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from '../../common/testing/index.js';

describe('DecisionCenterService getCore / getBriefing', () => {
  let tmp: TempDbHandle;
  let svc: DecisionCenterService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-dc-');
    seedTaskSettings({});
    svc = new DecisionCenterService();
  });
  afterEach(() => cleanupTempDb(tmp));

  it('getCore 返回完整仪表盘结构，stats 各字段为数字', () => {
    const core = svc.getCore();
    expect(core).toHaveProperty('stats');
    expect(core).toHaveProperty('tenantInfo');
    expect(core).toHaveProperty('actions');
    expect(core).toHaveProperty('stage');
    expect(core).toHaveProperty('capabilityRows');
    expect(core).toHaveProperty('metrics');
    expect(core).toHaveProperty('systemRows');
    expect(core).toHaveProperty('workbenchRows');
    expect(core).toHaveProperty('rulesBriefing');
    expect(core.generatedAt).toBeTruthy();

    const s = core.stats;
    for (const key of [
      'knowledgeCompleteness', 'totalLeads', 'highIntentLeads', 'totalContents',
      'pendingContents', 'growthDraft', 'growthReady', 'pendingTasks', 'blockedTasks',
      'socialConnectedCount', 'failedPosts', 'scheduledSoon', 'pendingReviewCandidates',
      'qualifiedUnimported', 'plansInReview',
    ]) {
      expect(typeof s[key as keyof typeof s]).toBe('number');
    }
    expect(typeof s.profileExists).toBe('boolean');
  });

  it('getBriefing：ai 与 rules 模式都回退为 rules 简报', () => {
    const ai = svc.getBriefing('ai');
    const rules = svc.getBriefing('rules');
    expect(ai.briefing.mode).toBe('rules');
    expect(rules.briefing.mode).toBe('rules');
    expect(ai.generatedAt).toBeTruthy();
  });
});

describe('buildPendingActions / buildJourneyStage 纯逻辑分支', () => {
  const baseStats = {
    knowledgeCompleteness: 0,
    totalLeads: 0,
    highIntentLeads: 0,
    totalContents: 0,
    pendingContents: 0,
    growthDraft: 0,
    growthReady: 0,
    pendingTasks: 0,
    blockedTasks: 0,
    socialConnectedCount: 0,
    failedPosts: 0,
    scheduledSoon: 0,
    pendingReviewCandidates: 0,
    qualifiedUnimported: 0,
    plansInReview: 0,
    profileExists: false,
  };
  const baseTenant = {
    companyName: null,
    socialConnectedCount: 0,
    isPublishingSetupPending: false,
    workspaceName: 'ws',
  };

  it('buildPendingActions：画像已建且账号已授权、无其他信号时无待办', () => {
    expect(
      buildPendingActions({ ...baseStats, profileExists: true, socialConnectedCount: 1 }),
    ).toEqual([]);
  });

  it('buildPendingActions：按条件推送对应待办并截断到 6 条', () => {
    const actions = buildPendingActions({
      ...baseStats,
      failedPosts: 3,
      profileExists: false,
      socialConnectedCount: 0,
      highIntentLeads: 2,
      qualifiedUnimported: 1,
      pendingReviewCandidates: 4,
      growthDraft: 2,
      growthReady: 1,
      plansInReview: 1,
      scheduledSoon: 1,
    });
    const ids = actions.map((a) => a.id);
    expect(ids).toContain('social-failed');
    expect(ids).toContain('knowledge-profile');
    expect(ids).toContain('social-accounts');
    expect(ids).toContain('leads-follow');
    expect(actions.length).toBeLessThanOrEqual(6);
  });

  it('buildJourneyStage：待打通通路 → 出海启动期', () => {
    const s = buildJourneyStage(baseStats, { ...baseTenant, isPublishingSetupPending: true }, []);
    expect(s.label).toBe('出海启动期');
    expect(s.tone).toBe('warning');
  });

  it('buildJourneyStage：认知不足 → 市场认知建设期', () => {
    const s = buildJourneyStage({ ...baseStats, knowledgeCompleteness: 40 }, baseTenant, []);
    expect(s.label).toBe('市场认知建设期');
  });

  it('buildJourneyStage：高意向或有待办 → 商机推进期', () => {
    const s = buildJourneyStage({ ...baseStats, knowledgeCompleteness: 80, highIntentLeads: 1 }, baseTenant, []);
    expect(s.label).toBe('商机推进期');
  });

  it('buildJourneyStage：稳定运行 → 增长资产建设期', () => {
    const s = buildJourneyStage({ ...baseStats, knowledgeCompleteness: 80 }, baseTenant, []);
    expect(s.label).toBe('增长资产建设期');
    expect(s.tone).toBe('success');
  });
});

describe('buildMetrics / buildRulesBriefing 纯逻辑', () => {
  const stats = {
    knowledgeCompleteness: 75,
    highIntentLeads: 3,
    pendingContents: 2,
    totalContents: 5,
    totalLeads: 10,
    plansInReview: 1,
    profileExists: true,
  };
  const tenant = { companyName: 'Acme', isPublishingSetupPending: false, socialConnectedCount: 1, workspaceName: 'ws' };

  it('buildMetrics：按阈值生成四条指标文案', () => {
    const m = buildMetrics(stats as never, [{ id: 'a' } as never]);
    expect(m).toHaveLength(4);
    const byLabel = Object.fromEntries(m.map((x) => [x.label, x]));
    expect(byLabel['出海准备度'].value).toBe('75%');
    expect(byLabel['出海准备度'].detail).toContain('较稳定');
    expect(byLabel['高意向线索'].value).toBe('3 条');
    expect(byLabel['待推进表达'].value).toBe('2 篇');
    expect(byLabel['待决事项'].value).toBe('1 项');
  });

  it('buildMetrics：零值走兜底文案', () => {
    const m = buildMetrics({ knowledgeCompleteness: 10, highIntentLeads: 0, pendingContents: 0 } as never, []);
    const byLabel = Object.fromEntries(m.map((x) => [x.label, x]));
    expect(byLabel['高意向线索'].detail).toContain('没有高优');
    expect(byLabel['待推进表达'].detail).toContain('平稳');
    expect(byLabel['待决事项'].detail).toContain('没有待拍板');
  });

  it('buildRulesBriefing：画像已建 → highlights 非空、summary 含企业名', () => {
    const b = buildRulesBriefing(stats as never, tenant as never, [{ id: 'a' } as never]);
    expect(b.mode).toBe('rules');
    expect(b.summary).toContain('Acme');
    expect(b.highlights.length).toBeGreaterThan(0);
    expect(b.recommendations.length).toBeGreaterThan(0);
  });

  it('buildRulesBriefing：无画像无资产 → 兜底 highlights 与初始化 summary', () => {
    const b = buildRulesBriefing(
      { profileExists: false, totalContents: 0, highIntentLeads: 0, totalLeads: 0, plansInReview: 0 } as never,
      { companyName: null, isPublishingSetupPending: false } as never,
      [],
    );
    expect(b.summary).toContain('系统初始化');
    expect(b.highlights[0]).toContain('已就绪');
  });

  it('buildRulesBriefing：通路未打通 → 推荐先打通触达通路', () => {
    const b = buildRulesBriefing(
      { profileExists: true, totalContents: 0, highIntentLeads: 0, totalLeads: 0, plansInReview: 0 } as never,
      { companyName: 'X', isPublishingSetupPending: true } as never,
      [],
    );
    expect(b.recommendations[0]).toContain('打通一个外部触达通路');
  });
});
