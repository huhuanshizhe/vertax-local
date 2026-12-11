import { describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { OutreachController } from '../outreach.controller.js';
import { OutreachBusinessError } from '../outreach.errors.js';

/**
 * OutreachController 路由层单元测试：直接实例化，mock OutreachService。
 * 只测内联参数归一、白名单校验、body 字段抽取与异常映射；不起 Nest、不连 DB、不发外网。
 */
describe('OutreachController 路由层', () => {
  function build() {
    const service = {
      listCompanies: vi.fn(async () => []),
      getCompany: vi.fn(async () => 'company'),
      listContacts: vi.fn(async () => []),
      getContactSearchStatus: vi.fn(async () => 'status'),
      createContact: vi.fn(async () => 'created'),
      updateContact: vi.fn(async () => 'updated'),
      deleteContact: vi.fn(async () => 'deleted'),
      enrichCompany: vi.fn(async () => 'enriched'),
      enrichCompaniesBatch: vi.fn(async () => 'batch'),
      getLatestDossier: vi.fn(async () => 'dossier'),
      getDossierStatus: vi.fn(async () => 'dstatus'),
      generateDossier: vi.fn(async () => 'gen-dossier'),
      listRecords: vi.fn(async () => ({ records: [], total: 0 })),
      generateEmailDraft: vi.fn(async () => 'email-draft'),
      getEmailDraftStatus: vi.fn(async () => 'ed-status'),
      getDraftGenerationStatuses: vi.fn(async () => 'dg-statuses'),
      sendEmailDraft: vi.fn(async () => 'sent'),
      generateLinkedInDraft: vi.fn(async () => 'li-draft'),
      generateWhatsAppDraft: vi.fn(async () => 'wa-draft'),
      getOutreachPack: vi.fn(async () => 'pack'),
      getOutreachPackStatus: vi.fn(async () => 'pack-status'),
      generateOutreachPack: vi.fn(async () => 'gen-pack'),
    };
    const controller = new OutreachController(service as never);
    return { controller, service };
  }

  it('listCompanies：默认 limit=50/offset=0，includeExcludedImported 按 "true" 转换', () => {
    const { controller, service } = build();
    controller.listCompanies(undefined, undefined, undefined, undefined, undefined, undefined);
    expect(service.listCompanies).toHaveBeenCalledWith(expect.objectContaining({ limit: 50, offset: 0, includeExcludedImported: false }));

    controller.listCompanies('active', 'A', 'acme', 'true', '5', 'true');
    expect(service.listCompanies).toHaveBeenCalledWith({
      status: 'active',
      tier: 'A',
      search: 'acme',
      limit: 50,
      offset: 5,
      includeExcludedImported: true,
    });
  });

  it('listCompanies：limit/offset 越界 clamp', () => {
    const { controller, service } = build();
    controller.listCompanies(undefined, 'A', undefined, '9999', '-3');
    expect(service.listCompanies).toHaveBeenCalledWith(expect.objectContaining({ limit: 200, offset: 0 }));

    controller.listCompanies(undefined, 'A', undefined, '0', '0');
    expect(service.listCompanies).toHaveBeenCalledWith(expect.objectContaining({ limit: 50, offset: 0 }));
  });

  it('listCompanies：非法 tier 抛 badRequest 且不调用 service', () => {
    const { controller, service } = build();
    expect(() => controller.listCompanies(undefined, 'D', undefined, undefined, undefined, undefined)).toThrow();
    expect(service.listCompanies).not.toHaveBeenCalled();
  });

  it('records：filter 白名单校验，非法抛 badRequest；limit/offset clamp 并透传 status/filter', () => {
    const { controller, service } = build();
    controller.records('9999', '-1', 'replied', 'replied');
    expect(service.listRecords).toHaveBeenCalledWith({ limit: 200, offset: 0, status: 'replied', filter: 'replied' });

    expect(() => controller.records('50', '0', undefined, 'bogus')).toThrow();
  });

  it('getCompany：透传 companyId', () => {
    const { controller, service } = build();
    controller.getCompany('c1');
    expect(service.getCompany).toHaveBeenCalledWith('c1');
  });

  it('createContact：body 空值回退 {} 后透传', () => {
    const { controller, service } = build();
    controller.createContact(undefined);
    expect(service.createContact).toHaveBeenCalledWith({});
    controller.createContact({ name: 'x' });
    expect(service.createContact).toHaveBeenCalledWith({ name: 'x' });
  });

  it('updateContact：透传 contactId 与 body', () => {
    const { controller, service } = build();
    controller.updateContact('ct-1', { name: 'y' });
    expect(service.updateContact).toHaveBeenCalledWith('ct-1', { name: 'y' });
  });

  it('deleteContact：透传 contactId', () => {
    const { controller, service } = build();
    controller.deleteContact('ct-1');
    expect(service.deleteContact).toHaveBeenCalledWith('ct-1');
  });

  it('enrichCompany：overwriteExisting 按 "true" 转换', async () => {
    const { controller, service } = build();
    await controller.enrichCompany('c1', 'true');
    expect(service.enrichCompany).toHaveBeenCalledWith('c1', true);
    await controller.enrichCompany('c1', 'false');
    expect(service.enrichCompany).toHaveBeenCalledWith('c1', false);
  });

  it('batchEnrich：companyIds 缺省回退 []', () => {
    const { controller, service } = build();
    controller.batchEnrich(undefined);
    expect(service.enrichCompaniesBatch).toHaveBeenCalledWith([]);
    controller.batchEnrich({ companyIds: ['c1', 'c2'] });
    expect(service.enrichCompaniesBatch).toHaveBeenCalledWith(['c1', 'c2']);
  });

  it('sendEmail：body 空值回退 {} 后透传', () => {
    const { controller, service } = build();
    controller.sendEmail(undefined);
    expect(service.sendEmailDraft).toHaveBeenCalledWith({});
    controller.sendEmail({ toEmail: 'a@b.com' });
    expect(service.sendEmailDraft).toHaveBeenCalledWith({ toEmail: 'a@b.com' });
  });

  it('generateEmail：抽取 candidateId/prospectCompanyId/overrideEmail', () => {
    const { controller, service } = build();
    controller.generateEmail({ candidateId: 'k1', prospectCompanyId: 'p1', overrideEmail: 'a@b.com' });
    expect(service.generateEmailDraft).toHaveBeenCalledWith({
      candidateId: 'k1',
      prospectCompanyId: 'p1',
      overrideEmail: 'a@b.com',
    });
  });

  it('generateLinkedIn：抽取 candidateId/prospectCompanyId/linkedInUrl', () => {
    const { controller, service } = build();
    controller.generateLinkedIn({ candidateId: 'k1', prospectCompanyId: 'p1', linkedInUrl: 'https://li.com/x' });
    expect(service.generateLinkedInDraft).toHaveBeenCalledWith({
      candidateId: 'k1',
      prospectCompanyId: 'p1',
      linkedInUrl: 'https://li.com/x',
    });
  });

  it('generateWhatsApp：抽取 candidateId/prospectCompanyId/phone', () => {
    const { controller, service } = build();
    controller.generateWhatsApp({ candidateId: 'k1', prospectCompanyId: 'p1', phone: '+86 138' });
    expect(service.generateWhatsAppDraft).toHaveBeenCalledWith({
      candidateId: 'k1',
      prospectCompanyId: 'p1',
      phone: '+86 138',
    });
  });

  it('generateDossier：OutreachBusinessError 经 mapOutreachBusinessError 抛出', async () => {
    const { controller, service } = build();
    service.generateDossier.mockRejectedValueOnce(new OutreachBusinessError('未就绪', 'NOT_READY', 409));
    await expect(controller.generateDossier('c1')).rejects.toThrow();
  });

  it('generatePack：OutreachBusinessError 经 mapOutreachBusinessError 抛出', async () => {
    const { controller, service } = build();
    service.generateOutreachPack.mockRejectedValueOnce(new OutreachBusinessError('未就绪', 'NOT_READY', 409));
    await expect(controller.generatePack('c1')).rejects.toThrow();
  });

  it('其余只读 handler：原样透传 companyId 到对应 service 方法', () => {
    const { controller, service } = build();
    controller.listContacts('c1');
    expect(service.listContacts).toHaveBeenCalledWith('c1');

    controller.contactSearchStatus('c1');
    expect(service.getContactSearchStatus).toHaveBeenCalledWith('c1');

    controller.latestDossier('c1');
    expect(service.getLatestDossier).toHaveBeenCalledWith('c1');

    controller.dossierStatus('c1');
    expect(service.getDossierStatus).toHaveBeenCalledWith('c1');

    controller.emailDraftStatus('c1');
    expect(service.getEmailDraftStatus).toHaveBeenCalledWith('c1');

    controller.draftStatuses('c1');
    expect(service.getDraftGenerationStatuses).toHaveBeenCalledWith('c1');

    controller.outreachPack('c1');
    expect(service.getOutreachPack).toHaveBeenCalledWith('c1');

    controller.outreachPackStatus('c1');
    expect(service.getOutreachPackStatus).toHaveBeenCalledWith('c1');
  });
});
