import { HttpException } from '@nestjs/common';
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

  it('plans create/list/get/patch/delete', () => {
    const created = svc.createPlan({
      title: '手动规划',
      intent: 'informational',
      status: 'draft',
      target_keywords: ['keyword'],
    });
    expect(created.id).toBeTruthy();
    expect(created.title).toBe('手动规划');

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

  it('generatePlan rejects missing persona/direction', async () => {
    await expect(svc.generatePlan({})).rejects.toThrow();
  });

  it('contents create/list filter/get/patch/delete and seoScore', () => {
    const plan = svc.createPlan({
      title: '内容关联规划',
      intent: 'informational',
      status: 'draft',
    });
    const content = svc.createContent({
      title: '增长内容标题',
      plan_id: plan.id,
      status: 'draft',
      content: '这是一段用于预览的正文内容。'.repeat(20),
    });
    expect(content.id).toBeTruthy();

    const listedPlans = svc.listPlans({ limit: 20 });
    const listedPlan = listedPlans.items.find((p) => p.id === plan.id);
    expect(listedPlan?.content_count).toBe(1);

    const listed = svc.listContents({ status: 'draft', plan_id: plan.id, limit: 20 });
    expect(listed.items.some((c) => c.id === content.id)).toBe(true);

    const preview = svc.getContent(content.id);
    expect(preview.content).toContain('预览');

    const patched = svc.patchContent(content.id, { title: '内容已编辑' });
    expect(patched.title).toBe('内容已编辑');

    const score = svc.seoScore(content.id);
    expect(score).toHaveProperty('seo_score');
    expect(score).toHaveProperty('aeo_score');
    expect(Array.isArray(score.checks)).toBe(true);

    svc.deleteContent(content.id);
    expect(() => svc.getContent(content.id)).toThrow();
  });

  it('generateFromPlan requires ready plan', async () => {
    const plan = svc.createPlan({
      title: '未就绪规划',
      intent: 'informational',
      status: 'draft',
      target_keywords: ['test keyword'],
    });
    try {
      await svc.generateFromPlan(plan.id);
      expect.fail('should reject');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(400);
      expect(JSON.stringify((err as HttpException).getResponse())).toMatch(/ready status/i);
    }
  });
});
