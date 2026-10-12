import type { schema } from '../db/index.js';
import { parseJson } from '../common/json.js';

type DocRow = typeof schema.kbDocuments.$inferSelect;
type GroupRow = typeof schema.kbGroups.$inferSelect;
type ChunkRow = typeof schema.kbChunks.$inferSelect;
type EvidenceRow = typeof schema.evidence.$inferSelect;

export function mapDocument(row: DocRow) {
  return {
    id: row.id,
    group_id: row.groupId,
    group_type: row.groupType,
    group_hash: row.groupHash,
    title: row.title,
    file_name: row.fileName,
    mime_type: row.mimeType,
    file_size: row.fileSize,
    status: row.status,
    upload_status: row.uploadStatus,
    parse_status: row.parseStatus,
    summarize_status: row.summarizeStatus,
    merge_status: row.mergeStatus,
    error_message: row.errorMessage,
    chunk_count: row.chunkCount,
    progress: row.progress,
    source_type: row.sourceType,
    source_uri: row.sourceUri,
    source_metadata_json: parseJson(row.sourceMetadataJson, null),
    source_file_path: row.sourceFilePath,
    is_duplicate_upload: row.isDuplicateUpload,
    duplicate_of_document_id: row.duplicateOfDocumentId,
    content_text: row.contentText,
    summary_content: row.summaryContent,
    evidence_status: row.evidenceStatus,
    evidence_error: row.evidenceError,
    evidence_extracted_at: row.evidenceExtractedAt,
    evidence_count: row.evidenceCount,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

export function mapGroup(
  row: GroupRow,
  extra?: {
    duplicate_count?: number;
    representative_document_id?: string | null;
    representative_file_name?: string | null;
    representative_mime_type?: string | null;
    representative_file_size?: number | null;
  },
) {
  return {
    id: row.id,
    group_type: row.groupType,
    group_hash: row.groupHash,
    title: row.title,
    root_source_uri: row.rootSourceUri,
    normalized_source_uri: row.normalizedSourceUri,
    source_count: row.sourceCount,
    ready_count: row.readyCount,
    failed_count: row.failedCount,
    processing_count: row.processingCount,
    status: row.status,
    metadata_json: parseJson(row.metadataJson, null),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    duplicate_count: extra?.duplicate_count ?? 0,
    representative_document_id: extra?.representative_document_id ?? null,
    representative_file_name: extra?.representative_file_name ?? null,
    representative_mime_type: extra?.representative_mime_type ?? null,
    representative_file_size: extra?.representative_file_size ?? null,
  };
}

export function mapChunk(row: ChunkRow) {
  return {
    id: row.id,
    document_id: row.documentId,
    chunk_index: row.chunkIndex,
    content: row.content,
    token_count: row.tokenCount,
    page_number: row.pageNumber,
    metadata_json: parseJson(row.metadataJson, null),
  };
}

export function mapEvidence(
  row: EvidenceRow,
  docMeta?: { fileName?: string | null; title?: string | null } | null,
) {
  const sourceLocator = parseJson<Record<string, unknown>>(row.sourceLocator, {});
  const kbDocumentId =
    (typeof sourceLocator.kbDocumentId === 'string' && sourceLocator.kbDocumentId) ||
    row.assetId ||
    null;
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    type: row.type,
    sourceLocator,
    chunkId: row.chunkId,
    assetId: row.assetId,
    tags: parseJson(row.tags, []),
    status: row.status,
    metadata: parseJson(row.metadata, {}),
    createdById: row.createdById,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    // Python list/detail extras used by evidence UI
    kbDocumentId,
    kbDocumentTitle:
      (typeof sourceLocator.kbDocumentTitle === 'string' && sourceLocator.kbDocumentTitle) ||
      docMeta?.title ||
      null,
    kbDocumentFileName: docMeta?.fileName ?? null,
  };
}
