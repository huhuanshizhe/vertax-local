"use client";
import { Link } from "react-router-dom";

/**
 * 证据库页面 - 从素材中自动提取的营销证据
 *
 * 数据源：Python 后端 /api/kb/evidence/list（自动定时 + 资料库卡片重试触发）
 *
 * 视觉规范：奶油白 + 金色点缀（与资料库一致）
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Loader2, RefreshCw, ShieldCheck, Sparkles,
  Pencil, Trash2, ExternalLink, FileStack, AlertCircle, Search as SearchIcon,
  ChevronLeft, ChevronRight, X, Check,
} from 'lucide-react';
import {
  deleteKnowledgeEvidence,
  deleteKnowledgeEvidences,
  getKnowledgePipelineStatus,
  listKnowledgeEvidences,
  updateKnowledgeEvidence,
} from '@/lib/knowledge/python-client';
import { EngineHeader, NextStepBanner } from '@/components/knowledge/engine-header';
import { ContentSearchBar } from '@/components/knowledge/content-search-bar';
import {
  type EvidenceItem,
  type EvidenceTypeValue,
} from '@/types/evidence';
import type { PipelineStatus } from '@/lib/knowledge/pipeline';

// ============================================
// 金色系 TypeTag 配色
// ============================================

const TYPE_CONFIG: Record<EvidenceTypeValue, { label: string; color: string; bg: string; border: string }> = {
  claim:         { label: '产品主张', color: '#B8860B', bg: 'rgba(212,175,55,0.10)', border: 'rgba(212,175,55,0.30)' },
  statistic:     { label: '数据统计', color: '#8B6914', bg: 'rgba(184,134,11,0.08)', border: 'rgba(184,134,11,0.25)' },
  testimonial:   { label: '客户证言', color: '#A0522D', bg: 'rgba(160,82,45,0.08)',  border: 'rgba(160,82,45,0.25)' },
  case_study:    { label: '案例研究', color: '#6B7B3A', bg: 'rgba(107,123,58,0.08)', border: 'rgba(107,123,58,0.25)' },
  certification: { label: '资质认证', color: '#7B6D3A', bg: 'rgba(123,109,58,0.08)', border: 'rgba(123,109,58,0.25)' },
};

function EvidenceTypeTag({ type }: { type: EvidenceTypeValue }) {
  const c = TYPE_CONFIG[type] || TYPE_CONFIG.claim;
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold rounded-full"
      style={{ background: c.bg, color: c.color, border: `1px solid ${c.border}` }}
    >
      {c.label}
    </span>
  );
}

// ============================================
// Toast 通知
// ============================================

type ToastType = 'success' | 'error' | 'info';

function Toast({ message, type, onClose }: { message: string; type: ToastType; onClose: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onClose, 4000);
    return () => clearTimeout(timer);
  }, [onClose]);

  const styles: Record<ToastType, { bg: string; border: string; color: string }> = {
    success: { bg: 'rgba(212,175,55,0.08)', border: 'rgba(212,175,55,0.3)', color: '#B8860B' },
    error:   { bg: 'rgba(239,68,68,0.08)', border: 'rgba(239,68,68,0.25)', color: '#DC2626' },
    info:    { bg: 'rgba(59,130,246,0.08)', border: 'rgba(59,130,246,0.25)', color: '#2563EB' },
  };
  const s = styles[type];

  return (
    <div
      className="fixed top-20 right-6 z-[60] flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium animate-slide-up"
      style={{ background: s.bg, border: `1px solid ${s.border}`, color: s.color, boxShadow: '0 8px 32px -8px rgba(0,0,0,0.2)' }}
    >
      {type === 'success' && <Check size={14} />}
      {type === 'error' && <AlertCircle size={14} />}
      {message}
      <button onClick={onClose} className="ml-2 opacity-50 hover:opacity-100"><X size={12} /></button>
    </div>
  );
}

// ============================================
// 删除确认弹窗
// ============================================

function ConfirmDialog({ title, message, onConfirm, onCancel, isLoading }: {
  title: string; message: string; onConfirm: () => void; onCancel: () => void; isLoading?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }} onClick={onCancel}>
      <div
        className="w-[400px] rounded-2xl p-6 animate-slide-up"
        style={{ background: '#0F1728', border: '1px solid rgba(255,255,255,0.08)', boxShadow: '0 24px 64px -12px rgba(0,0,0,0.6)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-bold text-white mb-2">{title}</h3>
        <p className="text-sm mb-6" style={{ color: 'rgba(255,255,255,0.5)' }}>{message}</p>
        <div className="flex justify-end gap-2">
          <button onClick={onCancel} className="px-4 py-2 text-sm rounded-xl font-medium transition-colors" style={{ color: 'rgba(255,255,255,0.5)', border: '1px solid rgba(255,255,255,0.1)' }}>
            取消
          </button>
          <button onClick={onConfirm} disabled={isLoading} className="px-4 py-2 text-sm rounded-xl font-medium transition-colors disabled:opacity-50" style={{ background: 'rgba(239,68,68,0.15)', color: '#EF4444', border: '1px solid rgba(239,68,68,0.3)' }}>
            {isLoading ? <Loader2 size={14} className="animate-spin" /> : '确认删除'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================
// 主组件
// ============================================

export default function EvidencePage() {
  const [pipelineStatus, setPipelineStatus] = useState<PipelineStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [evidences, setEvidences] = useState<EvidenceItem[]>([]);
  const [total, setTotal] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<EvidenceTypeValue | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Edit
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<string[]>([]);

  // Toast
  const [toast, setToast] = useState<{ message: string; type: ToastType } | null>(null);

  const loadPipelineStatus = useCallback(async () => {
    try {
      const status = await getKnowledgePipelineStatus();
      setPipelineStatus(status);
    } catch {
      setToast({ message: '加载流水线状态失败', type: 'error' });
    }
  }, []);

  const loadEvidences = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await listKnowledgeEvidences(
        {
          search: search || undefined,
          type: typeFilter || undefined,
        },
        { page, pageSize },
      );
      setEvidences(result.items);
      setTotal(result.total);
      setPendingCount(result.pendingExtractionCount ?? 0);
    } catch {
      setToast({ message: '加载证据列表失败', type: 'error' });
    } finally {
      setIsLoading(false);
    }
  }, [search, typeFilter, page]);

  useEffect(() => { loadPipelineStatus(); }, [loadPipelineStatus]);
  useEffect(() => { loadEvidences(); }, [loadEvidences]);
  useEffect(() => { setPage(1); }, [search, typeFilter]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    const minDelay = new Promise((r) => setTimeout(r, 400));
    await Promise.all([loadEvidences(), loadPipelineStatus(), minDelay]);
    setIsRefreshing(false);
  }, [loadEvidences, loadPipelineStatus]);

  const handleClearFilters = useCallback(() => {
    setSearch('');
    setTypeFilter(null);
    setPage(1);
  }, []);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteKnowledgeEvidence(deleteTarget.id);
      setToast({ message: `已删除「${deleteTarget.title}」`, type: 'success' });
      setDeleteTarget(null);
      loadEvidences();
    } catch {
      setToast({ message: '删除失败，请重试', type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleToggleEvidenceSelect = useCallback((evidenceId: string, nextSelected: boolean) => {
    setSelectedEvidenceIds((current) => nextSelected ? Array.from(new Set([...current, evidenceId])) : current.filter((id) => id !== evidenceId));
  }, []);

  const handleSelectAllOnPage = useCallback((nextSelected: boolean) => {
    const pageEvidenceIds = evidences.map((evidence) => evidence.id);
    setSelectedEvidenceIds((current) => nextSelected ? Array.from(new Set([...current, ...pageEvidenceIds])) : current.filter((id) => !pageEvidenceIds.includes(id)));
  }, [evidences]);

  const handleBatchDelete = async () => {
    if (selectedEvidenceIds.length === 0) return;
    const confirmed = window.confirm(`确认批量删除已选 ${selectedEvidenceIds.length} 条证据吗？此操作不可恢复。`);
    if (!confirmed) return;

    setIsDeleting(true);
    try {
      const deletedCount = await deleteKnowledgeEvidences(selectedEvidenceIds);
      setToast({ message: `已删除 ${deletedCount} 条证据`, type: 'success' });
      setSelectedEvidenceIds([]);
      loadEvidences();
    } catch {
      setToast({ message: '批量删除失败，请重试', type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleEditSave = async (id: string) => {
    try {
      await updateKnowledgeEvidence(id, { title: editTitle, content: editContent });
      setEditingId(null);
      setToast({ message: '更新成功', type: 'success' });
      loadEvidences();
    } catch {
      setToast({ message: '更新失败，请重试', type: 'error' });
    }
  };

  const handleEditKeyDown = (e: React.KeyboardEvent, id: string) => {
    if (e.key === 'Escape') {
      setEditingId(null);
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      handleEditSave(id);
    }
  };

  const totalPages = Math.ceil(total / pageSize);
  const currentStep = pipelineStatus?.currentStep ?? 3;
  const hasFilter = !!search || !!typeFilter;
  const selectedOnPageCount = evidences.filter((evidence) => selectedEvidenceIds.includes(evidence.id)).length;
  const allOnPageSelected = evidences.length > 0 && selectedOnPageCount === evidences.length;
  const extractingCount = pipelineStatus?.rawCounts?.evidenceExtracting ?? 0;
  const headerCounts = pipelineStatus
    ? { ...pipelineStatus.counts, assetsProcessing: extractingCount }
    : null;

  return (
    <div className="space-y-0">
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

      {pipelineStatus && (
        <EngineHeader
          title="证据库"
          description="从已就绪资料中自动提取可引用的营销证据"
          steps={pipelineStatus.steps}
          counts={headerCounts ?? pipelineStatus.counts}
          currentStep={currentStep}
        />
      )}

      <div className="p-5 space-y-4">
        {pendingCount > 0 && (
          <div
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs animate-slide-up"
            style={{ background: 'rgba(212,175,55,0.06)', border: '1px solid rgba(212,175,55,0.15)' }}
          >
            <FileStack size={14} style={{ color: '#D4AF37' }} />
            <span style={{ color: '#8B7D3C' }}>
              <strong className="font-semibold" style={{ color: '#B8860B' }}>{pendingCount}</strong> 个素材未提取 · 系统定时自动扫描抽取证据，仅失败时需要在资料库卡片上手动重试
            </span>
            <Link
              to="/customer/knowledge/assets"
              className="ml-auto flex items-center gap-1 font-medium transition-colors whitespace-nowrap"
              style={{ color: '#D4AF37' }}
            >
              前往资料库 <ExternalLink size={11} />
            </Link>
          </div>
        )}

        {/* 工具栏 */}
        <div
          className="flex items-center gap-3 px-4 py-3 rounded-xl animate-slide-up"
          style={{ background: '#FFFCF7', border: '1px solid #E7E0D3' }}
        >
          <div className="w-64">
            <ContentSearchBar
              onSearch={setSearch}
              placeholder="搜索证据标题或内容..."
              debounceMs={500}
              initialValue={search}
            />
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setTypeFilter(null)}
              className="px-2.5 py-1 text-[11px] font-medium rounded-lg transition-all"
              style={
                typeFilter === null
                  ? { background: 'rgba(212,175,55,0.10)', color: '#B8860B', border: '1px solid rgba(212,175,55,0.30)' }
                  : { background: 'transparent', color: '#94A3B8', border: '1px solid transparent' }
              }
            >
              全部
            </button>
            {(Object.entries(TYPE_CONFIG) as [EvidenceTypeValue, typeof TYPE_CONFIG[EvidenceTypeValue]][]).map(([key, cfg]) => {
              const isActive = typeFilter === key;
              return (
                <button
                  key={key}
                  onClick={() => setTypeFilter(isActive ? null : key)}
                  className="px-2.5 py-1 text-[11px] font-medium rounded-lg transition-all"
                  style={
                    isActive
                      ? { background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}` }
                      : { background: 'transparent', color: '#94A3B8', border: '1px solid transparent' }
                  }
                >
                  {cfg.label}
                </button>
              );
            })}
          </div>

          <div className="flex-1" />

          <button
            type="button"
            onClick={() => handleSelectAllOnPage(!allOnPageSelected)}
            className="px-3 py-1.5 text-xs rounded-lg transition-colors"
            style={{ border: '1px solid #E7E0D3', color: '#4A5568', background: '#FFFCF7' }}
          >
            {allOnPageSelected ? '取消全选' : '全选'}
          </button>

          <button
            type="button"
            onClick={handleBatchDelete}
            disabled={selectedEvidenceIds.length === 0 || isDeleting}
            className="px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-50"
            style={{ border: '1px solid rgba(239,68,68,0.2)', color: '#EF4444', background: 'rgba(239,68,68,0.06)' }}
          >
            {isDeleting && !deleteTarget ? '删除中...' : `批量删除${selectedEvidenceIds.length > 0 ? ` (${selectedEvidenceIds.length})` : ''}`}
          </button>

          <span className="text-xs whitespace-nowrap mr-1" style={{ color: '#718096' }}>
            全部 <strong style={{ color: '#0B1B2B' }}>{total}</strong> 条证据
            {hasFilter && (
              <button onClick={handleClearFilters} className="ml-2 text-[10px] px-2 py-0.5 rounded-full transition-colors" style={{ background: 'rgba(212,175,55,0.08)', color: '#B8860B' }}>
                清除筛选 ×
              </button>
            )}
          </span>

          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="p-1.5 rounded-lg transition-colors disabled:opacity-40"
            style={{ color: isRefreshing ? '#D4AF37' : '#94A3B8' }}
            onMouseEnter={(e) => { if (!isRefreshing) (e.currentTarget.style.color = '#D4AF37'); }}
            onMouseLeave={(e) => { if (!isRefreshing) (e.currentTarget.style.color = '#94A3B8'); }}
            title="刷新列表"
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
          </button>
        </div>

        {isLoading && evidences.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 size={24} className="animate-spin" style={{ color: '#D4AF37' }} />
          </div>
        ) : evidences.length === 0 ? (
          hasFilter ? (
            <div className="py-12 text-center space-y-3 animate-slide-up">
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto"
                style={{ background: 'rgba(212,175,55,0.08)', border: '1px solid rgba(212,175,55,0.2)' }}
              >
                <SearchIcon size={28} style={{ color: '#D4AF37' }} />
              </div>
              <p className="text-sm font-medium" style={{ color: '#1A1A1A' }}>没有找到匹配的证据</p>
              <button
                onClick={handleClearFilters}
                className="text-xs font-medium transition-colors"
                style={{ color: '#D4AF37' }}
              >
                清除过滤条件
              </button>
            </div>
          ) : (
          <div className="flex flex-col items-center justify-center py-16 text-center animate-slide-up">
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
              style={{ background: 'rgba(212,175,55,0.08)', border: '1px solid rgba(212,175,55,0.2)', boxShadow: '0 0 24px rgba(212,175,55,0.1)' }}
            >
              <ShieldCheck size={28} style={{ color: '#D4AF37' }} />
            </div>
            <h3 className="text-lg font-bold mb-2" style={{ color: '#0B1B2B' }}>证据库尚未建立</h3>
            <p className="text-sm mb-6 max-w-md" style={{ color: 'rgba(0,0,0,0.45)' }}>
              证据由系统自动从已就绪的资料中抽取（每分钟扫描一次）。先在资料库上传并处理资料，或在卡片右上角的「待抽取证据」徽章上手动触发。
            </p>
            <Link
              to="/customer/knowledge/assets"
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all"
              style={{
                background: 'linear-gradient(135deg, #D4AF37 0%, #C4A028 100%)',
                color: '#0B1220',
                boxShadow: '0 4px 16px -2px rgba(212,175,55,0.35)',
              }}
            >
              <Sparkles size={15} />
              前往资料库
            </Link>
          </div>
          )
        ) : (
          <div className="space-y-2">
            {evidences.map((ev) => (
              <div
                key={ev.id}
                className="p-4 rounded-xl transition-all group"
                style={{ background: '#FFFCF7', border: '1px solid #E7E0D3' }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(212,175,55,0.4)';
                  e.currentTarget.style.boxShadow = '0 4px 16px -4px rgba(212,175,55,0.15)';
                  e.currentTarget.style.transform = 'translateY(-1px)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = '#E7E0D3';
                  e.currentTarget.style.boxShadow = '';
                  e.currentTarget.style.transform = '';
                }}
              >
                {editingId === ev.id ? (
                  <div className="space-y-2" onKeyDown={(e) => handleEditKeyDown(e, ev.id)}>
                    <input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm font-semibold rounded-lg outline-none"
                      style={{ background: '#F7F3E8', border: '1px solid rgba(212,175,55,0.3)', color: '#0B1B2B' }}
                      autoFocus
                    />
                    <textarea
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      rows={3}
                      className="w-full px-3 py-1.5 text-sm rounded-lg outline-none resize-none"
                      style={{ background: '#F7F3E8', border: '1px solid rgba(212,175,55,0.3)', color: '#0B1B2B' }}
                    />
                    <div className="flex items-center gap-2 justify-end">
                      <span className="text-[10px] mr-auto" style={{ color: '#94A3B8' }}>Esc 取消 · Cmd/Ctrl+Enter 保存</span>
                      <button onClick={() => setEditingId(null)} className="px-3 py-1 text-xs rounded-lg" style={{ color: '#94A3B8', border: '1px solid #E7E0D3' }}>取消</button>
                      <button onClick={() => handleEditSave(ev.id)} className="px-3 py-1 text-xs rounded-lg font-medium" style={{ background: 'rgba(212,175,55,0.1)', color: '#B8860B', border: '1px solid rgba(212,175,55,0.3)' }}>保存</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start gap-3">
                      <label
                        className="mt-0.5 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border transition-all"
                        style={{
                          background: selectedEvidenceIds.includes(ev.id) ? 'linear-gradient(135deg, #D4AF37 0%, #C89B1D 100%)' : '#FFFDF8',
                          borderColor: selectedEvidenceIds.includes(ev.id) ? '#D4AF37' : 'rgba(148,163,184,0.42)',
                          boxShadow: selectedEvidenceIds.includes(ev.id) ? '0 8px 18px -10px rgba(212,175,55,0.65)' : '0 4px 12px -10px rgba(15,23,42,0.35)',
                        }}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={selectedEvidenceIds.includes(ev.id)}
                          onChange={(event) => handleToggleEvidenceSelect(ev.id, event.target.checked)}
                        />
                        {selectedEvidenceIds.includes(ev.id) ? <Check size={15} strokeWidth={3} style={{ color: '#FFFDF8' }} /> : null}
                      </label>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <EvidenceTypeTag type={ev.type} />
                          <h4 className="text-sm font-semibold truncate" style={{ color: '#0B1B2B' }}>{ev.title}</h4>
                        </div>
                        <p className="text-xs line-clamp-2" style={{ color: 'rgba(0,0,0,0.5)' }}>{ev.content}</p>
                      </div>

                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          onClick={() => { setEditingId(ev.id); setEditTitle(ev.title); setEditContent(ev.content); }}
                          className="p-1.5 rounded-lg transition-colors"
                          style={{ color: '#94A3B8' }}
                          title="编辑"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          onClick={() => setDeleteTarget({ id: ev.id, title: ev.title })}
                          className="p-1.5 rounded-lg transition-colors"
                          style={{ color: '#94A3B8' }}
                          title="删除"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 mt-2.5 pt-2.5 flex-wrap" style={{ borderTop: '1px solid #EDE8DF' }}>
                      <span className="text-[10px]" style={{ color: '#B0A78C' }}>
                        {ev.createdAt ? new Date(ev.createdAt).toLocaleDateString('zh-CN') : ''}
                      </span>
                      {ev.kbDocumentTitle && (
                        <Link
                          to={
                            ev.kbDocumentId
                              ? `/customer/knowledge/assets?docId=${encodeURIComponent(ev.kbDocumentId)}`
                              : `/customer/knowledge/assets?search=${encodeURIComponent(ev.kbDocumentFileName || ev.kbDocumentTitle)}`
                          }
                          className="text-[10px] px-1.5 py-0.5 rounded inline-flex items-center gap-1 transition-colors hover:bg-[rgba(212,175,55,0.16)]"
                          style={{ background: 'rgba(212,175,55,0.06)', color: '#8B7D3C' }}
                          title={`来源文档：${ev.kbDocumentFileName || ev.kbDocumentTitle}（点击在资料库中定位）`}
                        >
                          <FileStack size={10} /> {ev.kbDocumentTitle}
                        </Link>
                      )}
                      {ev.tags && ev.tags.length > 0 && (
                        <div className="flex items-center gap-1 flex-wrap">
                          {ev.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="text-[10px] px-1.5 py-0.5 rounded"
                              style={{ background: 'rgba(0,0,0,0.04)', color: '#94A3B8' }}
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-1 pt-4 pb-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="p-2 rounded-lg transition-all disabled:opacity-30"
              style={{ color: '#94A3B8' }}
            >
              <ChevronLeft size={16} />
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - page) <= 2)
              .map((p, idx, arr) => {
                const showEllipsis = idx > 0 && p - arr[idx - 1] > 1;
                return (
                  <span key={p} className="flex items-center">
                    {showEllipsis && <span className="px-1.5 text-[10px]" style={{ color: '#CBD5E1' }}>···</span>}
                    <button
                      onClick={() => setPage(p)}
                      className="w-8 h-8 rounded-lg text-xs font-medium transition-all"
                      style={
                        p === page
                          ? { background: 'rgba(212,175,55,0.12)', color: '#D4AF37', border: '1px solid rgba(212,175,55,0.3)', fontWeight: 700 }
                          : { color: '#94A3B8', border: '1px solid transparent' }
                      }
                    >
                      {p}
                    </button>
                  </span>
                );
              })}
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="p-2 rounded-lg transition-all disabled:opacity-30"
              style={{ color: '#94A3B8' }}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}

        {pipelineStatus && <NextStepBanner steps={pipelineStatus.steps} currentStep={currentStep} />}
      </div>

      {deleteTarget && (
        <ConfirmDialog
          title="删除证据"
          message={`确定要删除证据「${deleteTarget.title}」吗？此操作不可恢复。`}
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
          isLoading={isDeleting}
        />
      )}
    </div>
  );
}
