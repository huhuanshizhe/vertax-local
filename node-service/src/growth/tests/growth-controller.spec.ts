import { describe, expect, it, vi } from 'vitest';
import { GrowthController } from '../growth.controller.js';

/**
 * GrowthController 路由层单元测试：直接实例化，mock GrowthService。
 * 只测 query 归一（limit 转 Number、plan_id 映射）、syncStream 转发与 CRUD 透传；
 * 不起 Nest、不连 DB、不发外网。
 */
describe('GrowthController 路由层', () => {
  function build() {
    const service = {
      getTopics: vi.fn(() => 'topics'),
      getSyncStatus: vi.fn(() => 'sync-status'),
      streamSyncStatus: vi.fn(),
      saveTopics: vi.fn(() => 'saved'),
      syncFromKnowledge: vi.fn(async () => 'synced'),
      listPlans: vi.fn(async () => []),
      createPlan: vi.fn(async () => 'created'),
      getPlan: vi.fn(async () => 'plan'),
      patchPlan: vi.fn(async () => 'patched'),
      generatePlan: vi.fn(async () => 'gen'),
      planFromPersona: vi.fn(async () => 'persona-plan'),
      deletePlan: vi.fn(async () => 'deleted'),
      contentStats: vi.fn(() => 'stats'),
      listContents: vi.fn(async () => []),
      createContent: vi.fn(async () => 'c-created'),
      getContent: vi.fn(async () => 'content'),
      patchContent: vi.fn(async () => 'c-patched'),
      deleteContent: vi.fn(async () => 'c-deleted'),
      bulkDeleteContents: vi.fn(async () => 'bulk'),
      generateFromPlan: vi.fn(async () => 'from-plan'),
      seoScore: vi.fn(async () => 'score'),
      optimizeGeo: vi.fn(async () => 'geo'),
      optimizeSeoMeta: vi.fn(async () => 'meta'),
    };
    const controller = new GrowthController(service as never);
    return { controller, service };
  }

  it('topics / syncStatus：透传 profileKey', () => {
    const { controller, service } = build();
    controller.topics();
    expect(service.getTopics).toHaveBeenCalled();
    controller.syncStatus('pk1');
    expect(service.getSyncStatus).toHaveBeenCalledWith('pk1');
  });

  it('syncStream：原样转发 profileKey 与 res', () => {
    const { controller, service } = build();
    const res = { write: vi.fn(), end: vi.fn() };
    controller.syncStream('pk1', res as never);
    expect(service.streamSyncStatus).toHaveBeenCalledWith('pk1', res);
  });

  it('saveTopics / syncFromKnowledge：body 整体透传', () => {
    const { controller, service } = build();
    controller.saveTopics({ content: { a: 1 }, source_meta: { src: 'kb' } });
    expect(service.saveTopics).toHaveBeenCalledWith({ content: { a: 1 }, source_meta: { src: 'kb' } });
    controller.syncFromKnowledge({ profileKey: 'pk1', force: true });
    expect(service.syncFromKnowledge).toHaveBeenCalledWith({ profileKey: 'pk1', force: true });
  });

  it('plans：status 透传，limit 存在转 Number、缺省 undefined', () => {
    const { controller, service } = build();
    controller.plans('active', undefined);
    expect(service.listPlans).toHaveBeenCalledWith({ status: 'active', limit: undefined });
    controller.plans(undefined, '12');
    expect(service.listPlans).toHaveBeenCalledWith({ status: undefined, limit: 12 });
  });

  it('contents：status 透传，planId 映射为 plan_id，limit 转 Number', () => {
    const { controller, service } = build();
    controller.contents('draft', 'p1', '8');
    expect(service.listContents).toHaveBeenCalledWith({ status: 'draft', plan_id: 'p1', limit: 8 });
    controller.contents(undefined, undefined, undefined);
    expect(service.listContents).toHaveBeenCalledWith({ status: undefined, plan_id: undefined, limit: undefined });
  });

  it('plans CRUD：getPlan/patchPlan/deletePlan 透传 planId', () => {
    const { controller, service } = build();
    controller.getPlan('pl1');
    expect(service.getPlan).toHaveBeenCalledWith('pl1');
    controller.patchPlan('pl1', { title: 't' });
    expect(service.patchPlan).toHaveBeenCalledWith('pl1', { title: 't' });
    controller.deletePlan('pl1');
    expect(service.deletePlan).toHaveBeenCalledWith('pl1');
  });

  it('createPlan / generatePlan / planFromPersona：body 透传', () => {
    const { controller, service } = build();
    controller.createPlan({ goal: 'g' });
    expect(service.createPlan).toHaveBeenCalledWith({ goal: 'g' });
    controller.generatePlan({ theme: 't' });
    expect(service.generatePlan).toHaveBeenCalledWith({ theme: 't' });
    controller.planFromPersona({ personaId: 'pp1' });
    expect(service.planFromPersona).toHaveBeenCalledWith({ personaId: 'pp1' });
  });

  it('contents CRUD：getContent/patchContent/deleteContent 透传 contentId', () => {
    const { controller, service } = build();
    controller.getContent('ct1');
    expect(service.getContent).toHaveBeenCalledWith('ct1');
    controller.patchContent('ct1', { title: 't' });
    expect(service.patchContent).toHaveBeenCalledWith('ct1', { title: 't' });
    controller.deleteContent('ct1');
    expect(service.deleteContent).toHaveBeenCalledWith('ct1');
  });

  it('contentStats / createContent / bulkDelete / generateFromPlan / seoScore / optimize*：透传', () => {
    const { controller, service } = build();
    controller.contentStats();
    expect(service.contentStats).toHaveBeenCalled();

    controller.createContent({ body: 'x' });
    expect(service.createContent).toHaveBeenCalledWith({ body: 'x' });

    controller.bulkDelete({ ids: ['ct1'] });
    expect(service.bulkDeleteContents).toHaveBeenCalledWith({ ids: ['ct1'] });

    controller.generateFromPlan('pl1');
    expect(service.generateFromPlan).toHaveBeenCalledWith('pl1');

    controller.seoScore('ct1');
    expect(service.seoScore).toHaveBeenCalledWith('ct1');
    controller.optimizeGeo('ct1');
    expect(service.optimizeGeo).toHaveBeenCalledWith('ct1');
    controller.optimizeSeoMeta('ct1');
    expect(service.optimizeSeoMeta).toHaveBeenCalledWith('ct1');
  });
});
