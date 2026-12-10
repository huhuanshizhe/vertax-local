import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import { notFound } from '../common/errors.js';
import { fixMultipartText } from '../common/multipart.js';
import { KbService } from './kb.service.js';

@Controller('/api/kb')
export class KbController {
  constructor(@Inject(KbService) private readonly service: KbService) {}

  @Get('/health')
  health() {
    return this.service.health();
  }

  @Get('/header-status')
  headerStatus() {
    return this.service.headerStatus();
  }

  @Get('/parser-stats')
  parserStats() {
    return this.service.parserStats();
  }

  @Post('/documents')
  createDocument(@Body() body: Record<string, unknown>) {
    return this.service.createDocument(body);
  }

  @Get('/documents')
  listDocuments() {
    return this.service.listDocuments();
  }

  @Post('/groups/prepare-upload')
  prepareUpload(@Body() body: Record<string, unknown>) {
    return this.service.prepareUploadGroup(body);
  }

  @Post('/upload')
  @UseInterceptors(FileInterceptor('file'))
  upload(
    @UploadedFile() file: { originalname: string; mimetype: string; size: number; buffer?: Buffer; path?: string },
    @Body() body: Record<string, string>,
  ) {
    if (file) file.originalname = fixMultipartText(file.originalname) ?? file.originalname;
    if (body?.title) body.title = fixMultipartText(body.title) ?? body.title;
    return this.service.saveUpload(file, body);
  }

  @Get('/groups')
  listGroups() {
    return this.service.listGroups();
  }

  @Get('/groups/detail')
  groupDetail(@Query('id') id?: string, @Query('group_id') groupId?: string) {
    // Python: Query `id`
    return this.service.getGroupDetail(id || groupId || '');
  }

  @Get('/documents/detail')
  documentDetail(@Query('id') id?: string, @Query('document_id') documentId?: string) {
    // Python: Query `id`
    return this.service.getDocument(id || documentId || '');
  }

  @Get('/documents/chunks')
  chunks(@Query('id') id?: string, @Query('document_id') documentId?: string) {
    return this.service.getChunks(id || documentId || '');
  }

  @Get('/documents/summary')
  summary(@Query('id') id?: string, @Query('document_id') documentId?: string) {
    return this.service.getSummary(id || documentId || '');
  }

  @Post('/documents/check-hash')
  checkHash(@Body() body: { hash?: string }) {
    return this.service.checkHash(body);
  }

  @Post('/documents/process')
  process(
    @Body() body: { document_id?: string; document_ids?: string[]; all_pending?: boolean },
  ) {
    return this.service.processDocuments(body);
  }

  @Post('/web-import')
  async webImport(@Body() body: { url?: string; max_pages?: number }) {
    return this.service.webImport(body);
  }

  @Get('/web-import')
  webImportStatus(
    @Query('batchId') batchIdCamel?: string,
    @Query('batch_id') batchIdSnake?: string,
    @Query('groupId') groupIdCamel?: string,
    @Query('group_id') groupIdSnake?: string,
    @Query('taskId') taskId?: string,
  ) {
    // Python: groupId | taskId | batchId (camelCase)
    return this.service.webImportStatus(
      batchIdCamel || batchIdSnake,
      groupIdCamel || groupIdSnake || taskId,
    );
  }

  @Delete('/groups/delete')
  deleteGroup(@Body() body?: { group_id?: string }, @Query('group_id') groupIdQuery?: string) {
    // Python: DELETE body `{ group_id }`
    return this.service.deleteGroup(body?.group_id || groupIdQuery || '');
  }

  @Delete('/documents/delete')
  deleteDocument(
    @Body() body?: { document_id?: string },
    @Query('document_id') documentIdQuery?: string,
    @Query('id') idQuery?: string,
  ) {
    // Python: DELETE body `{ document_id }`
    return this.service.deleteDocument(body?.document_id || documentIdQuery || idQuery || '');
  }

  @Delete('/documents/batch-delete')
  batchDelete(@Body() body: { document_ids?: string[] }) {
    return this.service.batchDeleteDocuments(body);
  }

  @Delete('/items/delete')
  deleteItems(@Body() body: { document_ids?: string[]; group_ids?: string[] }) {
    return this.service.deleteItems(body);
  }

  @Post('/reset')
  reset(@Body() body: { confirm?: boolean }) {
    return this.service.resetKb(body);
  }

  @Get('/source')
  source(@Query('id') id: string, @Res({ passthrough: true }) res: Response) {
    // Python: FileResponse for ?id=
    const info = this.service.resolveSourceFile(id);
    if (!info || !existsSync(info.filePath)) notFound('Source file not found');
    res.setHeader('Content-Type', info.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(info.fileName || path.basename(info.filePath))}"`,
    );
    return new StreamableFile(createReadStream(info.filePath));
  }

  @Get('/source-folder')
  sourceFolder(@Query('id') id: string) {
    return this.service.sourceFolderForDocument(id);
  }

  @Post('/evidence/extract')
  extractEvidence(@Body() body: { document_id?: string; document_ids?: string[] }) {
    return this.service.extractEvidence(body);
  }

  @Get('/evidence/list')
  listEvidence(@Query() query: Record<string, string | undefined>) {
    return this.service.listEvidence(query);
  }

  @Get('/evidence/:evidence_id')
  getEvidence(@Param('evidence_id') id: string) {
    return this.service.getEvidence(id);
  }

  @Patch('/evidence/:evidence_id')
  patchEvidence(@Param('evidence_id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.patchEvidence(id, body);
  }

  @Delete('/evidence/:evidence_id')
  deleteOneEvidence(@Param('evidence_id') id: string) {
    return this.service.deleteEvidence(id);
  }

  @Delete('/evidence')
  deleteEvidenceBulk(@Body() body: { document_ids?: string[]; ids?: string[] }) {
    // Python: body `{ document_ids: Evidence.id[] }` (legacy field name)
    return this.service.deleteEvidenceBulk(body);
  }

  @Get('/search')
  search(@Query('q') q: string, @Query('limit') limit?: string) {
    return this.service.ragSearch(q, limit ? Number(limit) : undefined);
  }
}
