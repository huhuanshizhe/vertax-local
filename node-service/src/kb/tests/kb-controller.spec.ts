import { describe, expect, it, vi, beforeEach } from 'vitest';
import { StreamableFile } from '@nestjs/common';
import { KbController } from '../kb.controller.js';

vi.mock('node:fs', () => ({
  existsSync: vi.fn(),
  createReadStream: vi.fn(() => 'readable-stream'),
}));

import { existsSync, createReadStream } from 'node:fs';

/**
 * KbController 路由层单元测试：直接实例化，mock KbService。
 * 只测 id 回退、camel/snake 归一、body||query 回退、limit 转换、multipart 修复与 source 文件头；
 * 不起 Nest、不连 DB、不发外网。
 */
describe('KbController 路由层', () => {
  function build() {
    const service = {
      health: vi.fn(() => 'health'),
      headerStatus: vi.fn(() => 'header'),
      parserStats: vi.fn(() => 'stats'),
      createDocument: vi.fn(async () => 'doc'),
      listDocuments: vi.fn(async () => []),
      prepareUploadGroup: vi.fn(async () => 'group'),
      saveUpload: vi.fn(async () => 'saved'),
      listGroups: vi.fn(async () => []),
      getGroupDetail: vi.fn(async () => 'detail'),
      getDocument: vi.fn(async () => 'doc-detail'),
      getChunks: vi.fn(async () => []),
      getSummary: vi.fn(async () => 'summary'),
      checkHash: vi.fn(async () => 'hash'),
      processDocuments: vi.fn(async () => 'processed'),
      webImport: vi.fn(async () => 'import'),
      webImportStatus: vi.fn(async () => 'status'),
      deleteGroup: vi.fn(async () => 'dg'),
      deleteDocument: vi.fn(async () => 'dd'),
      batchDeleteDocuments: vi.fn(async () => 'bd'),
      deleteItems: vi.fn(async () => 'di'),
      resetKb: vi.fn(async () => 'reset'),
      resolveSourceFile: vi.fn(),
      sourceFolderForDocument: vi.fn(async () => 'folder'),
      extractEvidence: vi.fn(async () => 'ev'),
      listEvidence: vi.fn(async () => []),
      getEvidence: vi.fn(async () => 'ev1'),
      patchEvidence: vi.fn(async () => 'patched'),
      deleteEvidence: vi.fn(async () => 'del'),
      deleteEvidenceBulk: vi.fn(async () => 'bulk'),
      ragSearch: vi.fn(async () => []),
    };
    const controller = new KbController(service as never);
    return { controller, service };
  }

  beforeEach(() => {
    vi.mocked(existsSync).mockReset();
    vi.mocked(createReadStream).mockClear();
  });

  it('groupDetail：id 优先，空则回退 groupId', () => {
    const { controller, service } = build();
    controller.groupDetail('g1', 'g2');
    expect(service.getGroupDetail).toHaveBeenCalledWith('g1');
    controller.groupDetail(undefined, 'g2');
    expect(service.getGroupDetail).toHaveBeenCalledWith('g2');
  });

  it('documentDetail / chunks / summary：id 优先，空则回退 document_id', () => {
    const { controller, service } = build();
    controller.documentDetail('d1', 'd2');
    expect(service.getDocument).toHaveBeenCalledWith('d1');
    controller.documentDetail(undefined, 'd2');
    expect(service.getDocument).toHaveBeenCalledWith('d2');

    controller.chunks(undefined, 'd2');
    expect(service.getChunks).toHaveBeenCalledWith('d2');
    controller.summary(undefined, 'd2');
    expect(service.getSummary).toHaveBeenCalledWith('d2');
  });

  it('webImportStatus：batchId camel/snake 归一，groupId camel/snake/taskId 归一', () => {
    const { controller, service } = build();
    controller.webImportStatus('b1', undefined, 'grp', undefined, undefined);
    expect(service.webImportStatus).toHaveBeenCalledWith('b1', 'grp');

    controller.webImportStatus(undefined, 'b2', undefined, 'grp2', undefined);
    expect(service.webImportStatus).toHaveBeenCalledWith('b2', 'grp2');

    controller.webImportStatus(undefined, undefined, undefined, undefined, 'task-9');
    expect(service.webImportStatus).toHaveBeenCalledWith(undefined, 'task-9');
  });

  it('deleteGroup：body.group_id 优先，空则回退 query', () => {
    const { controller, service } = build();
    controller.deleteGroup({ group_id: 'g1' }, undefined);
    expect(service.deleteGroup).toHaveBeenCalledWith('g1');
    controller.deleteGroup(undefined, 'g2');
    expect(service.deleteGroup).toHaveBeenCalledWith('g2');
  });

  it('deleteDocument：body.document_id 优先，依次回退 query.document_id / query.id', () => {
    const { controller, service } = build();
    controller.deleteDocument({ document_id: 'd1' }, undefined, undefined);
    expect(service.deleteDocument).toHaveBeenCalledWith('d1');
    controller.deleteDocument(undefined, 'd2', undefined);
    expect(service.deleteDocument).toHaveBeenCalledWith('d2');
    controller.deleteDocument(undefined, undefined, 'd3');
    expect(service.deleteDocument).toHaveBeenCalledWith('d3');
  });

  it('search：q 透传，limit 存在时转 Number', () => {
    const { controller, service } = build();
    controller.search('焊材', undefined);
    expect(service.ragSearch).toHaveBeenCalledWith('焊材', undefined);
    controller.search('焊材', '8');
    expect(service.ragSearch).toHaveBeenCalledWith('焊材', 8);
  });

  it('upload：修复 file.originalname 与 body.title 后交 saveUpload', () => {
    const { controller, service } = build();
    const file = { originalname: 'a.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    controller.upload(file, { title: '资料' });
    const arg = service.saveUpload.mock.calls[0]![0];
    expect(arg.originalname).toBe('a.pdf');
    expect(service.saveUpload).toHaveBeenCalledWith(expect.objectContaining({ originalname: 'a.pdf' }), { title: '资料' });
  });

  it('source：resolveSourceFile 为空抛 notFound', () => {
    const { controller, service } = build();
    service.resolveSourceFile.mockReturnValue(null);
    const res = { setHeader: vi.fn() };
    expect(() => controller.source('x', res as never)).toThrow();
    expect(res.setHeader).not.toHaveBeenCalled();
  });

  it('source：文件不存在抛 notFound；存在则设头并返回 StreamableFile', () => {
    const { controller, service } = build();
    service.resolveSourceFile.mockReturnValue({ filePath: '/f/a.pdf', fileName: 'a.pdf', mimeType: 'application/pdf' });

    vi.mocked(existsSync).mockReturnValueOnce(false);
    const resMiss = { setHeader: vi.fn() };
    expect(() => controller.source('x', resMiss as never)).toThrow();

    vi.mocked(existsSync).mockReturnValueOnce(true);
    const res = { setHeader: vi.fn() };
    const out = controller.source('x', res as never);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/pdf');
    expect(res.setHeader).toHaveBeenCalledWith('Content-Disposition', expect.stringContaining('a.pdf'));
    expect(out).toBeInstanceOf(StreamableFile);
    expect(createReadStream).toHaveBeenCalledWith('/f/a.pdf');
  });

  it('其余只读/动作 handler：原样透传', () => {
    const { controller, service } = build();
    controller.health();
    expect(service.health).toHaveBeenCalled();
    controller.headerStatus();
    expect(service.headerStatus).toHaveBeenCalled();
    controller.parserStats();
    expect(service.parserStats).toHaveBeenCalled();

    controller.createDocument({ name: 'n' });
    expect(service.createDocument).toHaveBeenCalledWith({ name: 'n' });
    controller.listDocuments();
    expect(service.listDocuments).toHaveBeenCalled();
    controller.prepareUpload({ a: 1 });
    expect(service.prepareUploadGroup).toHaveBeenCalledWith({ a: 1 });
    controller.listGroups();
    expect(service.listGroups).toHaveBeenCalled();

    controller.checkHash({ hash: 'h' });
    expect(service.checkHash).toHaveBeenCalledWith({ hash: 'h' });
    controller.process({ document_ids: ['d1'] });
    expect(service.processDocuments).toHaveBeenCalledWith({ document_ids: ['d1'] });
    controller.webImport({ url: 'https://x.com', max_pages: 3 });
    expect(service.webImport).toHaveBeenCalledWith({ url: 'https://x.com', max_pages: 3 });

    controller.batchDelete({ document_ids: ['d1'] });
    expect(service.batchDeleteDocuments).toHaveBeenCalledWith({ document_ids: ['d1'] });
    controller.deleteItems({ document_ids: ['d1'], group_ids: ['g1'] });
    expect(service.deleteItems).toHaveBeenCalledWith({ document_ids: ['d1'], group_ids: ['g1'] });
    controller.reset({ confirm: true });
    expect(service.resetKb).toHaveBeenCalledWith({ confirm: true });

    controller.sourceFolder('d1');
    expect(service.sourceFolderForDocument).toHaveBeenCalledWith('d1');
    controller.extractEvidence({ document_ids: ['d1'] });
    expect(service.extractEvidence).toHaveBeenCalledWith({ document_ids: ['d1'] });
    controller.listEvidence({ q: 'e' });
    expect(service.listEvidence).toHaveBeenCalledWith({ q: 'e' });
    controller.getEvidence('ev-1');
    expect(service.getEvidence).toHaveBeenCalledWith('ev-1');
    controller.patchEvidence('ev-1', { note: 'n' });
    expect(service.patchEvidence).toHaveBeenCalledWith('ev-1', { note: 'n' });
    controller.deleteOneEvidence('ev-1');
    expect(service.deleteEvidence).toHaveBeenCalledWith('ev-1');
    controller.deleteEvidenceBulk({ ids: ['ev-1'] });
    expect(service.deleteEvidenceBulk).toHaveBeenCalledWith({ ids: ['ev-1'] });
  });
});
