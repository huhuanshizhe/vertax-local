import type { AssetProcessingMeta } from "@/types/knowledge";

export interface AssetUserSummary {
  id: string;
  name: string | null;
  email: string;
}

// ==================== 基础类型 ====================

export type FileCategory = "video" | "image" | "document" | "audio" | "other";

export type AssetStatus = "uploading" | "active" | "archived" | "deleted";

export type AssetPurpose = "knowledge" | "marketing" | "reference";

// ==================== 上传相关 ====================

export interface AssetUploadSession {
  assetId: string;
  presignedUrl: string;
  storageKey: string;
  expiresAt: Date;
}

export interface FileUploadInput {
  originalName: string;
  mimeType: string;
  fileSize: number;
}

export interface UploadProgress {
  assetId: string;
  fileName: string;
  fileSize: number;
  progress: number; // 0-100
  status: "pending" | "uploading" | "confirming" | "completed" | "failed";
  error?: string;
}

// ==================== 查询相关 ====================

export interface AssetFilters {
  search?: string;
  fileCategory?: FileCategory;
  purpose?: AssetPurpose[];
  tags?: string[];
  status?: AssetStatus;
  dateFrom?: Date;
  dateTo?: Date;
}

export interface AssetPagination {
  page: number;
  pageSize: number;
}

export type AssetSortField = "createdAt" | "originalName" | "fileSize" | "fileCategory";
export type SortDirection = "asc" | "desc";

export interface AssetRecord {
  id: string;
  uploadedById: string;
  originalName: string;
  storageKey: string;
  mimeType: string;
  fileSize: bigint;
  extension: string;
  fileCategory: string;
  purpose: string[];
  tags: string[];
  title: string;
  description: string | null;
  metadata: AssetMetadata | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface AssetSort {
  field: AssetSortField;
  direction: SortDirection;
}

// ==================== 响应类型 ====================

export interface AssetWithUploader extends AssetRecord {
  uploadedBy: AssetUserSummary;
}

export interface AssetWithUrls extends AssetWithUploader {
  viewUrl: string;
  thumbnailUrl: string | null;
  downloadUrl?: string;
}

export interface AssetListResponse {
  items: AssetWithUploader[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AssetStats {
  total: number;
  byCategory: Record<FileCategory, number>;
  totalSize: bigint;
  totalSizeFormatted: string;
}

// ==================== 操作输入类型 ====================

export interface UpdateAssetInput {
  title?: string;
  description?: string;
  tags?: string[];
  purpose?: AssetPurpose[];
}

export interface AssetMetadata {
  // 视频
  duration?: number; // 秒
  width?: number;
  height?: number;
  fps?: number;
  // 图片
  // width, height 同上
  // 文档
  pages?: number;
  // 知识处理状态
  processingStatus?: AssetProcessingMeta['processingStatus'];
  processingError?: string;
  processedAt?: string;
  chunkCount?: number;
  sourceUrl?: string;
  // 通用
  [key: string]: unknown;
}

// ==================== 知识引擎扩展 ====================

export interface AssetWithProcessingStatus extends AssetWithUploader {
  processingMeta: AssetProcessingMeta;
}

export interface KnowledgeAssetListResponse {
  items: AssetWithProcessingStatus[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
