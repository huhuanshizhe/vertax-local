import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompanyProfileController } from '../company-profile.controller.js';

/**
 * CompanyProfileController 路由层单元测试：直接实例化，mock CompanyProfileService。
 * 只测透传、body 抽取与 SSE 流的头部/事件/终态；不起 Nest、不连 DB、不发外网。
 */
describe('CompanyProfileController 路由层', () => {
  function build() {
    const service = {
      getCurrent: vi.fn(() => 'current'),
      getBootstrap: vi.fn(() => 'bootstrap'),
      listAnalyzableDocuments: vi.fn(() => []),
      targetRegions: vi.fn(() => []),
      startUpdate: vi.fn(async () => 'started'),
      saveVersion: vi.fn(() => 'saved'),
      activateVersion: vi.fn(() => 'activated'),
      deleteVersion: vi.fn(() => 'deleted'),
      patchCurrent: vi.fn(() => 'patched'),
      reset: vi.fn(() => 'reset'),
      buildUpdateEvent: vi.fn((_key: string, type: string) => `event:${type}`),
      getUpdateStatus: vi.fn(() => ({ isAnalyzing: false, error: null })),
    };
    const controller = new CompanyProfileController(service as never);
    return { controller, service };
  }

  afterEach(() => vi.useRealTimers());

  it('current / bootstrap / analyzableDocuments / targetRegions：原样透传', () => {
    const { controller, service } = build();
    expect(controller.current()).toBe('current');
    expect(service.getCurrent).toHaveBeenCalled();
    expect(controller.bootstrap()).toBe('bootstrap');
    expect(service.getBootstrap).toHaveBeenCalled();
    expect(controller.analyzableDocuments()).toEqual([]);
    expect(service.listAnalyzableDocuments).toHaveBeenCalled();
    expect(controller.targetRegions()).toEqual([]);
    expect(service.targetRegions).toHaveBeenCalled();
  });

  it('update：抽取 body.document_ids 传给 startUpdate', () => {
    const { controller, service } = build();
    controller.update({ document_ids: ['d1', 'd2'] });
    expect(service.startUpdate).toHaveBeenCalledWith(['d1', 'd2']);
    controller.update({});
    expect(service.startUpdate).toHaveBeenCalledWith(undefined);
  });

  it('saveVersion：body 整体透传', () => {
    const { controller, service } = build();
    controller.saveVersion({ baseVersionId: 'v0', content: { a: 1 }, changeNote: '修订' });
    expect(service.saveVersion).toHaveBeenCalledWith({ baseVersionId: 'v0', content: { a: 1 }, changeNote: '修订' });
  });

  it('activate：传 versionId 与 body.changeNote（缺省 undefined）', () => {
    const { controller, service } = build();
    controller.activate('v1', { changeNote: '启用' });
    expect(service.activateVersion).toHaveBeenCalledWith('v1', '启用');
    controller.activate('v2', undefined);
    expect(service.activateVersion).toHaveBeenCalledWith('v2', undefined);
  });

  it('deleteVersion / patch / reset：原样透传', () => {
    const { controller, service } = build();
    controller.deleteVersion('v1');
    expect(service.deleteVersion).toHaveBeenCalledWith('v1');
    controller.patch({ headline: 'x' });
    expect(service.patchCurrent).toHaveBeenCalledWith({ headline: 'x' });
    controller.reset({ confirm: true });
    expect(service.reset).toHaveBeenCalledWith({ confirm: true });
  });

  it('updateStream：设置 SSE 头、发 snapshot，推进定时器后终态 completed 并 end', () => {
    vi.useFakeTimers();
    const { controller, service } = build();
    const write = vi.fn();
    const end = vi.fn();
    const setHeader = vi.fn();
    const flushHeaders = vi.fn();
    const res = {
      setHeader,
      write,
      end,
      flushHeaders,
      on: vi.fn(),
      req: { on: vi.fn() },
    };

    controller.updateStream('k1', res as never);

    // 同步段：四行 SSE 头 + flushHeaders + 首个 snapshot 事件
    expect(setHeader).toHaveBeenCalledWith('Content-Type', 'text/event-stream');
    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'no-cache, no-transform');
    expect(flushHeaders).toHaveBeenCalled();
    expect(service.buildUpdateEvent).toHaveBeenCalledWith('k1', 'snapshot');
    expect(write).toHaveBeenCalledWith('event:snapshot');

    // 推进一个轮询周期：终态非 analyzing → 写 completed 并 end
    vi.advanceTimersByTime(2000);
    expect(service.getUpdateStatus).toHaveBeenCalledWith('k1');
    expect(service.buildUpdateEvent).toHaveBeenCalledWith('k1', 'completed');
    expect(write).toHaveBeenCalledWith('event:completed');
    expect(end).toHaveBeenCalled();
  });

  it('updateStream：profileKey 为空时回退 default', () => {
    vi.useFakeTimers();
    const { controller, service } = build();
    const res = {
      setHeader: vi.fn(),
      write: vi.fn(),
      end: vi.fn(),
      flushHeaders: vi.fn(),
      on: vi.fn(),
      req: { on: vi.fn() },
    };
    controller.updateStream('', res as never);
    expect(service.buildUpdateEvent).toHaveBeenCalledWith('default', 'snapshot');
    vi.advanceTimersByTime(2000);
    expect(service.getUpdateStatus).toHaveBeenCalledWith('default');
  });

  it('updateStream：error 存在时终态写 failed', () => {
    vi.useFakeTimers();
    const { controller, service } = build();
    service.getUpdateStatus.mockReturnValue({ isAnalyzing: false, error: 'boom' });
    const res = {
      setHeader: vi.fn(),
      write: vi.fn(),
      end: vi.fn(),
      flushHeaders: vi.fn(),
      on: vi.fn(),
      req: { on: vi.fn() },
    };
    controller.updateStream('k1', res as never);
    vi.advanceTimersByTime(2000);
    expect(service.buildUpdateEvent).toHaveBeenCalledWith('k1', 'failed');
    expect(res.end).toHaveBeenCalled();
  });
});
