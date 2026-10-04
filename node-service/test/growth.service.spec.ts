import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JobsService } from '../src/queue/jobs.service.js';
import { GrowthService } from '../src/growth/growth.service.js';
import {
  cleanupTempDb,
  prepareTempDb,
  seedTaskSettings,
  type TempDbHandle,
} from './helpers/temp-db.js';

describe('GrowthService', () => {
  let tmp: TempDbHandle;
  let svc: GrowthService;

  beforeEach(() => {
    tmp = prepareTempDb('vertax-growth-');
    seedTaskSettings({ growthEnabled: true });
    svc = new GrowthService(new JobsService());
  });

  afterEach(() => {
    cleanupTempDb(tmp);
  });

  it('getTopics returns topic cluster detail', () => {
    const topics = svc.getTopics();
    expect(topics).toBeTruthy();
    expect(topics.content).toBeTruthy();
  });

  it('plans generate/list/get/patch/delete', () => {
    const created = svc.generatePlan({});
    expect(created.id).toBeTruthy();
    expect(created.title).toBeTruthy();

    const list = svc.listPlans({ limit: 20 });
    expect(list.items.length).toBeGreaterThan(0);
    expect(list.items.some((p) => p.id === created.id)).toBe(true);

    const detail = svc.getPlan(created.id);
    expect(detail.id).toBe(created.id);

    const patched = svc.patchPlan(created.id, { title: '规划已编辑' });
    expect(patched.title).toBe('规划已编辑');

    svc.deletePlan(created.id);
    expect(() => svc.getPlan(created.id)).toThrow();
  });

  it('contents create/list filter/get/patch/delete and seoScore', () => {
    const plan = svc.generatePlan({});
    const content = svc.createContent({
      title: '增长内容标题',
      plan_id: plan.id,
      status: 'draft',
      content: '这是一段用于预览的正文内容。'.repeat(20),
    });
    expect(content.id).toBeTruthy();

    const listed = svc.listContents({ status: 'draft', plan_id: plan.id, limit: 20 });
    expect(listed.items.some((c) => c.id === content.id)).toBe(true);

    const preview = svc.getContent(content.id);
    expect(preview.content).toContain('预览');

    const patched = svc.patchContent(content.id, { title: '内容已编辑' });
    expect(patched.title).toBe('内容已编辑');

    const score = svc.seoScore(content.id);
    expect(score).toHaveProperty('score');

    const geo = svc.optimizeGeo(content.id);
    expect(geo.geo_version).toContain('GEO optimized');

    svc.deleteContent(content.id);
    expect(() => svc.getContent(content.id)).toThrow();
  });
});
