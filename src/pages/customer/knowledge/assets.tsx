import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

/**
 * 资料库页面 - 知识引擎主入口
 * 视觉规范：驾驶舱延伸风格
 * - 顶部深蓝舞台容器（与驾驶舱一致）
 * - 工具栏 + 内容区用奶油白卡片
 * - 金色点缀、深蓝按钮
 */

import { Suspense, useState, useEffect, useCallback, useRef } from 'react';
import { 
  Upload, Loader2, RefreshCw, Search as SearchIcon, 
  Grid3X3, List, Sparkles, Database, ChevronRight, Globe, FolderOpen, FileStack,
} from 'lucide-react';
import { KnowledgeAssetCard } from '@/components/knowledge/knowledge-asset-card';
import { KnowledgeGroupCard } from '@/components/knowledge/knowledge-group-card';
import { KnowledgeGroupItemsDialog } from '@/components/knowledge/knowledge-group-items-dialog';
import { DocumentChunkPreview } from '@/components/knowledge/document-chunk-preview';
import { AssetEvidencePreview } from '@/components/knowledge/asset-evidence-preview';
import { ContentSearchBar } from '@/components/knowledge/content-search-bar';
import { EngineHeader, EmptyStateGuide, NextStepBanner } from '@/components/knowledge/engine-header';
import { WebImportDialog } from '@/components/knowledge/web-import-dialog';
import { fetchPythonApi, getKnowledgePipelineStatus, getParserEngineStats, getPythonServiceUrl, type ParserEngineStats } from '@/lib/knowledge/python-client';
import { useEventSource } from '@/lib/realtime/use-event-source';
import type { AssetWithProcessingStatus } from '@/types/assets';
import type { AssetProcessingMeta, AssetProcessingStatus } from '@/types/knowledge';
import type { ChunkListResponse } from '@/types/knowledge';
import type { PipelineStatus } from '@/lib/knowledge/pipeline';

interface KBDocumentDto {
  id: string;
  group_id?: string | null;
  group_type?: string | null;
  group_hash?: string | null;
  title: string;
  file_name?: string | null;
  mime_type?: string | null;
  file_size?: number | null;
  source_type?: string;
  source_uri?: string | null;
  source_metadata_json?: Record<string, unknown> | null;
  is_duplicate_upload?: boolean;
  duplicate_of_document_id?: string | null;
  status: string;
  upload_status?: string;
  parse_status?: string;
  summarize_status?: string;
  merge_status?: string;
  error_message?: string | null;
  chunk_count?: number;
  created_at: string;
  summary_content?: string | null;
  content_text?: string | null;
  evidence_status?: 'untracked' | 'queued' | 'extracting' | 'ready' | 'failed';
  evidence_error?: string | null;
  evidence_count?: number;
  evidence_extracted_at?: string | null;
}

interface KBGroupDto {
  id: string;
  group_type: string;
  group_hash: string;
  title: string;
  root_source_uri?: string | null;
  normalized_source_uri?: string | null;
  source_count: number;
  ready_count: number;
  failed_count: number;
  processing_count: number;
  duplicate_count?: number;
  status: 'pending' | 'processing' | 'ready' | 'failed' | 'partial_failed';
  metadata_json?: Record<string, unknown> | null;
  created_at: string;
  updated_at?: string | null;
  representative_document_id?: string | null;
  representative_file_name?: string | null;
  representative_mime_type?: string | null;
  representative_file_size?: number | null;
}

interface KBGroupDetailDto {
  group: KBGroupDto;
  documents: KBDocumentDto[];
}

interface KBPreparedUploadGroup {
  group_id: string;
  group_hash: string;
  group_type: string;
  title: string;
  source_count: number;
  duplicate: boolean;
}

type UploadCandidate = {
  file: File;
  relativePath?: string;
  originalFilePath?: string;
};

type DirectoryCapableFile = File & {
  webkitRelativePath?: string;
  path?: string;
};

type DroppedFileSystemEntry = FileSystemEntry;
type DroppedFileSystemFileEntry = FileSystemFileEntry;
type DroppedFileSystemDirectoryReader = FileSystemDirectoryReader;
type DroppedFileSystemDirectoryEntry = FileSystemDirectoryEntry;

type DataTransferItemWithEntry = DataTransferItem & {
  webkitGetAsEntry?: () => DroppedFileSystemEntry | null;
};

function isDroppedFileEntry(entry: DroppedFileSystemEntry): entry is DroppedFileSystemFileEntry {
  return entry.isFile;
}

function isDroppedDirectoryEntry(entry: DroppedFileSystemEntry): entry is DroppedFileSystemDirectoryEntry {
  return entry.isDirectory;
}

interface GroupListItem {
  id: string;
  title: string;
  groupType: string;
  status: KBGroupDto['status'];
  sourceCount: number;
  readyCount: number;
  failedCount: number;
  processingCount: number;
  duplicateCount: number;
  rootSourceUri?: string | null;
  createdAt: Date;
  updatedAt: Date;
  metadataJson?: Record<string, unknown> | null;
  representativeFileName?: string | null;
  representativeMimeType?: string | null;
  representativeFileSize?: number | null;
}

type TopLevelListItem =
  | { kind: 'group'; group: GroupListItem }
  | { kind: 'asset'; asset: AssetWithProcessingStatus };

function mapKbStatus(doc: KBDocumentDto): AssetProcessingStatus {
  const status = doc.status;
  const upload = doc.upload_status;
  const parse = doc.parse_status;
  const summarize = doc.summarize_status;

  if (doc.is_duplicate_upload || status === 'duplicate') {
    return 'duplicate';
  }

  if (status === 'failed' || parse === 'failed' || summarize === 'failed') {
    return 'failed';
  }

  if (summarize === 'done' || status === 'ready') {
    return 'ready';
  }

  if (status === 'queued' || parse === 'queued') {
    return 'queued';
  }

  if (
    status === 'pending'
    || status === 'processing'
    || parse === 'processing'
    || (parse === 'done' && (summarize === 'pending' || summarize === 'processing'))
  ) {
    return 'processing';
  }

  if (status === 'uploaded' || upload === 'uploaded' || parse === 'pending') {
    return 'unprocessed';
  }

  return 'processing';
}

function getKbProcessingLabel(doc: KBDocumentDto): string | undefined {
  if (doc.is_duplicate_upload || doc.status === 'duplicate') {
    return undefined;
  }

  if (doc.parse_status === 'queued') {
    return '排队中...';
  }

  if (doc.parse_status === 'processing') {
    return '解析中...';
  }

  if (doc.parse_status === 'done' && (doc.summarize_status === 'pending' || doc.summarize_status === 'processing')) {
    return '总结中...';
  }

  return undefined;
}

function mapKbDocumentToAsset(doc: KBDocumentDto): AssetWithProcessingStatus {
  const createdAt = new Date(doc.created_at || Date.now());
  const isWebDocument = doc.source_type === 'web_page' && !!doc.source_uri;
  return {
    id: doc.id,
    uploadedById: 'kb',
    originalName: doc.file_name || doc.title || '未命名文档',
    storageKey: isWebDocument ? `web://${doc.source_uri}` : `kb://${doc.id}`,
    mimeType: doc.mime_type || 'application/octet-stream',
    fileSize: BigInt(doc.file_size || 0),
    extension: '',
    fileCategory: 'document',
    purpose: [],
    tags: [],
    title: doc.title || doc.file_name || '未命名文档',
    description: null,
    metadata: doc.source_uri ? { sourceUrl: doc.source_uri, sourceType: doc.source_type } : null,
    status: 'active',
    deletedAt: null,
    createdAt,
    updatedAt: createdAt,
    uploadedBy: { id: 'kb', name: 'KB', email: 'kb@local' },
    processingMeta: {
      processingStatus: mapKbStatus(doc),
      processingError: doc.error_message || undefined,
      chunkCount: doc.chunk_count || 0,
      processingLabel: getKbProcessingLabel(doc),
      processingStep: 'kb',
      evidenceStatus: doc.evidence_status || 'untracked',
      evidenceError: doc.evidence_error || undefined,
      evidenceCount: doc.evidence_count || 0,
      evidenceExtractedAt: doc.evidence_extracted_at || undefined,
    },
  } as AssetWithProcessingStatus;
}

function mapKbGroupToListItem(group: KBGroupDto): GroupListItem {
  return {
    id: group.id,
    title: group.title,
    groupType: group.group_type,
    status: group.status,
    sourceCount: group.source_count,
    readyCount: group.ready_count,
    failedCount: group.failed_count,
    processingCount: group.processing_count,
    duplicateCount: group.duplicate_count || 0,
    rootSourceUri: group.root_source_uri,
    createdAt: new Date(group.created_at || Date.now()),
    updatedAt: new Date(group.updated_at || group.created_at || Date.now()),
    metadataJson: group.metadata_json,
    representativeFileName: group.representative_file_name,
    representativeMimeType: group.representative_mime_type,
    representativeFileSize: group.representative_file_size,
  };
}

function matchesGroupStatusFilter(group: GroupListItem, filter: AssetProcessingStatus | 'all') {
  if (filter === 'all') return true;
  if (filter === 'unprocessed') return group.status === 'pending';
  if (filter === 'queued') return group.status === 'processing';
  if (filter === 'processing') return group.status === 'processing';
  if (filter === 'ready') return group.status === 'ready';
  if (filter === 'failed') return group.status === 'failed' || group.status === 'partial_failed';
  if (filter === 'duplicate') return group.duplicateCount > 0;
  return false;
}

function buildGroupSearchText(group: GroupListItem) {
  const metadataItems = Array.isArray(group.metadataJson?.items)
    ? group.metadataJson?.items.map((item) => JSON.stringify(item)).join(' ')
    : '';
  return buildSearchText(
    group.title,
    group.rootSourceUri,
    group.representativeFileName,
    group.duplicateCount > 0 ? '重复上传' : '',
    metadataItems,
  );
}

function matchesAssetStatusFilter(asset: AssetWithProcessingStatus, filter: AssetProcessingStatus | 'all') {
  if (filter === 'all') return true;
  return asset.processingMeta.processingStatus === filter;
}

function buildAssetSearchText(asset: AssetWithProcessingStatus) {
  return buildSearchText(
    asset.originalName,
    asset.title,
    asset.metadata?.sourceUrl,
    asset.processingMeta.processingError,
    asset.processingMeta.processingStatus === 'duplicate' ? '重复上传 duplicate' : '',
  );
}

function buildSearchText(...parts: Array<string | null | undefined>) {
  return parts.filter(Boolean).join(' ').toLowerCase();
}

function compareAssetsByCreatedTimeAndIdDesc(left: AssetWithProcessingStatus, right: AssetWithProcessingStatus) {
  const timeDiff = right.createdAt.getTime() - left.createdAt.getTime();
  if (timeDiff !== 0) {
    return timeDiff;
  }

  return right.id.localeCompare(left.id);
}

function compareTopLevelItemsByCreatedTimeAndIdDesc(left: TopLevelListItem, right: TopLevelListItem) {
  const leftTime = left.kind === 'group' ? left.group.createdAt.getTime() : left.asset.createdAt.getTime();
  const rightTime = right.kind === 'group' ? right.group.createdAt.getTime() : right.asset.createdAt.getTime();
  const timeDiff = rightTime - leftTime;
  if (timeDiff !== 0) {
    return timeDiff;
  }

  const leftId = left.kind === 'group' ? left.group.id : left.asset.id;
  const rightId = right.kind === 'group' ? right.group.id : right.asset.id;
  return rightId.localeCompare(leftId);
}

function buildTopLevelItems(
  documents: KBDocumentDto[],
  groups: GroupListItem[],
): TopLevelListItem[] {
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const docsByGroupId = new Map<string, KBDocumentDto[]>();
  const consumedDocIds = new Set<string>();
  const items: TopLevelListItem[] = [];

  for (const document of documents) {
    if (!document.group_id) {
      continue;
    }
    const groupDocuments = docsByGroupId.get(document.group_id) || [];
    groupDocuments.push(document);
    docsByGroupId.set(document.group_id, groupDocuments);
  }

  for (const group of groups) {
    // 「上传资料」单文件：只展示文件卡片，不展示「单文件」组卡片
    // （勿依赖 representativeFileName：列表接口常不回填该字段，否则会组+文件双卡片）
    const isSingleUploadSelection =
      group.groupType === 'upload_selection' && group.sourceCount <= 1;

    if (isSingleUploadSelection) {
      const document = docsByGroupId.get(group.id)?.[0] || null;
      if (document) {
        items.push({ kind: 'asset', asset: mapKbDocumentToAsset(document) });
        consumedDocIds.add(document.id);
      }
      continue;
    }

    items.push({ kind: 'group', group });
    for (const document of docsByGroupId.get(group.id) || []) {
      consumedDocIds.add(document.id);
    }
  }

  for (const document of documents) {
    if (consumedDocIds.has(document.id)) {
      continue;
    }

    const linkedGroup = document.group_id ? groupsById.get(document.group_id) : undefined;
    if (linkedGroup) {
      // 已有组卡片覆盖的文档不再散落成文件卡片
      continue;
    }

    items.push({ kind: 'asset', asset: mapKbDocumentToAsset(document) });
  }

  return items.sort(compareTopLevelItemsByCreatedTimeAndIdDesc);
}

const STATUS_TABS: Array<{ value: AssetProcessingStatus | 'all'; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'unprocessed', label: '等待处理' },
  { value: 'queued', label: '排队中' },
  { value: 'processing', label: '处理中' },
  { value: 'ready', label: '已就绪' },
  { value: 'failed', label: '失败' },
  { value: 'duplicate', label: '重复上传' },
];

const PAGE_SIZE = 24;
const SUPPORTED_UPLOAD_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx',
  '.mp4', '.mov', '.avi', '.webm', '.mkv', '.m4a', '.mp3', '.wav',
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp',
  '.txt', '.md', '.csv',
] as const;
const SUPPORTED_UPLOAD_ACCEPT = SUPPORTED_UPLOAD_EXTENSIONS.join(',');

function getFileExtension(fileName: string) {
  const index = fileName.lastIndexOf('.');
  return index >= 0 ? fileName.slice(index).toLowerCase() : '';
}

function isSupportedUploadCandidate(candidate: UploadCandidate) {
  return SUPPORTED_UPLOAD_EXTENSIONS.includes(getFileExtension(candidate.file.name) as (typeof SUPPORTED_UPLOAD_EXTENSIONS)[number]);
}

function getRootFolderName(candidates: UploadCandidate[]) {
  const firstRelativePath = candidates.find((candidate) => candidate.relativePath)?.relativePath || '';
  return firstRelativePath ? firstRelativePath.split('/')[0] : '文件夹上传';
}

function normalizeLocalPath(path: string) {
  return path.replace(/\\/g, '/');
}

function getOriginalFilePath(file: File) {
  const bridgedPath = typeof window !== 'undefined' ? window.vertaxDesktop?.getPathForFile?.(file)?.trim() : '';
  if (bridgedPath) {
    return normalizeLocalPath(bridgedPath);
  }

  const originalPath = (file as DirectoryCapableFile).path?.trim();
  return originalPath ? normalizeLocalPath(originalPath) : undefined;
}

function getRootFolderSourcePath(candidates: UploadCandidate[]) {
  const candidate = candidates.find((item) => item.relativePath && item.originalFilePath);
  if (!candidate?.relativePath || !candidate.originalFilePath) {
    return undefined;
  }

  const normalizedFullPath = normalizeLocalPath(candidate.originalFilePath);
  const normalizedRelativePath = candidate.relativePath.replace(/\\/g, '/');
  const rootFolderName = normalizedRelativePath.split('/')[0];
  const suffixWithoutRoot = normalizedRelativePath.startsWith(`${rootFolderName}/`)
    ? normalizedRelativePath.slice(rootFolderName.length + 1)
    : normalizedRelativePath;

  if (!suffixWithoutRoot) {
    return normalizedFullPath.replace(/\/[^/]+$/, '');
  }

  if (!normalizedFullPath.endsWith(suffixWithoutRoot)) {
    return undefined;
  }

  return normalizedFullPath.slice(0, normalizedFullPath.length - suffixWithoutRoot.length).replace(/\/$/, '');
}

function readFileEntry(entry: DroppedFileSystemFileEntry, relativePath?: string) {
  return new Promise<UploadCandidate>((resolve, reject) => {
    entry.file(
      (file) => resolve({ file, relativePath, originalFilePath: getOriginalFilePath(file) }),
      (error) => reject(error),
    );
  });
}

function readDirectoryEntries(reader: DroppedFileSystemDirectoryReader) {
  return new Promise<DroppedFileSystemEntry[]>((resolve, reject) => {
    reader.readEntries(resolve, reject);
  });
}

async function readAllDirectoryEntries(reader: DroppedFileSystemDirectoryReader) {
  const entries: DroppedFileSystemEntry[] = [];

  while (true) {
    const batch = await readDirectoryEntries(reader);
    if (batch.length === 0) {
      break;
    }
    entries.push(...batch);
  }

  return entries;
}

async function collectUploadCandidatesFromEntry(entry: DroppedFileSystemEntry, parentPath = ''): Promise<UploadCandidate[]> {
  if (isDroppedFileEntry(entry)) {
    const relativePath = parentPath ? `${parentPath}/${entry.name}` : undefined;
    return [await readFileEntry(entry, relativePath)];
  }

  if (!isDroppedDirectoryEntry(entry)) {
    return [];
  }

  const nextPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
  const childEntries = await readAllDirectoryEntries(entry.createReader());
  const nestedCandidates = await Promise.all(childEntries.map((childEntry) => collectUploadCandidatesFromEntry(childEntry, nextPath)));
  return nestedCandidates.flat();
}

function dedupeUploadCandidates(candidates: UploadCandidate[]) {
  const seen = new Set<string>();

  return candidates.filter((candidate) => {
    const identity = [
      candidate.relativePath || '',
      candidate.file.name,
      String(candidate.file.size),
      String(candidate.file.lastModified),
    ].join('::');

    if (seen.has(identity)) {
      return false;
    }

    seen.add(identity);
    return true;
  });
}

function buildUploadCandidateIdentity(candidate: Pick<UploadCandidate, 'file' | 'relativePath'>) {
  return [
    candidate.relativePath || '',
    candidate.file.name,
    String(candidate.file.size),
    String(candidate.file.lastModified),
  ].join('::');
}

function mergeOriginalPathsFromDroppedFiles(candidates: UploadCandidate[], droppedFiles: File[]) {
  const pathLookup = new Map<string, string>();

  for (const file of droppedFiles) {
    const originalFilePath = getOriginalFilePath(file);
    if (!originalFilePath) {
      continue;
    }

    const baseIdentity = buildUploadCandidateIdentity({ file, relativePath: undefined });
    pathLookup.set(baseIdentity, originalFilePath);
  }

  return candidates.map((candidate) => {
    if (candidate.originalFilePath) {
      return candidate;
    }

    const relativeIdentity = buildUploadCandidateIdentity(candidate);
    const baseIdentity = buildUploadCandidateIdentity({ file: candidate.file, relativePath: undefined });
    const originalFilePath = pathLookup.get(relativeIdentity) || pathLookup.get(baseIdentity);

    return originalFilePath ? { ...candidate, originalFilePath } : candidate;
  });
}

async function extractUploadCandidatesFromDrop(event: React.DragEvent<HTMLDivElement>): Promise<UploadCandidate[]> {
  const droppedFiles = Array.from(event.dataTransfer.files || []);
  const items = Array.from(event.dataTransfer.items || []) as DataTransferItemWithEntry[];
  const entryItems = items
    .filter((item) => item.kind === 'file')
    .flatMap((item) => {
      const entry = item.webkitGetAsEntry?.();
      return entry ? [entry] : [];
    });

  if (entryItems.length > 0) {
    const directoryEntries = entryItems.filter((entry) => entry.isDirectory);
    const entriesToCollect: DroppedFileSystemEntry[] = directoryEntries.length > 0 ? directoryEntries : entryItems;
    const candidateGroups = await Promise.all(entriesToCollect.map((entry) => collectUploadCandidatesFromEntry(entry)));
    return dedupeUploadCandidates(mergeOriginalPathsFromDroppedFiles(candidateGroups.flat(), droppedFiles));
  }

  return dedupeUploadCandidates(droppedFiles.map((file) => ({ file, originalFilePath: getOriginalFilePath(file) })));
}

function buildPageItems(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const items: Array<number | 'ellipsis'> = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (windowStart > 2) {
    items.push('ellipsis');
  }

  for (let pageNumber = windowStart; pageNumber <= windowEnd; pageNumber += 1) {
    items.push(pageNumber);
  }

  if (windowEnd < totalPages - 1) {
    items.push('ellipsis');
  }

  items.push(totalPages);
  return items;
}

function KnowledgeAssetsPageContent() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const pathname = useLocation().pathname;
  const initialSearch = searchParams?.get('search') ?? '';
  const initialDocId = searchParams?.get('docId') ?? '';
  const [pipelineStatus, setPipelineStatus] = useState<PipelineStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [items, setItems] = useState<TopLevelListItem[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [totalSources, setTotalSources] = useState(0);
  const [search, setSearch] = useState(initialSearch);
  const [docIdFilter, setDocIdFilter] = useState<string>(initialDocId);
  const [docIdFilterLabel, setDocIdFilterLabel] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<AssetProcessingStatus | 'all'>('all');
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [desktopMode, setDesktopMode] = useState(false);
  const [isGeneratingProfile, setIsGeneratingProfile] = useState(false);
  const [isRemoteAnalyzing, setIsRemoteAnalyzing] = useState(false);
  const [hasGeneratedProfile, setHasGeneratedProfile] = useState(false);
  const [readyDocIds, setReadyDocIds] = useState<string[]>([]);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);
  const [previewAssetName, setPreviewAssetName] = useState('');
  const [previewEvidenceAssetId, setPreviewEvidenceAssetId] = useState<string | null>(null);
  const [previewEvidenceAssetName, setPreviewEvidenceAssetName] = useState('');
  const pollingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [webImportOpen, setWebImportOpen] = useState(false);
  const [webImportInitialGroupId, setWebImportInitialGroupId] = useState<string | null>(null);
  const [webImportInitialUrl, setWebImportInitialUrl] = useState<string | null>(null);
  const [webImportInitialGroupType, setWebImportInitialGroupType] = useState<string | null>(null);
  const [webImportInitialTitle, setWebImportInitialTitle] = useState<string | null>(null);
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [groupDialogLoading, setGroupDialogLoading] = useState(false);
  const [groupDialogFailedOnly, setGroupDialogFailedOnly] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<GroupListItem | null>(null);
  const [groupAssets, setGroupAssets] = useState<AssetWithProcessingStatus[]>([]);
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [sourceModalTitle, setSourceModalTitle] = useState('');
  const [sourceModalContent, setSourceModalContent] = useState('');
  const [summaryModalOpen, setSummaryModalOpen] = useState(false);
  const [summaryModalTitle, setSummaryModalTitle] = useState('');
  const [summaryModalContent, setSummaryModalContent] = useState('');
  const [duplicateWarnings, setDuplicateWarnings] = useState<Array<{ fileName: string; existingId: string; createdAt: number }>>([]);
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [selectedGroupAssetIds, setSelectedGroupAssetIds] = useState<string[]>([]);
  const [isBatchDeletingTopLevel, setIsBatchDeletingTopLevel] = useState(false);
  const [isBatchDeletingGroupAssets, setIsBatchDeletingGroupAssets] = useState(false);
  const [parserStats, setParserStats] = useState<ParserEngineStats | null>(null);
  const [parserStatsLoading, setParserStatsLoading] = useState(true);
  const selectedGroupId = selectedGroup?.id ?? null;

  useEffect(() => {
    setDesktopMode(typeof window !== 'undefined' && Boolean(window.vertaxDesktop?.desktopMode));
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      try {
        const stats = await getParserEngineStats();
        if (!cancelled) {
          setParserStats(stats);
          setParserStatsLoading(false);
        }
      } catch (error) {
        if (!cancelled) {
          setParserStats({
            online: false,
            configured: true,
            error: error instanceof Error ? error.message : '加载解析引擎状态失败',
          });
          setParserStatsLoading(false);
        }
      } finally {
        if (!cancelled) {
          timer = setTimeout(poll, 30_000);
        }
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  const loadAssets = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent ?? false;
    if (!silent) {
      setIsLoading(true);
    }

    try {
      const [kbRes, groupRes] = await Promise.all([
        fetchPythonApi('/api/kb/documents'),
        fetchPythonApi('/api/kb/groups'),
      ]);
      const kbDocuments = kbRes.ok
        ? (await kbRes.json() as KBDocumentDto[])
        : [];
      const kbItems: AssetWithProcessingStatus[] = kbDocuments.map(mapKbDocumentToAsset);
      const kbGroups: GroupListItem[] = groupRes.ok
        ? (await groupRes.json() as KBGroupDto[]).map(mapKbGroupToListItem)
        : [];
      const topLevelItems = buildTopLevelItems(kbDocuments, kbGroups);

      const parsedDocIds = kbItems
        .filter((item) => item.processingMeta.processingStatus === 'ready')
        .map((item) => item.id);
      setReadyDocIds(parsedDocIds);

      let companyProfileHasContent = false;
      try {
        const profileRes = await fetchPythonApi('/api/company-profile/current');
        if (profileRes.ok) {
          const profile = await profileRes.json() as {
            companyName?: string | null;
            companyIntro?: string | null;
            coreProducts?: unknown[];
          };
          companyProfileHasContent = !!(
            profile.companyName ||
            profile.companyIntro ||
            (Array.isArray(profile.coreProducts) && profile.coreProducts.length > 0)
          );
        }
      } catch {
        // silent
      }
      setHasGeneratedProfile(companyProfileHasContent);

      let unifiedPipelineStatus: PipelineStatus | null = null;
      try {
        unifiedPipelineStatus = await getKnowledgePipelineStatus();
      } catch {
        unifiedPipelineStatus = null;
      }

      const searched = search
        ? topLevelItems.filter((item) => item.kind === 'group'
          ? buildGroupSearchText(item.group).includes(search.toLowerCase())
          : buildAssetSearchText(item.asset).includes(search.toLowerCase()))
        : topLevelItems;

      // docId 唯一定位过滤：保留 id===docIdFilter 的 asset，或包含该 doc 的 group
      let docFiltered = searched;
      if (docIdFilter) {
        const targetDoc = kbDocuments.find((d) => d.id === docIdFilter);
        const targetGroupId = targetDoc?.group_id ?? null;
        docFiltered = searched.filter((item) => {
          if (item.kind === 'asset') return item.asset.id === docIdFilter;
          if (item.kind === 'group') return targetGroupId !== null && item.group.id === targetGroupId;
          return false;
        });
        // 设置标签（用于顶部提示条）
        if (targetDoc) {
          setDocIdFilterLabel(targetDoc.file_name || targetDoc.title || '来源文档');
        } else if (!docIdFilterLabel) {
          setDocIdFilterLabel('来源文档已不存在');
        }
      }

      const filtered = docFiltered.filter((item) => item.kind === 'group'
        ? matchesGroupStatusFilter(item.group, statusFilter)
        : matchesAssetStatusFilter(item.asset, statusFilter));

      const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      const safePage = Math.min(page, totalPages);
      const start = (safePage - 1) * PAGE_SIZE;
      const paged = filtered.slice(start, start + PAGE_SIZE);

      if (safePage !== page) {
        setPage(safePage);
      }

      setItems(paged);
      setTotalItems(filtered.length);
      setTotalSources(kbDocuments.length);
      setPipelineStatus(unifiedPipelineStatus);

      setSelectedGroup((currentGroup) => {
        if (!currentGroup) {
          return currentGroup;
        }

        const matchingGroup = kbGroups.find((group) => group.id === currentGroup.id) || null;
        if (!matchingGroup) {
          setGroupDialogOpen(false);
          setGroupDialogLoading(false);
          setGroupAssets([]);
          return null;
        }

        return matchingGroup;
      });
    } catch { /* silent */ }
    finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, [page, search, statusFilter, docIdFilter, docIdFilterLabel]);

  const openGroupDialog = useCallback(async (groupId: string, failedOnly = false, options?: { silent?: boolean }) => {
    const silent = options?.silent ?? false;
    setGroupDialogOpen(true);
    setGroupDialogFailedOnly(failedOnly);
    if (!silent) {
      setGroupDialogLoading(true);
    }

    try {
      const res = await fetchPythonApi(`/api/kb/groups/detail?id=${groupId}`);
      if (!res.ok) throw new Error('加载资料组失败');
      const payload = await res.json() as KBGroupDetailDto;
      setSelectedGroup(mapKbGroupToListItem(payload.group));
      setGroupAssets(payload.documents.map(mapKbDocumentToAsset).sort(compareAssetsByCreatedTimeAndIdDesc));
      setSelectedGroupAssetIds([]);
    } catch {
      if (!silent) {
        setSelectedGroup(null);
        setGroupAssets([]);
        setSelectedGroupAssetIds([]);
      }
    } finally {
      if (!silent) {
        setGroupDialogLoading(false);
      }
    }
  }, []);

  const _openWebImportProgress = useCallback((groupId: string, rootSourceUri?: string | null) => {
    setWebImportInitialGroupId(groupId);
    setWebImportInitialUrl(rootSourceUri || null);
    setWebImportInitialGroupType('web_import');
    setWebImportInitialTitle(null);
    setWebImportOpen(true);
  }, []);

  const openGroupProgress = useCallback((groupId: string, groupType: string, title: string, rootSourceUri?: string | null) => {
    setWebImportInitialGroupId(groupId);
    setWebImportInitialUrl(rootSourceUri || null);
    setWebImportInitialGroupType(groupType);
    setWebImportInitialTitle(title);
    setWebImportOpen(true);
  }, []);

  const handleOpenFolder = useCallback(async (sourceFolderPath: string | null, title: string) => {
    if (typeof window === 'undefined' || !window.vertaxDesktop?.desktopMode) {
      return;
    }

    if (!sourceFolderPath) {
      window.alert(`“${title}”缺少原始文件夹路径`);
      return;
    }

    try {
      const result = await window.vertaxDesktop.openPath(sourceFolderPath);
      if (!result?.ok) {
        throw new Error(result?.error || 'OPEN_PATH_FAILED');
      }
    } catch (error) {
      console.error('[Open source folder]', error);
      window.alert('打开源文件夹失败，请稍后重试');
    }
  }, []);

  const handleGenerateOrUpdateProfile = async () => {
    if (readyDocIds.length === 0) {
      window.alert('请先完成至少一个文档的解析入库，再生成企业档案。');
      return;
    }

    setIsGeneratingProfile(true);
    try {
      const res = await fetchPythonApi('/api/company-profile/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document_ids: readyDocIds }),
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => null) as { detail?: string; error?: string } | null;
        throw new Error(payload?.detail || payload?.error || '企业档案生成失败');
      }
      setHasGeneratedProfile(true);
      await loadAssets();
      window.location.href = '/customer/knowledge/company';
    } catch (error) {
      window.alert(error instanceof Error ? error.message : '企业档案生成失败');
    } finally {
      setIsGeneratingProfile(false);
    }
  };

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  // 订阅企业档案更新状态 SSE，实现与 company 页同步的 loading 状态
  useEventSource<{
    type: string;
    updateStatus: { isAnalyzing: boolean; startedAt: string | null; error: string | null };
  }>({
    url: getPythonServiceUrl('/api/company-profile/update-status/stream?profileKey=default'),
    onMessage: (payload) => {
      setIsRemoteAnalyzing(Boolean(payload.updateStatus?.isAnalyzing));
      if (payload.type === 'completed' || payload.type === 'failed' || payload.type === 'expired') {
        void loadAssets({ silent: true });
      }
    },
  });

  useEffect(() => {
    const hasProcessingItems = items.some((item) => item.kind === 'group'
      ? item.group.status === 'pending' || item.group.status === 'processing'
      : item.asset.processingMeta.processingStatus === 'processing' || item.asset.processingMeta.processingStatus === 'unprocessed');
    if (!hasProcessingItems) {
      if (pollingTimerRef.current) clearInterval(pollingTimerRef.current);
      pollingTimerRef.current = null;
      return;
    }

    if (pollingTimerRef.current) return;

    pollingTimerRef.current = setInterval(() => {
      void loadAssets({ silent: true });
      if (groupDialogOpen && selectedGroupId) {
        void openGroupDialog(selectedGroupId, groupDialogFailedOnly, { silent: true });
      }
    }, 4000);

    return () => {
      if (pollingTimerRef.current) {
        clearInterval(pollingTimerRef.current);
        pollingTimerRef.current = null;
      }
    };
  }, [groupDialogFailedOnly, groupDialogOpen, items, loadAssets, openGroupDialog, selectedGroupId]);

  // 清除 docId 过滤（用户改变其他过滤条件时调用），同时把 URL 中的 ?docId 去掉
  const clearDocIdFilter = useCallback(() => {
    setDocIdFilter('');
    setDocIdFilterLabel('');
    if (searchParams?.get('docId')) {
      const next = new URLSearchParams(searchParams.toString());
      next.delete('docId');
      const qs = next.toString();
      navigate(qs ? `${pathname}?${qs}` : pathname, { replace: true });
    }
  }, [navigate, pathname, searchParams]);

  const handleSearch = useCallback((q: string) => {
    setSearch(q);
    setPage(1);
    if (docIdFilter) clearDocIdFilter();
  }, [docIdFilter, clearDocIdFilter]);
  const handleViewChunks = (assetId: string, assetName: string) => {
    setPreviewAssetId(assetId);
    setPreviewAssetName(assetName);
  };

  const handleViewEvidences = (assetId: string, assetName: string) => {
    setPreviewEvidenceAssetId(assetId);
    setPreviewEvidenceAssetName(assetName);
  };

  const loadPreviewChunks = useCallback(async (assetId: string, currentPage: number): Promise<ChunkListResponse> => {
    const res = await fetchPythonApi(`/api/kb/documents/chunks?id=${assetId}`);
    if (!res.ok) {
      const text = await res.text();
      throw new Error(text || '加载分片失败');
    }

    const rows = await res.json() as Array<{
      id: string;
      content: string;
      chunk_index: number;
      page_number: number | null;
      token_count: number | null;
    }>;

    const pageSize = 10;
    const start = (currentPage - 1) * pageSize;
    const pageRows = rows.slice(start, start + pageSize);

    return {
      items: pageRows.map((r) => ({
        id: r.id,
        content: r.content,
        chunkIndex: r.chunk_index,
        pageNumber: r.page_number,
        charStart: null,
        charEnd: null,
        tokenCount: r.token_count,
      })),
      total: rows.length,
      page: currentPage,
      pageSize,
      totalPages: Math.max(1, Math.ceil(rows.length / pageSize)),
    };
  }, []);

  const _handleViewSourceContent = useCallback(async (documentId: string, assetName: string) => {
    const res = await fetchPythonApi(`/api/kb/documents/detail?id=${documentId}`);
    if (!res.ok) return;
    const doc = await res.json() as KBDocumentDto;
    setSourceModalTitle(`${assetName} - 原文`);
    setSourceModalContent(doc.content_text || '暂无解析原文');
    setSourceModalOpen(true);
  }, []);

  const handleViewSummary = useCallback(async (documentId: string, assetName: string) => {
    const res = await fetchPythonApi(`/api/kb/documents/summary?id=${documentId}`);
    if (!res.ok) {
      setSummaryModalTitle(`${assetName} - 总结`);
      setSummaryModalContent('总结加载失败，请稍后重试');
      setSummaryModalOpen(true);
      return;
    }
    const data = await res.json() as { summary_content?: string | null };
    setSummaryModalTitle(`${assetName} - 总结`);
    setSummaryModalContent(data.summary_content || '暂无总结内容');
    setSummaryModalOpen(true);
  }, []);

  const handleViewSourceFile = useCallback((documentId: string) => {
    window.open(getPythonServiceUrl(`/api/kb/source?id=${documentId}`), '_blank');
  }, []);

  const handleViewSourceFolder = useCallback(async (documentId: string) => {
    if (typeof window === 'undefined' || !window.vertaxDesktop?.desktopMode) {
      return;
    }

    try {
      const res = await fetchPythonApi(`/api/kb/source-folder?id=${documentId}`);
      if (!res.ok) {
        throw new Error('源文件夹定位失败');
      }

      const payload = await res.json() as { filePath?: string; folderPath?: string };
      if (payload.filePath) {
        const result = await window.vertaxDesktop.showItemInFolder(payload.filePath);
        if (result?.ok) {
          return;
        }
      }

      if (payload.folderPath) {
        await window.vertaxDesktop.openPath(payload.folderPath);
      }
    } catch (error) {
      console.error('[View source folder]', error);
      window.alert('打开文件失败，请稍后重试');
    }
  }, []);

  const handleDeleteAsset = useCallback(async (assetId: string) => {
    try {
      const res = await fetchPythonApi('/api/kb/items/delete', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ document_ids: [assetId], group_ids: [] }),
      });
      if (!res.ok) throw new Error('删除失败');
      setSelectedAssetIds((current) => current.filter((id) => id !== assetId));
      setSelectedGroupAssetIds((current) => current.filter((id) => id !== assetId));
      await loadAssets();
      if (groupDialogOpen && selectedGroupId) {
        await openGroupDialog(selectedGroupId, groupDialogFailedOnly, { silent: true });
      }
    } catch (err) {
      console.error('[Delete asset]', err);
    }
  }, [groupDialogFailedOnly, groupDialogOpen, loadAssets, openGroupDialog, selectedGroupId]);

  const handleDeleteGroup = useCallback(async (groupId: string) => {
    try {
      const res = await fetchPythonApi('/api/kb/items/delete', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ document_ids: [], group_ids: [groupId] }),
      });
      if (!res.ok) throw new Error('删除资料组失败');
      setSelectedGroupIds((current) => current.filter((id) => id !== groupId));
      if (selectedGroupId === groupId) {
        setGroupDialogOpen(false);
        setGroupDialogLoading(false);
        setSelectedGroup(null);
        setGroupAssets([]);
        setSelectedGroupAssetIds([]);
      }
      await loadAssets();
    } catch (err) {
      console.error('[Delete group]', err);
    }
  }, [loadAssets, selectedGroupId]);

  const handleToggleTopLevelAssetSelect = useCallback((assetId: string, nextSelected: boolean) => {
    setSelectedAssetIds((current) => nextSelected ? Array.from(new Set([...current, assetId])) : current.filter((id) => id !== assetId));
  }, []);

  const handleToggleTopLevelGroupSelect = useCallback((groupId: string, nextSelected: boolean) => {
    setSelectedGroupIds((current) => nextSelected ? Array.from(new Set([...current, groupId])) : current.filter((id) => id !== groupId));
  }, []);

  const handleSelectAllTopLevel = useCallback((nextSelected: boolean) => {
    const assetIdsOnPage = items.filter((item): item is Extract<TopLevelListItem, { kind: 'asset' }> => item.kind === 'asset').map((item) => item.asset.id);
    const groupIdsOnPage = items.filter((item): item is Extract<TopLevelListItem, { kind: 'group' }> => item.kind === 'group').map((item) => item.group.id);
    setSelectedAssetIds((current) => nextSelected ? Array.from(new Set([...current, ...assetIdsOnPage])) : current.filter((id) => !assetIdsOnPage.includes(id)));
    setSelectedGroupIds((current) => nextSelected ? Array.from(new Set([...current, ...groupIdsOnPage])) : current.filter((id) => !groupIdsOnPage.includes(id)));
  }, [items]);

  const handleToggleGroupAssetSelect = useCallback((assetId: string, nextSelected: boolean) => {
    setSelectedGroupAssetIds((current) => nextSelected ? Array.from(new Set([...current, assetId])) : current.filter((id) => id !== assetId));
  }, []);

  const handleSelectAllGroupAssets = useCallback((assetIds: string[], nextSelected: boolean) => {
    setSelectedGroupAssetIds((current) => nextSelected ? Array.from(new Set([...current, ...assetIds])) : current.filter((id) => !assetIds.includes(id)));
  }, []);

  const handleBatchDeleteTopLevel = useCallback(async () => {
    if (selectedAssetIds.length === 0 && selectedGroupIds.length === 0) {
      return;
    }
    const confirmed = window.confirm(`确认批量删除已选资料吗？\n\n资料卡片 ${selectedAssetIds.length} 个，资料组 ${selectedGroupIds.length} 个。\n此操作会同时删除片段和关联证据，且不可恢复。`);
    if (!confirmed) {
      return;
    }

    setIsBatchDeletingTopLevel(true);
    try {
      const res = await fetchPythonApi('/api/kb/items/delete', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ document_ids: selectedAssetIds, group_ids: selectedGroupIds }),
      });
      if (!res.ok) throw new Error('批量删除失败');
      setSelectedAssetIds([]);
      setSelectedGroupIds([]);
      await loadAssets();
      if (groupDialogOpen && selectedGroupId) {
        await openGroupDialog(selectedGroupId, groupDialogFailedOnly, { silent: true });
      }
    } catch (error) {
      console.error('[Batch delete top level]', error);
      window.alert('批量删除失败，请稍后重试');
    } finally {
      setIsBatchDeletingTopLevel(false);
    }
  }, [groupDialogFailedOnly, groupDialogOpen, loadAssets, openGroupDialog, selectedAssetIds, selectedGroupId, selectedGroupIds]);

  const handleBatchDeleteGroupAssets = useCallback(async (assetIds: string[]) => {
    if (assetIds.length === 0) {
      return;
    }
    const confirmed = window.confirm(`确认删除当前组内选中的 ${assetIds.length} 份资料吗？\n\n此操作会同时删除片段和关联证据，且不可恢复。`);
    if (!confirmed) {
      return;
    }

    setIsBatchDeletingGroupAssets(true);
    try {
      const res = await fetchPythonApi('/api/kb/documents/batch-delete', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ document_ids: assetIds }),
      });
      if (!res.ok) throw new Error('组内批量删除失败');
      setSelectedGroupAssetIds([]);
      await loadAssets({ silent: true });
      if (selectedGroupId) {
        await openGroupDialog(selectedGroupId, groupDialogFailedOnly, { silent: true });
      }
    } catch (error) {
      console.error('[Batch delete group assets]', error);
      window.alert('组内批量删除失败，请稍后重试');
    } finally {
      setIsBatchDeletingGroupAssets(false);
    }
  }, [groupDialogFailedOnly, loadAssets, openGroupDialog, selectedGroupId]);

  const uploadSelectedFiles = useCallback(async (
    candidates: UploadCandidate[],
    options: {
      groupType: 'upload_selection' | 'folder_upload';
      rootFolderName?: string | null;
      rootFolderSourcePath?: string | null;
    },
  ) => {
    if (candidates.length === 0) return;

    const supportedCandidates = candidates.filter(isSupportedUploadCandidate);
    const skippedCount = candidates.length - supportedCandidates.length;

    if (supportedCandidates.length === 0) {
      setUploadProgress(skippedCount > 0 ? `没有可上传的支持格式，已跳过 ${skippedCount} 个文件` : '未选择任何文件');
      setTimeout(() => setUploadProgress(null), 4000);
      return;
    }

    setIsUploading(true);
    setUploadProgress(
      options.groupType === 'folder_upload'
        ? `正在上传文件夹（${supportedCandidates.length} 个文件）${skippedCount > 0 ? `，已跳过 ${skippedCount} 个不支持文件` : ''}`
        : `正在上传 ${supportedCandidates.length} 个文件${skippedCount > 0 ? `，已跳过 ${skippedCount} 个不支持文件` : ''}`,
    );

    try {
      const prepareRes = await fetchPythonApi('/api/kb/groups/prepare-upload', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          group_type: options.groupType,
          root_folder_name: options.rootFolderName || undefined,
          root_source_path: options.rootFolderSourcePath || undefined,
          items: supportedCandidates.map(({ file, relativePath }) => ({
            name: file.name,
            size: file.size,
            last_modified: file.lastModified,
            relative_path: relativePath || undefined,
          })),
        }),
      });

      if (!prepareRes.ok) {
        const errorText = await prepareRes.text();
        throw new Error(`创建上传组失败: ${errorText}`);
      }

      const groupPayload = await prepareRes.json() as KBPreparedUploadGroup;
      if (groupPayload.duplicate) {
        setUploadProgress(options.groupType === 'folder_upload' ? '该文件夹组已存在，已打开当前进度' : '该文件组已存在，已打开当前进度');
        setTimeout(() => setUploadProgress(null), 3000);
        await loadAssets();
        if (groupPayload.group_type === 'folder_upload' || groupPayload.source_count > 1) {
          openGroupProgress(groupPayload.group_id, groupPayload.group_type, groupPayload.title);
        }
        return;
      }

      let createdUploads = 0;
      let duplicateUploads = 0;

      for (let i = 0; i < supportedCandidates.length; i++) {
        const { file, relativePath } = supportedCandidates[i];
        setUploadProgress(`上传中 (${i + 1}/${supportedCandidates.length}): ${file.name}`);

        const form = new FormData();
        form.append('file', file);
        form.append('title', file.name.replace(/\.[^.]+$/, ''));
        form.append('group_id', groupPayload.group_id);
        form.append('group_hash', groupPayload.group_hash);
        form.append('group_type', groupPayload.group_type);
        form.append('group_title', groupPayload.title);
        form.append('group_source_count', String(groupPayload.source_count));
        if (relativePath) {
          form.append('relative_path', relativePath);
        }
        if (options.rootFolderName) {
          form.append('root_folder_name', options.rootFolderName);
        }
        if (options.rootFolderSourcePath) {
          form.append('root_source_path', options.rootFolderSourcePath);
        }

        const uploadRes = await fetchPythonApi('/api/kb/upload', {
          method: 'POST',
          body: form,
        });

        if (!uploadRes.ok) {
          const errorText = await uploadRes.text();
          throw new Error(`KB 上传失败: ${errorText}`);
        }

        const payload = await uploadRes.json() as {
          ok?: boolean;
          documentId?: string;
          queued?: boolean;
          duplicate?: boolean;
          fileName?: string;
          duplicateOfDocumentId?: string;
        };
        if (payload.duplicate) {
          setDuplicateWarnings(prev => [
            ...prev,
            { fileName: file.name, existingId: payload.duplicateOfDocumentId || payload.documentId || '', createdAt: Date.now() },
          ]);
          duplicateUploads += 1;
        }
        if (payload.documentId) {
          createdUploads += 1;
          if (!payload.duplicate) {
          }
        }
      }

      if (createdUploads === 0 && groupPayload.group_id) {
        await fetchPythonApi('/api/kb/groups/delete', {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ group_id: groupPayload.group_id }),
        });
        setUploadProgress('上传未创建任何资料，请重试');
        setTimeout(() => setUploadProgress(null), 4000);
        await loadAssets();
        return;
      }

      setUploadProgress(
        options.groupType === 'folder_upload'
          ? `文件夹已上传${duplicateUploads > 0 ? `，其中 ${duplicateUploads} 个为重复上传` : ''}${skippedCount > 0 ? `，已跳过 ${skippedCount} 个不支持文件` : ''}${createdUploads - duplicateUploads > 0 ? '，其余正在后台解析...' : ''}`
          : `${groupPayload.source_count > 1 ? '文件组' : '文件'}已上传${duplicateUploads > 0 ? `，其中 ${duplicateUploads} 个为重复上传` : ''}${skippedCount > 0 ? `，已跳过 ${skippedCount} 个不支持文件` : ''}${createdUploads - duplicateUploads > 0 ? '，其余正在后台解析...' : ''}`,
      );
      setTimeout(() => setUploadProgress(null), 3000);
      await loadAssets();

      if (options.groupType === 'folder_upload' || groupPayload.source_count > 1) {
        openGroupProgress(groupPayload.group_id, groupPayload.group_type, groupPayload.title);
      }
    } catch (err) {
      console.error('[Asset Upload] Error:', err);
      const errorMsg = err instanceof Error ? err.message : '未知错误';
      setUploadProgress(`上传失败: ${errorMsg}`);
      setTimeout(() => setUploadProgress(null), 5000);
    } finally {
      setIsUploading(false);
    }
  }, [loadAssets, openGroupProgress]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      await uploadSelectedFiles(Array.from(files).map((file) => ({ file, originalFilePath: getOriginalFilePath(file) })), { groupType: 'upload_selection' });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFolderSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const candidates = Array.from(files).map((file) => {
      const relativePath = (file as DirectoryCapableFile).webkitRelativePath?.replace(/\\/g, '/') || undefined;
      return { file, relativePath, originalFilePath: getOriginalFilePath(file) };
    });

    try {
      await uploadSelectedFiles(candidates, {
        groupType: 'folder_upload',
        rootFolderName: getRootFolderName(candidates),
        rootFolderSourcePath: getRootFolderSourcePath(candidates),
      });
    } finally {
      if (folderInputRef.current) folderInputRef.current.value = '';
    }
  };

  const handleDropzoneDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (isUploading) {
      return;
    }
    setIsDragOver(true);
  }, [isUploading]);

  const handleDropzoneDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setIsDragOver(false);
  }, []);

  const handleDropzoneDrop = useCallback(async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);

    if (isUploading) {
      return;
    }

    const candidates = await extractUploadCandidatesFromDrop(event);
    if (candidates.length === 0) {
      setUploadProgress('未检测到可上传文件');
      setTimeout(() => setUploadProgress(null), 3000);
      return;
    }

    const hasDirectoryStructure = candidates.some((candidate) => candidate.relativePath);
    await uploadSelectedFiles(candidates, hasDirectoryStructure
      ? {
          groupType: 'folder_upload',
          rootFolderName: getRootFolderName(candidates),
          rootFolderSourcePath: getRootFolderSourcePath(candidates),
        }
      : { groupType: 'upload_selection' });
  }, [isUploading, uploadSelectedFiles]);

  const handleProcessAsset = async (assetId: string): Promise<AssetProcessingMeta> => {
    try {
      const res = await fetchPythonApi('/api/kb/documents/process', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ document_id: assetId }),
      });
      if (!res.ok) {
        let errorMessage = 'KB 处理任务提交失败';
        try {
          const payload = await res.json() as { detail?: string };
          if (payload.detail) {
            errorMessage = payload.detail;
          }
        } catch {
          const text = await res.text();
          if (text) {
            errorMessage = text;
          }
        }
        throw new Error(errorMessage);
      }
      await loadAssets({ silent: true });
      if (groupDialogOpen && selectedGroupId) {
        await openGroupDialog(selectedGroupId, groupDialogFailedOnly, { silent: true });
      }
      return {
        processingStatus: 'queued',
        processingStep: 'kb',
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'KB 处理任务提交失败';
      window.alert(message);
      return {
        processingStatus: 'failed',
        processingError: message,
      };
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const pageItems = buildPageItems(page, totalPages);
  const selectedTopLevelCount = selectedAssetIds.length + selectedGroupIds.length;
  const allTopLevelSelected = items.length > 0 && items.every((item) => item.kind === 'group' ? selectedGroupIds.includes(item.group.id) : selectedAssetIds.includes(item.asset.id));
  const showUploadProgressInDropzone = isUploading && Boolean(uploadProgress);

  return (
    <div className="space-y-0">
      {/* Pipeline步进条（保持原有逻辑） */}
      {pipelineStatus && (
        <EngineHeader
          title="资料库"
          description="上传企业资料，系统自动解析提取文本内容"
          steps={pipelineStatus.steps}
          counts={pipelineStatus.counts}
          currentStep={pipelineStatus.currentStep}
          processingHintLabel="个文件/网页处理中"
          primaryAction={{
            label: hasGeneratedProfile ? '更新企业档案' : '生成企业档案',
            onClick: handleGenerateOrUpdateProfile,
            loading: isGeneratingProfile || isRemoteAnalyzing,
            disabled: readyDocIds.length === 0 || isGeneratingProfile || isRemoteAnalyzing,
            hint: readyDocIds.length === 0 ? '请先完成解析入库' : undefined,
            icon: 'upload',
            confirm: {
              title: hasGeneratedProfile ? '确认更新企业档案' : '确认生成企业档案',
              message: hasGeneratedProfile
                ? `将基于当前资料重新生成企业档案，并覆盖现有内容。\n\n已解析文档：${readyDocIds.length} 份`
                : `将基于当前资料生成企业档案。\n\n已解析文档：${readyDocIds.length} 份`,
              confirmText: hasGeneratedProfile ? '确认更新' : '确认生成',
              cancelText: '再想想',
            },
          }}
        />
      )}

      <div className="p-5 space-y-4">

        {/* ═══════════════════════════════════════════
            顶部深蓝舞台区 —— 上传指令台
        ═══════════════════════════════════════════ */}
        <div
          className="relative rounded-2xl overflow-hidden"
          style={{
            background: 'linear-gradient(135deg, #0B1220 0%, #0A1018 60%, #0D1525 100%)',
            boxShadow: '0 8px 32px -8px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.03)',
          }}
        >
          {/* 金色光晕 */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: 'radial-gradient(ellipse 70% 60% at 50% -20%, rgba(212,175,55,0.14) 0%, transparent 65%)',
            }}
          />

          <div className="relative z-10 px-6 py-5 flex flex-wrap items-center gap-4 xl:flex-nowrap xl:gap-5">
            {/* 图标 */}
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background: 'rgba(212,175,55,0.12)',
                border: '1px solid rgba(212,175,55,0.3)',
              }}
            >
              <Database size={20} style={{ color: '#D4AF37' }} />
            </div>

            {/* 文案 */}
            <div className="min-w-0 flex-1 basis-[280px] xl:basis-auto">
              <div className="flex flex-wrap items-center gap-2 mb-0.5">
                <Sparkles size={13} style={{ color: '#D4AF37' }} />
                <span className="text-xs font-semibold tracking-widest uppercase" style={{ color: '#D4AF37' }}>
                  企业知识资料库
                </span>
                <span
                  className="text-[10px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap"
                  style={{
                    background: 'rgba(212,175,55,0.15)',
                    border: '1px solid rgba(212,175,55,0.25)',
                    color: '#D4AF37CC',
                  }}
                >
                  {totalSources} 个源
                </span>
                {(() => {
                  const online = parserStats?.online === true;
                  const checking = parserStatsLoading && !parserStats;
                  const label = checking
                    ? '解析引擎检测中'
                    : online
                      ? '解析引擎运行中'
                      : parserStats?.configured === false
                        ? '解析引擎未配置'
                        : '解析引擎不可用';
                  const tip = online
                    ? [parserStats?.hostname, parserStats?.mode, parserStats?.timestamp]
                        .filter(Boolean)
                        .join(' · ')
                    : parserStats?.error || label;
                  const color = checking
                    ? 'rgba(255,255,255,0.55)'
                    : online
                      ? '#22C55E'
                      : '#F59E0B';
                  const bg = checking
                    ? 'rgba(255,255,255,0.06)'
                    : online
                      ? 'rgba(34,197,94,0.12)'
                      : 'rgba(245,158,11,0.12)';
                  const border = checking
                    ? 'rgba(255,255,255,0.12)'
                    : online
                      ? 'rgba(34,197,94,0.28)'
                      : 'rgba(245,158,11,0.28)';
                  return (
                    <span
                      className="inline-flex items-center gap-1.5 text-[10px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap"
                      style={{ background: bg, border: `1px solid ${border}`, color }}
                      title={tip}
                    >
                      {checking || (!online && parserStatsLoading) ? (
                        <Loader2 size={10} className="animate-spin" />
                      ) : (
                        <span
                          className="inline-block w-1.5 h-1.5 rounded-full"
                          style={{
                            background: color,
                            boxShadow: online ? `0 0 6px ${color}` : undefined,
                          }}
                        />
                      )}
                      {label}
                    </span>
                  );
                })()}
              </div>
              <p className="text-sm" style={{ color: 'rgba(255,255,255,0.45)' }}>
                支持 PDF、Word、PPT、Excel、MP4/MOV/AVI 视频 · 单文件最大 50MB · 上传后自动解析
              </p>
            </div>

            {/* 上传按钮 + 网站智采 */}
            <div className="flex w-full flex-wrap items-center justify-start gap-3 xl:w-auto xl:flex-nowrap xl:justify-end xl:shrink-0">
              <button
                onClick={() => {
                  setWebImportInitialGroupId(null);
                  setWebImportInitialUrl(null);
                  setWebImportInitialGroupType('web_import');
                  setWebImportInitialTitle(null);
                  setWebImportOpen(true);
                }}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all whitespace-nowrap"
                style={{
                  background: 'transparent',
                  color: '#D4AF37',
                  border: '1.5px solid rgba(212,175,55,0.45)',
                  boxShadow: '0 0 16px -4px rgba(212,175,55,0.2)',
                }}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLButtonElement).style.background = 'rgba(212,175,55,0.1)';
                  (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(212,175,55,0.7)';
                  (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 0 24px -4px rgba(212,175,55,0.35)';
                  (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(-1px)';
                }}
                onMouseLeave={e => {
                  (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
                  (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(212,175,55,0.45)';
                  (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 0 16px -4px rgba(212,175,55,0.2)';
                  (e.currentTarget as HTMLButtonElement).style.transform = '';
                }}
              >
                <Globe size={15} />
                网站智采
              </button>
              <button
                onClick={() => folderInputRef.current?.click()}
                disabled={isUploading}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all disabled:opacity-50 whitespace-nowrap"
                style={{
                  background: 'rgba(212,175,55,0.1)',
                  color: '#D4AF37',
                  border: '1px solid rgba(212,175,55,0.28)',
                }}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLButtonElement).style.background = 'rgba(212,175,55,0.16)';
                  (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(-1px)';
                }}
                onMouseLeave={e => {
                  (e.currentTarget as HTMLButtonElement).style.background = 'rgba(212,175,55,0.1)';
                  (e.currentTarget as HTMLButtonElement).style.transform = '';
                }}
              >
                <FolderOpen size={15} />
                上传文件夹
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all disabled:opacity-50 whitespace-nowrap"
                style={{
                  background: '#D4AF37',
                  color: '#0B1220',
                  boxShadow: '0 4px 16px -2px rgba(212,175,55,0.35)',
                }}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 6px 20px -2px rgba(212,175,55,0.5)';
                  (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(-1px)';
                }}
                onMouseLeave={e => {
                  (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 4px 16px -2px rgba(212,175,55,0.35)';
                  (e.currentTarget as HTMLButtonElement).style.transform = '';
                }}
              >
                {isUploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                上传资料
              </button>
            </div>
          </div>

          {/* 底部拖拽区 */}
          <div
            className="mx-5 mb-5 rounded-xl transition-all"
            style={{
              border: isDragOver ? '1.5px dashed rgba(212,175,55,0.65)' : '1.5px dashed rgba(212,175,55,0.22)',
              background: isDragOver ? 'rgba(212,175,55,0.12)' : 'rgba(212,175,55,0.04)',
              minHeight: '60px',
              boxShadow: isDragOver ? '0 0 0 3px rgba(212,175,55,0.12)' : 'none',
            }}
            onClick={() => {
              if (!showUploadProgressInDropzone) {
                fileInputRef.current?.click();
              }
            }}
            onDragOver={handleDropzoneDragOver}
            onDragEnter={handleDropzoneDragOver}
            onDragLeave={handleDropzoneDragLeave}
            onDrop={handleDropzoneDrop}
            onMouseEnter={e => {
              if (!showUploadProgressInDropzone && !isDragOver) {
                (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(212,175,55,0.45)';
                (e.currentTarget as HTMLDivElement).style.background = 'rgba(212,175,55,0.07)';
              }
            }}
            onMouseLeave={e => {
              if (!isDragOver) {
                (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(212,175,55,0.22)';
                (e.currentTarget as HTMLDivElement).style.background = 'rgba(212,175,55,0.04)';
              }
            }}
          >
            <div
              className="flex h-[58px] items-center justify-center gap-3 px-4 text-center"
              style={{ cursor: showUploadProgressInDropzone ? 'default' : 'pointer' }}
            >
              {showUploadProgressInDropzone ? (
                <>
                  <Loader2 size={16} className="animate-spin" style={{ color: '#D4AF37' }} />
                  <span className="text-sm font-medium break-words" style={{ color: '#D4AF37' }}>
                    {uploadProgress}
                  </span>
                </>
              ) : (
                <>
                  <Upload size={16} style={{ color: 'rgba(212,175,55,0.6)' }} />
                  <span className="text-sm" style={{ color: isDragOver ? '#D4AF37' : 'rgba(255,255,255,0.35)' }}>
                    {isDragOver ? '松开以上传文件' : '或将文件拖拽至此处'}
                  </span>
                </>
              )}
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={SUPPORTED_UPLOAD_ACCEPT}
            className="hidden"
            onChange={handleFileSelect}
          />
          <input
            {...({
              ref: folderInputRef,
              type: 'file',
              multiple: true,
              accept: SUPPORTED_UPLOAD_ACCEPT,
              className: 'hidden',
              onChange: handleFolderSelect,
              webkitdirectory: '',
              directory: '',
            } as React.InputHTMLAttributes<HTMLInputElement> & { webkitdirectory: string; directory: string })}
          />
        </div>

        {/* ═══════════════════════════════════════════
            上传重复文件提示（位于上传 toolbar 与文件列表之间）
        ═══════════════════════════════════════════ */}
        {duplicateWarnings.length > 0 && (
          <div
            className="rounded-2xl overflow-hidden my-4"
            style={{
              background: '#FFF8F0',
              border: '1px solid rgba(234,179,8,0.35)',
              boxShadow: '0 2px 12px -4px rgba(0,0,0,0.06)',
            }}
          >
            <div
              className="px-5 py-3 flex items-center justify-between"
              style={{ borderBottom: '1px solid rgba(234,179,8,0.2)', background: '#FEF3C7' }}
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold" style={{ color: '#92400E' }}>⚠ 上传重复文件</span>
                <span
                  className="text-[10px] px-2 py-0.5 rounded-full font-medium"
                  style={{ background: 'rgba(234,179,8,0.2)', color: '#92400E' }}
                >
                  {duplicateWarnings.length} 个
                </span>
              </div>
              <button
                onClick={() => setDuplicateWarnings([])}
                className="text-[10px] font-medium"
                style={{ color: '#B45309' }}
              >
                清除
              </button>
            </div>
            <div className="px-5 py-3 space-y-2">
              {duplicateWarnings.map((w, i) => {
                const t = new Date(w.createdAt);
                const pad = (n: number) => String(n).padStart(2, '0');
                const timeStr = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
                return (
                  <div key={i} className="flex items-center gap-3 text-xs" style={{ color: '#78350F' }}>
                    <span
                      className="px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0"
                      style={{ background: 'rgba(234,179,8,0.15)', color: '#92400E' }}
                    >
                      重复
                    </span>
                    <span className="truncate flex-1" title={w.fileName}>{w.fileName}</span>
                    <span className="text-[10px] shrink-0 tabular-nums" style={{ color: '#A16207' }}>{timeStr}</span>
                    <span className="text-[10px] shrink-0" style={{ color: '#B45309' }}>已有同名文件，跳过上传</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════
            文件列表主区
        ═══════════════════════════════════════════ */}
        <div
          className="rounded-2xl overflow-hidden"
          style={{
            background: '#F7F3E8',
            border: '1px solid #E8E0D0',
            boxShadow: '0 2px 12px -4px rgba(0,0,0,0.06)',
          }}
        >
          {/* 工具栏 */}
          <div
            className="px-5 py-3 flex flex-wrap items-center gap-3"
            style={{ borderBottom: '1px solid #E8E0D0', background: '#EDE7D5' }}
          >
            {/* 搜索框 */}
            <div className="w-full sm:w-64 sm:max-w-full">
              <ContentSearchBar onSearch={handleSearch} placeholder="搜索文件名..." debounceMs={500} initialValue={initialSearch} />
            </div>

            {/* 状态 Tab */}
            <div
              className="flex max-w-full flex-wrap items-center gap-0.5 rounded-xl p-1"
              style={{ background: '#E8E0D0' }}
            >
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.value}
                  onClick={() => { setStatusFilter(tab.value); setPage(1); if (docIdFilter) clearDocIdFilter(); }}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap"
                  style={
                    statusFilter === tab.value
                      ? {
                          background: '#0B1220',
                          color: '#D4AF37',
                          boxShadow: '0 1px 4px rgba(0,0,0,0.2)',
                        }
                      : { color: '#4A5568' }
                  }
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* 右侧工具 */}
            <div className="ml-auto flex w-full items-center justify-end gap-1 sm:w-auto sm:max-w-full">
              <button
                type="button"
                onClick={() => handleSelectAllTopLevel(!allTopLevelSelected)}
                className="px-3 py-1.5 text-xs rounded-lg transition-colors"
                style={{ border: '1px solid #E8E0D0', color: '#4A5568', background: '#FFFCF7' }}
              >
                {allTopLevelSelected ? '取消全选' : '全选'}
              </button>
              <button
                type="button"
                onClick={handleBatchDeleteTopLevel}
                disabled={selectedTopLevelCount === 0 || isBatchDeletingTopLevel}
                className="px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-50"
                style={{ border: '1px solid rgba(239,68,68,0.2)', color: '#EF4444', background: 'rgba(239,68,68,0.06)' }}
              >
                {isBatchDeletingTopLevel ? '删除中...' : `批量删除${selectedTopLevelCount > 0 ? ` (${selectedTopLevelCount})` : ''}`}
              </button>
              <span className="text-xs mr-2 whitespace-nowrap" style={{ color: '#718096' }}>全部 {totalSources} 个源</span>
              <button
                onClick={() => setViewMode('grid')}
                className="p-1.5 rounded-lg transition-colors"
                style={viewMode === 'grid'
                  ? { background: '#0B1220', color: '#D4AF37' }
                  : { color: '#718096' }}
              >
                <Grid3X3 size={15} />
              </button>
              <button
                onClick={() => setViewMode('list')}
                className="p-1.5 rounded-lg transition-colors"
                style={viewMode === 'list'
                  ? { background: '#0B1220', color: '#D4AF37' }
                  : { color: '#718096' }}
              >
                <List size={15} />
              </button>
              <button
                onClick={() => { loadAssets(); }}
                className="p-1.5 rounded-lg transition-colors"
                style={{ color: '#718096' }}
                onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.color = '#D4AF37'}
                onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.color = '#718096'}
                title="刷新"
              >
                <RefreshCw size={15} />
              </button>
            </div>
          </div>

          {/* 来源文档定位提示条 */}
          {docIdFilter && (
            <div
              className="px-5 py-2.5 flex items-center gap-2 text-xs"
              style={{ background: 'rgba(212,175,55,0.08)', borderBottom: '1px solid rgba(212,175,55,0.2)', color: '#8B7D3C' }}
            >
              <FileStack size={13} style={{ color: '#D4AF37' }} />
              <span>
                正在定位来源文档：<strong style={{ color: '#0B1220' }}>{docIdFilterLabel || '加载中...'}</strong>
              </span>
              <button
                onClick={clearDocIdFilter}
                className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium transition-colors"
                style={{ background: 'rgba(212,175,55,0.15)', color: '#B8860B' }}
              >
                清除定位 ×
              </button>
            </div>
          )}

          {/* 内容区 */}
          <div className="p-5">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center py-16 gap-3">
                <Loader2 size={32} className="animate-spin" style={{ color: '#D4AF37' }} />
                <span className="text-sm" style={{ color: '#718096' }}>加载中...</span>
              </div>
            ) : items.length === 0 ? (
              <div className="py-12">
                {search || statusFilter !== 'all' ? (
                  <div className="text-center space-y-3">
                    <div
                      className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto"
                      style={{ background: 'rgba(212,175,55,0.08)', border: '1px solid rgba(212,175,55,0.2)' }}
                    >
                      <SearchIcon size={28} style={{ color: '#D4AF37' }} />
                    </div>
                    <p className="text-sm font-medium" style={{ color: '#1A1A1A' }}>没有找到匹配的文件</p>
                    <button
                      onClick={() => { setSearch(''); setStatusFilter('all'); }}
                      className="text-xs font-medium transition-colors"
                      style={{ color: '#D4AF37' }}
                    >
                      清除过滤条件
                    </button>
                  </div>
                ) : pipelineStatus ? (
                  <EmptyStateGuide
                    currentStep={pipelineStatus.currentStep}
                    steps={pipelineStatus.steps}
                    blocker={pipelineStatus.steps[0]?.blocker}
                    onUploadClick={() => fileInputRef.current?.click()}
                  />
                ) : (
                  /* 全空态 —— 深蓝舞台风格 */
                  <div
                    className="relative rounded-2xl overflow-hidden py-14 text-center"
                    style={{
                      background: 'linear-gradient(135deg, #0B1220 0%, #0D1525 100%)',
                      border: '1px solid rgba(212,175,55,0.15)',
                    }}
                  >
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background: 'radial-gradient(ellipse 60% 50% at 50% 0%, rgba(212,175,55,0.1) 0%, transparent 60%)',
                      }}
                    />
                    <div className="relative z-10 space-y-4">
                      <div
                        className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto"
                        style={{
                          background: 'rgba(212,175,55,0.12)',
                          border: '1px solid rgba(212,175,55,0.3)',
                          boxShadow: '0 0 30px rgba(212,175,55,0.15)',
                        }}
                      >
                        <Database size={28} style={{ color: '#D4AF37' }} />
                      </div>
                      <div>
                        <p className="text-base font-bold" style={{ color: '#FFFFFF' }}>知识库尚未建立</p>
                        <p className="text-sm mt-1" style={{ color: 'rgba(255,255,255,0.4)' }}>
                          上传企业资料，AI 自动解析并构建专属知识图谱
                        </p>
                      </div>
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold transition-all"
                        style={{
                          background: '#D4AF37',
                          color: '#0B1220',
                          boxShadow: '0 4px 16px -2px rgba(212,175,55,0.4)',
                        }}
                      >
                        <Upload size={15} />
                        立即上传第一份资料
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className={viewMode === 'grid'
                ? "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
                : "space-y-2"
              }>
                {items.map((item) => (
                  item.kind === 'group' ? (
                    <KnowledgeGroupCard
                      key={`group-${item.group.id}`}
                      group={item.group}
                      desktopMode={desktopMode}
                      selectable
                      selected={selectedGroupIds.includes(item.group.id)}
                      onToggleSelect={handleToggleTopLevelGroupSelect}
                      onOpenGroup={openGroupDialog}
                      onOpenGroupProgress={openGroupProgress}
                      onOpenFolder={handleOpenFolder}
                      onDeleteGroup={handleDeleteGroup}
                    />
                  ) : (
                    <KnowledgeAssetCard
                      key={`asset-${item.asset.id}`}
                      asset={item.asset}
                      desktopMode={desktopMode}
                      selectable
                      selected={selectedAssetIds.includes(item.asset.id)}
                      onToggleSelect={handleToggleTopLevelAssetSelect}
                      onViewChunks={handleViewChunks}
                      onViewEvidences={handleViewEvidences}
                      onProcessingUpdate={() => { void loadAssets({ silent: true }); }}
                      onProcessAsset={handleProcessAsset}
                      onViewSummary={handleViewSummary}
                      onViewSourceFile={handleViewSourceFile}
                      onViewSourceFolder={handleViewSourceFolder}
                      onDeleteAsset={handleDeleteAsset}
                    />
                  )
                ))}
              </div>
            )}

            {/* 分页 */}
            {totalPages > 1 && (
              <div
                className="flex flex-wrap items-center justify-between gap-3 pt-4 mt-4"
                style={{ borderTop: '1px solid #E8E0D0' }}
              >
                <div className="text-xs" style={{ color: '#718096' }}>
                  共 {totalItems} 条，当前第 {page} / {totalPages} 页
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    onClick={() => setPage(1)}
                    disabled={page <= 1}
                    className="px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-30"
                    style={{ border: '1px solid #E8E0D0', color: '#4A5568', background: '#FFFCF7' }}
                  >
                    首页
                  </button>
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-30"
                    style={{ border: '1px solid #E8E0D0', color: '#4A5568', background: '#FFFCF7' }}
                  >
                    <ChevronRight size={13} className="rotate-180" />
                    上一页
                  </button>

                  {pageItems.map((item, index) => (
                    item === 'ellipsis' ? (
                      <span
                        key={`ellipsis-${index}`}
                        className="px-2 py-1 text-xs"
                        style={{ color: '#A0AEC0' }}
                      >
                        ...
                      </span>
                    ) : (
                      <button
                        key={item}
                        onClick={() => setPage(item)}
                        className="min-w-9 px-3 py-1.5 text-xs rounded-lg transition-colors"
                        style={item === page
                          ? { background: '#0B1220', color: '#D4AF37', boxShadow: '0 2px 8px rgba(11,18,32,0.15)' }
                          : { border: '1px solid #E8E0D0', color: '#4A5568', background: '#FFFCF7' }}
                      >
                        {item}
                      </button>
                    )
                  ))}

                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-30"
                    style={{ border: '1px solid #E8E0D0', color: '#4A5568', background: '#FFFCF7' }}
                  >
                    下一页
                    <ChevronRight size={13} />
                  </button>
                  <button
                    onClick={() => setPage(totalPages)}
                    disabled={page >= totalPages}
                    className="px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-30"
                    style={{ border: '1px solid #E8E0D0', color: '#4A5568', background: '#FFFCF7' }}
                  >
                    末页
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ═══════════════════════════════════════════
            重复上传警告区块（已上移至文件列表上方）
        ═══════════════════════════════════════════ */}
      </div>

      {/* Next Step Banner */}
      {pipelineStatus && (
        <NextStepBanner steps={pipelineStatus.steps} currentStep={pipelineStatus.currentStep} />
      )}

      {/* Chunk Preview Sheet */}
      {previewAssetId && (
        <>
          <div
            className="fixed inset-0 z-[55]"
            style={{ background: 'rgba(11,18,32,0.6)', backdropFilter: 'blur(4px)' }}
            onClick={() => setPreviewAssetId(null)}
          />
          <DocumentChunkPreview
            documentId={previewAssetId}
            documentName={previewAssetName}
            open={!!previewAssetId}
            onClose={() => setPreviewAssetId(null)}
            loadChunks={loadPreviewChunks}
          />
        </>
      )}

      {/* Evidence Preview Sheet */}
      {previewEvidenceAssetId && (
        <>
          <div
            className="fixed inset-0 z-[55]"
            style={{ background: 'rgba(11,18,32,0.6)', backdropFilter: 'blur(4px)' }}
            onClick={() => setPreviewEvidenceAssetId(null)}
          />
          <AssetEvidencePreview
            assetId={previewEvidenceAssetId}
            assetName={previewEvidenceAssetName}
            open={!!previewEvidenceAssetId}
            onClose={() => setPreviewEvidenceAssetId(null)}
          />
        </>
      )}

      {/* Web Import Dialog */}
      <WebImportDialog
        open={webImportOpen}
        initialGroupId={webImportInitialGroupId}
        initialUrl={webImportInitialUrl}
        initialGroupType={webImportInitialGroupType}
        initialTitle={webImportInitialTitle}
        onClose={() => {
          setWebImportOpen(false);
          setWebImportInitialGroupId(null);
          setWebImportInitialUrl(null);
          setWebImportInitialGroupType(null);
          setWebImportInitialTitle(null);
        }}
        onComplete={() => { loadAssets(); }}
      />

      <KnowledgeGroupItemsDialog
        key={`${selectedGroupId || 'none'}-${groupDialogOpen ? 'open' : 'closed'}-${groupDialogFailedOnly ? 'failed' : 'all'}`}
        open={groupDialogOpen}
        loading={groupDialogLoading}
        desktopMode={desktopMode}
        title={selectedGroup?.title || '资料组'}
        subtitle={selectedGroup ? (
          selectedGroup.groupType === 'web_import'
            ? '网站组下属网页列表'
            : selectedGroup.groupType === 'folder_upload'
              ? '文件夹组下属文件列表'
              : selectedGroup.sourceCount <= 1
                ? '单文件明细'
                : '文件组下属文件列表'
        ) : undefined}
        sourceCount={selectedGroup?.sourceCount || 0}
        failedCount={selectedGroup?.failedCount || 0}
        rootSourceUri={selectedGroup?.rootSourceUri}
        assets={groupAssets}
        failedOnly={groupDialogFailedOnly}
        onClose={() => {
          setGroupDialogOpen(false);
          setGroupDialogLoading(false);
          setGroupDialogFailedOnly(false);
        }}
        onRefresh={() => {
          if (selectedGroupId) {
            void openGroupDialog(selectedGroupId, groupDialogFailedOnly);
          }
        }}
        onViewChunks={handleViewChunks}
        onViewEvidences={handleViewEvidences}
        onProcessingUpdate={() => {
          void loadAssets({ silent: true });
          if (selectedGroupId) {
            void openGroupDialog(selectedGroupId, groupDialogFailedOnly, { silent: true });
          }
        }}
        onProcessAsset={handleProcessAsset}
        onViewSummary={handleViewSummary}
        onViewSourceFile={handleViewSourceFile}
        onViewSourceFolder={handleViewSourceFolder}
        onDeleteAsset={handleDeleteAsset}
        selectedAssetIds={selectedGroupAssetIds}
        onToggleAssetSelect={handleToggleGroupAssetSelect}
        onSelectAllFiltered={handleSelectAllGroupAssets}
        onBatchDeleteSelected={handleBatchDeleteGroupAssets}
        isBatchDeleting={isBatchDeletingGroupAssets}
      />

      {sourceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(11,18,32,0.6)' }}>
          <div className="w-full max-w-4xl max-h-[80vh] rounded-2xl overflow-hidden" style={{ background: '#FFFCF6', border: '1px solid #E7E0D3' }}>
            <div className="px-5 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid #E7E0D3' }}>
              <h3 className="text-sm font-semibold" style={{ color: '#0B1B2B' }}>{sourceModalTitle}</h3>
              <button className="text-xs" onClick={() => setSourceModalOpen(false)} style={{ color: '#718096' }}>关闭</button>
            </div>
            <div className="p-5 overflow-y-auto" style={{ maxHeight: 'calc(80vh - 56px)' }}>
              <pre className="text-xs whitespace-pre-wrap leading-6" style={{ color: '#334155' }}>{sourceModalContent}</pre>
            </div>
          </div>
        </div>
      )}

      {summaryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(11,18,32,0.6)' }}>
          <div className="w-full max-w-3xl rounded-2xl overflow-hidden" style={{ background: '#FFFCF6', border: '1px solid #E7E0D3' }}>
            <div className="px-5 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid #E7E0D3' }}>
              <h3 className="text-sm font-semibold" style={{ color: '#0B1B2B' }}>{summaryModalTitle}</h3>
              <button className="text-xs" onClick={() => setSummaryModalOpen(false)} style={{ color: '#718096' }}>关闭</button>
            </div>
            <div className="p-5">
              <p className="text-sm leading-7" style={{ color: '#334155' }}>{summaryModalContent}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function KnowledgeAssetsPage() {
  return (
    <Suspense
      fallback={(
        <div className="flex min-h-[400px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-[var(--ci-accent)]" />
        </div>
      )}
    >
      <KnowledgeAssetsPageContent />
    </Suspense>
  );
}
