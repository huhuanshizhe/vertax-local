import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { badRequest, notFound } from '../common/http-errors.js';
import { OutreachBusinessError } from './outreach.errors.js';
import { mapOutreachBusinessError, OutreachService } from './outreach.service.js';

@Controller('/api/outreach')
export class OutreachController {
  constructor(@Inject(OutreachService) private readonly service: OutreachService) {}

  @Get('/prospect-companies')
  listCompanies(
    @Query('status') status?: string,
    @Query('tier') tier?: string,
    @Query('search') search?: string,
    @Query('limit') limit = '50',
    @Query('offset') offset = '0',
    @Query('includeExcludedImported') includeExcludedImported = 'false',
  ) {
    try {
      const lim = Math.min(200, Math.max(1, Number(limit) || 50));
      const off = Math.max(0, Number(offset) || 0);
      if (tier && !['A', 'B', 'C'].includes(tier)) badRequest('tier 须为 A、B 或 C');
      return this.service.listCompanies({
        status,
        tier,
        search,
        limit: lim,
        offset: off,
        includeExcludedImported: includeExcludedImported === 'true',
      });
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '加载外联库失败');
    }
  }

  @Get('/prospect-companies/:companyId')
  getCompany(@Param('companyId') companyId: string) {
    try {
      return this.service.getCompany(companyId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      notFound('线索公司不存在');
    }
  }

  @Get('/prospect-companies/:companyId/contacts')
  listContacts(@Param('companyId') companyId: string) {
    try {
      return this.service.listContacts(companyId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '加载联系人失败');
    }
  }

  @Get('/prospect-companies/:companyId/enrich-status')
  contactSearchStatus(@Param('companyId') companyId: string) {
    try {
      return this.service.getContactSearchStatus(companyId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      notFound('线索公司不存在');
    }
  }

  @Post('/prospect-contacts')
  createContact(@Body() body: Record<string, unknown>) {
    try {
      return this.service.createContact(body || {});
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '创建联系人失败');
    }
  }

  @Patch('/prospect-contacts/:contactId')
  updateContact(@Param('contactId') contactId: string, @Body() body: Record<string, unknown>) {
    try {
      return this.service.updateContact(contactId, body || {});
    } catch (e) {
      if (e instanceof HttpException) throw e;
      notFound('联系人不存在');
    }
  }

  @Delete('/prospect-contacts/:contactId')
  deleteContact(@Param('contactId') contactId: string) {
    try {
      return this.service.deleteContact(contactId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      notFound('联系人不存在');
    }
  }

  @Post('/prospect-companies/:companyId/enrich')
  async enrichCompany(
    @Param('companyId') companyId: string,
    @Query('overwriteExisting') overwriteExisting = 'false',
  ) {
    try {
      return await this.service.enrichCompany(companyId, overwriteExisting === 'true');
    } catch (e) {
      if (e instanceof HttpException) throw e;
      notFound('线索公司不存在');
    }
  }

  @Post('/prospect-companies/batch-enrich')
  async batchEnrich(@Body() body: { companyIds?: string[] }) {
    return this.service.enrichCompaniesBatch(body?.companyIds || []);
  }

  @Get('/prospect-companies/:companyId/dossier/latest')
  latestDossier(@Param('companyId') companyId: string) {
    try {
      return this.service.getLatestDossier(companyId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '加载背调简报失败');
    }
  }

  @Get('/prospect-companies/:companyId/dossier/status')
  dossierStatus(@Param('companyId') companyId: string) {
    try {
      return this.service.getDossierStatus(companyId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '加载背调状态失败');
    }
  }

  @Post('/prospect-companies/:companyId/dossier/generate')
  async generateDossier(@Param('companyId') companyId: string) {
    try {
      return await this.service.generateDossier(companyId);
    } catch (e) {
      if (e instanceof OutreachBusinessError) mapOutreachBusinessError(e);
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '生成背调简报失败');
    }
  }

  @Get('/records')
  records(
    @Query('limit') limit = '50',
    @Query('offset') offset = '0',
    @Query('status') status?: string,
    @Query('filter') filter = 'all',
  ) {
    try {
      if (!['all', 'noResponse', 'replied', 'pending'].includes(filter)) {
        badRequest('filter 参数无效');
      }
      return this.service.listRecords({
        limit: Math.min(200, Math.max(1, Number(limit) || 50)),
        offset: Math.max(0, Number(offset) || 0),
        status,
        filter,
      });
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '加载外联记录失败');
    }
  }

  @Post('/drafts/generate-email')
  generateEmail(@Body() body: Record<string, unknown>) {
    return this.service.generateEmailDraft({
      candidateId: body.candidateId as string | undefined,
      prospectCompanyId: body.prospectCompanyId as string | undefined,
      overrideEmail: body.overrideEmail as string | undefined,
    });
  }

  @Get('/prospect-companies/:companyId/email-draft/status')
  emailDraftStatus(@Param('companyId') companyId: string) {
    try {
      return this.service.getEmailDraftStatus(companyId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '加载邮件草稿状态失败');
    }
  }

  @Get('/prospect-companies/:companyId/draft-generation-statuses')
  draftStatuses(@Param('companyId') companyId: string) {
    try {
      return this.service.getDraftGenerationStatuses(companyId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '加载草稿状态失败');
    }
  }

  @Post('/drafts/send-email')
  sendEmail(@Body() body: Record<string, unknown>) {
    return this.service.sendEmailDraft(body || {});
  }

  @Post('/drafts/generate-linkedin')
  generateLinkedIn(@Body() body: Record<string, unknown>) {
    return this.service.generateLinkedInDraft({
      candidateId: body.candidateId as string | undefined,
      prospectCompanyId: body.prospectCompanyId as string | undefined,
      linkedInUrl: body.linkedInUrl as string | undefined,
    });
  }

  @Post('/drafts/generate-whatsapp')
  generateWhatsApp(@Body() body: Record<string, unknown>) {
    return this.service.generateWhatsAppDraft({
      candidateId: body.candidateId as string | undefined,
      prospectCompanyId: body.prospectCompanyId as string | undefined,
      phone: body.phone as string | undefined,
    });
  }

  @Get('/prospect-companies/:companyId/outreach-pack')
  outreachPack(@Param('companyId') companyId: string) {
    try {
      return this.service.getOutreachPack(companyId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '加载外联包失败');
    }
  }

  @Get('/prospect-companies/:companyId/outreach-pack/status')
  outreachPackStatus(@Param('companyId') companyId: string) {
    try {
      return this.service.getOutreachPackStatus(companyId);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '加载外联包状态失败');
    }
  }

  @Post('/prospect-companies/:companyId/outreach-pack/generate')
  async generatePack(@Param('companyId') companyId: string) {
    try {
      return await this.service.generateOutreachPack(companyId);
    } catch (e) {
      if (e instanceof OutreachBusinessError) mapOutreachBusinessError(e);
      if (e instanceof HttpException) throw e;
      badRequest(e instanceof Error ? e.message : '生成外联包失败');
    }
  }
}
