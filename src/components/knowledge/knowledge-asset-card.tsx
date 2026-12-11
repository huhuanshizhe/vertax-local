"use client";

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, FileSpreadsheet, Presentation, Play, RotateCw, Loader2, File, Globe, ExternalLink, Trash2, AlertTriangle, Check, FolderOpen } from 'lucide-react';
import { ProcessingStatusBadge } from './processing-status-badge';
import { EvidenceStatusBadge } from './evidence-status-badge';
import { retryKnowledgeEvidenceExtraction } from '@/lib/knowledge/python-client';
import type { AssetWithProcessingStatus } from '@/types/assets';
import type { AssetProcessingMeta } from '@/types/knowledge';

function getFileIcon(mimeType: string) {
  if (mimeType.includes('pdf') || mimeType.includes('word') || mimeType.startsWith('text/')) {
    return { icon: FileText, color: '#3B82F6', bg: 'rgba(59,130,246,0.1)', border: 'rgba(59,130,246,0.2)' };
  }
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel') || mimeType.includes('csv')) {
    return { icon: FileSpreadsheet, color: '#22C55E', bg: 'rgba(34,197,94,0.1)', border: 'rgba(34,197,94,0.2)' };
  }
  if (mimeType.includes('presentation') || mimeType.includes('powerpoint')) {
    return { icon: Presentation, color: '#F97316', bg: 'rgba(249,115,22,0.1)', border: 'rgba(249,115,22,0.2)' };
  }
  return { icon: File, color: '#94A3B8', bg: 'rgba(148,163,184,0.1)', border: 'rgba(148,163,184,0.2)' };
}

function formatSize(bytes: number | bigint) {
  const n = typeof bytes === 'bigint' ? Number(bytes) : bytes;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

interface KnowledgeAssetCardProps {
  asset: AssetWithProcessingStatus;
  desktopMode?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (assetId: string, nextSelected: boolean) => void;
  onViewChunks: (assetId: string, assetName: string) => void;
  onViewEvidences?: (assetId: string, assetName: string) => void;
  onProcessingUpdate?: () => void;
  onProcessAsset?: (assetId: string) => Promise<AssetProcessingMeta>;
  onViewSummary?: (assetId: string, assetName: string) => void;
  onViewSourceFile?: (assetId: string) => void;
  onViewSourceFolder?: (assetId: string) => void;
  onDeleteAsset?: (assetId: string) => Promise<void> | void;
}

export function KnowledgeAssetCard({
  asset,
  desktopMode = false,
  selectable = false,
  selected = false,
  onToggleSelect,
  onViewChunks,
  onViewEvidences,
  onProcessingUpdate,
  onProcessAsset,
  onViewSummary,
  onViewSourceFile,
  onViewSourceFolder,
  onDeleteAsset,
}: KnowledgeAssetCardProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const isWebAsset = asset.storageKey?.startsWith('web://');
  const fileIcon = isWebAsset
    ? { icon: Globe, color: '#8B5CF6', bg: 'rgba(139,92,246,0.1)', border: 'rgba(139,92,246,0.2)' }
    : getFileIcon(asset.mimeType);
  const Icon = fileIcon.icon;
  const status = asset.processingMeta.processingStatus;
  const isDuplicate = status === 'duplicate';
  const webSourceUrl = isWebAsset ? asset.storageKey.replace('web://', '') : null;
  const kbDocumentId = asset.storageKey?.startsWith('kb://')
    ? asset.storageKey.replace('kb://', '')
    : asset.id;
  const webHostname = webSourceUrl ? (() => { try { return new URL(webSourceUrl).hostname; } catch { return ''; } })() : null;
  const selectionControl = selectable && onToggleSelect ? (
    <label
      className="mt-0.5 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border transition-all"
      style={{
        background: selected ? 'linear-gradient(135deg, #D4AF37 0%, #C89B1D 100%)' : '#FFFDF8',
        borderColor: selected ? '#D4AF37' : 'rgba(148,163,184,0.42)',
        boxShadow: selected ? '0 8px 18px -10px rgba(212,175,55,0.65)' : '0 4px 12px -10px rgba(15,23,42,0.35)',
      }}
      onClick={(event) => event.stopPropagation()}
      title={selected ? '取消选中' : '选中资料'}
    >
      <input
        type="checkbox"
        className="sr-only"
        checked={selected}
        onChange={(event) => onToggleSelect(kbDocumentId, event.target.checked)}
      />
      {selected ? <Check size={15} strokeWidth={3} style={{ color: '#FFFDF8' }} /> : null}
    </label>
  ) : null;

  const handleProcess = async () => {
    if (!onProcessAsset) return;
    setIsProcessing(true);
    try {
      const result = await onProcessAsset(asset.id);
      if (result.processingStatus !== 'failed') {
        onProcessingUpdate?.();
      }
    } catch {
      // Keep UI status fully driven by backend polling/query results.
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDelete = async () => {
    if (!onDeleteAsset) return;
    setIsDeleting(true);
    try {
      await onDeleteAsset(kbDocumentId);
      setShowDeleteConfirm(false);
    } finally {
      setIsDeleting(false);
    }
  };

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!isMounted || !showDeleteConfirm) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isMounted, showDeleteConfirm]);

  const deleteConfirmModal = isMounted && showDeleteConfirm
    ? createPortal(
      <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" style={{ background: 'rgba(11,18,32,0.62)' }}>
        <div className="w-full max-w-md rounded-2xl overflow-hidden" style={{ background: '#FFFCF7', border: '1px solid #E8E0D0', boxShadow: '0 20px 56px -14px rgba(0,0,0,0.45)' }}>
          <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: '1px solid #E8E0D0', background: '#FFF3F2' }}>
            <AlertTriangle size={16} style={{ color: '#EF4444' }} />
            <p className="text-sm font-bold" style={{ color: '#0B1220' }}>确认删除文件</p>
          </div>
          <div className="px-5 py-4 space-y-2">
            <p className="text-sm" style={{ color: '#475569' }}>
              你将删除以下文件：
            </p>
            <p className="text-sm font-medium break-all" style={{ color: '#0B1220' }}>
              {asset.originalName}
            </p>
            <p className="text-xs" style={{ color: '#EF4444' }}>
              此操作不可恢复，相关解析结果也会被删除。
            </p>
          </div>
          <div className="px-5 py-3 flex items-center justify-end gap-2" style={{ borderTop: '1px solid #E8E0D0' }}>
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(false)}
              disabled={isDeleting}
              className="px-3 py-1.5 text-xs rounded-lg border border-[#E8E0D0] text-slate-500 hover:bg-[#F7F3E8] transition-colors disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting}
              className="px-3 py-1.5 text-xs rounded-lg font-semibold text-white disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg, #EF4444 0%, #DC2626 100%)' }}
            >
              {isDeleting ? '删除中...' : '确认删除'}
            </button>
          </div>
        </div>
      </div>,
      document.body
    )
    : null;

  return (
    <div
      className="p-4 rounded-xl transition-all group relative flex flex-col"
      style={{
        background: isDuplicate ? '#F5F5F4' : '#FFFCF6',
        border: `1px solid ${isDuplicate ? '#D6D3D1' : '#E7E0D3'}`,
        opacity: isDuplicate ? 0.84 : 1,
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.borderColor = isDuplicate ? '#A8A29E' : 'rgba(212,175,55,0.4)';
        e.currentTarget.style.boxShadow = isDuplicate ? '0 2px 10px -4px rgba(100,116,139,0.18)' : '0 4px 16px -4px rgba(212,175,55,0.15)';
        e.currentTarget.style.transform = isDuplicate ? '' : 'translateY(-1px)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = isDuplicate ? '#D6D3D1' : '#E7E0D3';
        e.currentTarget.style.boxShadow = '';
        e.currentTarget.style.transform = '';
      }}
    >
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5">
        <ProcessingStatusBadge status={status} size="xs" />
        {status === 'ready' && asset.processingMeta.evidenceStatus && (
          <EvidenceStatusBadge
            status={asset.processingMeta.evidenceStatus}
            count={asset.processingMeta.evidenceCount}
            errorMessage={asset.processingMeta.evidenceError}
            onView={onViewEvidences ? () => onViewEvidences(kbDocumentId, asset.originalName) : undefined}
            onRetry={async () => {
              try {
                await retryKnowledgeEvidenceExtraction(kbDocumentId);
                onProcessingUpdate?.();
              } catch (err) {
                console.error('retryEvidenceExtraction failed', err);
              }
            }}
            size="xs"
          />
        )}
      </div>

      <div className="flex items-start gap-3 mb-3">
        {selectionControl}

        <div
          className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
          style={{ background: fileIcon.bg, border: `1px solid ${fileIcon.border}` }}
        >
          <Icon size={20} style={{ color: fileIcon.color }} />
        </div>

        <div className="flex-1 min-w-0">
          <div className="mb-1 pr-40">
            <p className="text-sm font-semibold truncate" style={{ color: '#0B1B2B' }} title={asset.originalName}>
              {asset.originalName}
            </p>
          </div>
          <div className="flex items-center gap-2 text-[10px]" style={{ color: '#94A3B8' }}>
            {isWebAsset && webHostname ? (
              <>
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-medium"
                  style={{ background: 'rgba(139,92,246,0.08)', color: '#8B5CF6' }}
                >
                  <Globe size={9} />
                  {webHostname}
                </span>
                <span style={{ color: '#CBD5E1' }}>·</span>
              </>
            ) : (
              <>
                <span>{formatSize(asset.fileSize)}</span>
                <span style={{ color: '#CBD5E1' }}>·</span>
              </>
            )}
            <span>{new Date(asset.createdAt).toLocaleDateString('zh-CN')}</span>
            {asset.processingMeta.chunkCount !== undefined && !isDuplicate && (
              <>
                <span style={{ color: '#CBD5E1' }}>·</span>
                {asset.processingMeta.chunkCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => onViewChunks(kbDocumentId, asset.originalName)}
                    className="px-1.5 py-0.5 rounded font-medium transition-colors whitespace-nowrap cursor-pointer"
                    style={{ background: 'rgba(212,175,55,0.08)', color: '#D4AF37' }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'rgba(212,175,55,0.16)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'rgba(212,175,55,0.08)';
                    }}
                    title="查看片段"
                  >
                    {asset.processingMeta.chunkCount} 片段
                  </button>
                ) : (
                  <span
                    className="px-1.5 py-0.5 rounded font-medium whitespace-nowrap"
                    style={{ background: 'rgba(212,175,55,0.08)', color: '#D4AF37' }}
                  >
                    {asset.processingMeta.chunkCount} 片段
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Action buttons */}
      <div className="flex items-center flex-nowrap gap-1.5 pt-3" style={{ borderTop: '1px solid #EDE8DF' }}>
        {(status === 'unprocessed' || status === 'failed') && !isDuplicate && (
          <button
            type="button"
            onClick={handleProcess}
            disabled={isProcessing}
            className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
            style={{
              background: 'rgba(212,175,55,0.08)',
              color: '#0B1B2B',
              border: '1px solid rgba(212,175,55,0.25)',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(212,175,55,0.15)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(212,175,55,0.08)')}
          >
            {isProcessing ? (
              <Loader2 size={12} className="animate-spin" />
            ) : status === 'failed' ? (
              <RotateCw size={12} />
            ) : (
              <Play size={12} />
            )}
            {isProcessing ? '处理中...' : status === 'failed' ? '重试' : '开始处理'}
          </button>
        )}

        {status === 'ready' && !isDuplicate && (
          <>
            {onViewSummary && (
              <button
                type="button"
                onClick={() => onViewSummary(kbDocumentId, asset.originalName)}
                className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                style={{
                  background: '#F0EBD8',
                  color: '#4A5568',
                  border: '1px solid #E7E0D3',
                }}
              >
                <FileText size={12} />
                总结
              </button>
            )}

            {!desktopMode && onViewSourceFile && asset.storageKey?.startsWith('kb://') && (
              <button
                type="button"
                onClick={() => onViewSourceFile(kbDocumentId)}
                className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                style={{
                  background: '#F0EBD8',
                  color: '#4A5568',
                  border: '1px solid #E7E0D3',
                }}
              >
                <ExternalLink size={12} />
                源文件
              </button>
            )}

            {desktopMode && onViewSourceFolder && asset.storageKey?.startsWith('kb://') && (
              <button
                type="button"
                onClick={() => onViewSourceFolder(kbDocumentId)}
                className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                style={{
                  background: 'rgba(14,165,233,0.06)',
                  color: '#0EA5E9',
                  border: '1px solid rgba(14,165,233,0.15)',
                }}
              >
                <FolderOpen size={12} />
                查看文件
              </button>
            )}
          </>
        )}

        {(status === 'processing' || status === 'queued') && asset.processingMeta.processingLabel && (
          <span
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg"
            style={{ background: 'rgba(59,130,246,0.06)', color: '#3B82F6' }}
          >
            <Loader2 size={12} className="animate-spin" />
            {asset.processingMeta.processingLabel}
          </span>
        )}

        {(status === 'failed' || isDuplicate) && asset.processingMeta.processingError && (
          <span
            className="text-[10px] truncate max-w-[200px]"
            style={{ color: isDuplicate ? '#78716C' : '#EF4444' }}
            title={asset.processingMeta.processingError}
          >
            {asset.processingMeta.processingError}
          </span>
        )}

        {isWebAsset && webSourceUrl && (
          <a
            href={webSourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            style={{
              background: 'rgba(139,92,246,0.06)',
              color: '#8B5CF6',
              border: '1px solid rgba(139,92,246,0.15)',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(139,92,246,0.12)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(139,92,246,0.06)';
            }}
          >
            <ExternalLink size={11} />
            查看网页
          </a>
        )}

        {onDeleteAsset && (
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            disabled={isDeleting}
            className="flex items-center gap-1 px-2 py-1 text-[11px] leading-none font-medium rounded-lg transition-colors ml-auto whitespace-nowrap cursor-pointer"
            style={{
              background: 'rgba(239,68,68,0.06)',
              color: '#EF4444',
              border: '1px solid rgba(239,68,68,0.15)',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(239,68,68,0.12)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(239,68,68,0.06)';
            }}
          >
            {isDeleting ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}
            {isDeleting ? '删除中...' : '删除'}
          </button>
        )}
      </div>

      {deleteConfirmModal}
    </div>
  );
}
