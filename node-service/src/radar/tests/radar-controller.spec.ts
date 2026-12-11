import { describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { RadarController } from '../radar.controller.js';
import { RadarBusinessError } from '../radar.errors.js';

/**
 * RadarController 路由层单元测试：直接实例化，mock RadarService。
 * 只测 query 归一、tier 白名单、body 回退、async handler 异常映射与透传；
 * 不起 Nest、不连 DB、不发外网。同步 return async 的 handler 异常不被 try/catch 捕获，只断言透传。
 */
describe('RadarController 路由层', () => {
  function build() {
    const service = {
      getWorkspace: vi.fn(() => 'workspace'),
      patchDiscoverySettings: vi.fn(async () => 'patched'),
      runDiscovery: vi.fn(async () => 'started'),
      listCandidates: vi.fn(async () => []),
      deleteCandidates: vi.fn(async () => 'deleted'),
      getCandidate: vi.fn(async () => 'cand'),
      updateCandidate: vi.fn(async () => 'updated'),
      reviewCandidate: vi.fn(async () => 'reviewed'),
      generateIntelligence: vi.fn(async () => 'intel'),
      getIntelligenceStatus: vi.fn(async () => 'status'),
    };
    const controller = new RadarController(service as never);
    return { controller, service };
  }

  it('workspace / patchDiscovery：透传，body 空值回退 {}', () => {
    const { controller, service } = build();
    controller.workspace();
    expect(service.getWorkspace).toHaveBeenCalled();

    controller.patchDiscovery(undefined);
    expect(service.patchDiscoverySettings).toHaveBeenCalledWith({});
    controller.patchDiscovery({ enabled: true, intervalMinutes: 30 });
    expect(service.patchDiscoverySettings).toHaveBeenCalledWith({ enabled: true, intervalMinutes: 30 });
  });

  it('runDiscovery（async）：普通 Error 转 badRequest，HttpException 透传', async () => {
    const { controller, service } = build();
    service.runDiscovery.mockRejectedValueOnce(new Error('队列未就绪'));
    await expect(controller.runDiscovery()).rejects.toThrow();

    const http = new HttpException('conflict', 409);
    service.runDiscovery.mockRejectedValueOnce(http);
    await expect(controller.runDiscovery()).rejects.toBe(http);
  });

  it('listCandidates：limit/offset clamp，tier 白名单非法抛错且不调 service', () => {
    const { controller, service } = build();
    controller.listCandidates('active', 'acme', 'A', '9999', '-3');
    expect(service.listCandidates).toHaveBeenCalledWith({
      status: 'active',
      search: 'acme',
      tier: 'A',
      limit: 200,
      offset: 0,
    });

    controller.listCandidates(undefined, undefined, undefined, undefined, undefined);
    expect(service.listCandidates).toHaveBeenCalledWith(expect.objectContaining({ limit: 100, offset: 0 }));

    expect(() => controller.listCandidates(undefined, undefined, 'D', undefined, undefined)).toThrow();
    expect(service.listCandidates).not.toHaveBeenCalledWith(expect.objectContaining({ tier: 'D' }));
  });

  it('batchDelete：body.ids 缺省回退 []', () => {
    const { controller, service } = build();
    controller.batchDelete(undefined);
    expect(service.deleteCandidates).toHaveBeenCalledWith([]);
    controller.batchDelete({ ids: ['c1', 'c2'] });
    expect(service.deleteCandidates).toHaveBeenCalledWith(['c1', 'c2']);
  });

  it('getCandidate / patchCandidate / enrichStatus：原样透传（同步 handler 不包装 async rejection）', () => {
    const { controller, service } = build();
    controller.getCandidate('c1');
    expect(service.getCandidate).toHaveBeenCalledWith('c1');

    controller.patchCandidate('c1', { status: 'candidate' });
    expect(service.updateCandidate).toHaveBeenCalledWith('c1', { status: 'candidate' });

    controller.enrichStatus('c1');
    expect(service.getIntelligenceStatus).toHaveBeenCalledWith('c1');
  });

  it('review：透传 candidateId 与 body', () => {
    const { controller, service } = build();
    controller.review('c1', { status: 'candidate', note: '跟进', reason: '匹配' });
    expect(service.reviewCandidate).toHaveBeenCalledWith('c1', { status: 'candidate', note: '跟进', reason: '匹配' });
  });

  it('enrich（async）：RadarBusinessError 经 mapRadarBusinessError 抛出，普通 Error 转 notFound', async () => {
    const { controller, service } = build();
    service.generateIntelligence.mockRejectedValueOnce(new RadarBusinessError('未就绪', 'NOT_READY', 409));
    await expect(controller.enrich('c1')).rejects.toThrow();

    service.generateIntelligence.mockRejectedValueOnce(new Error('missing'));
    await expect(controller.enrich('c1')).rejects.toThrow();
  });

  it('enrich（async）：HttpException 原样透传', async () => {
    const { controller, service } = build();
    const http = new HttpException('conflict', 409);
    service.generateIntelligence.mockRejectedValueOnce(http);
    await expect(controller.enrich('c1')).rejects.toBe(http);
  });
});
