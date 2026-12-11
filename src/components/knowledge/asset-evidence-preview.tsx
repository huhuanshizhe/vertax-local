"use client";

import { useState, useCallback, useEffect } from 'react';
import { X, ShieldCheck, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { listKnowledgeEvidences } from '@/lib/knowledge/python-client';
import { EVIDENCE_TYPE_LABELS, type EvidenceItem, type EvidenceListResponse, type EvidenceTypeValue } from '@/types/evidence';

const TYPE_COLOR: Record<EvidenceTypeValue, { color: string; bg: string }> = {
  claim: { color: '#2563EB', bg: 'rgba(37,99,235,0.10)' },
  statistic: { color: '#9333EA', bg: 'rgba(147,51,234,0.10)' },
  testimonial: { color: '#0EA5E9', bg: 'rgba(14,165,233,0.10)' },
  case_study: { color: '#15803D', bg: 'rgba(22,163,74,0.10)' },
  certification: { color: '#B45309', bg: 'rgba(245,158,11,0.10)' },
};

interface AssetEvidencePreviewProps {
  assetId: string;
  assetName: string;
  open: boolean;
  onClose: () => void;
}

function EvidenceCard({ item }: { item: EvidenceItem }) {
  const [hovered, setHovered] = useState(false);
  const cfg = TYPE_COLOR[item.type] || { color: '#475569', bg: 'rgba(100,116,139,0.10)' };

  return (
    <div
      className="p-4 border border-[#E7E0D3] rounded-xl bg-white transition-all duration-200"
      style={{
        borderColor: hovered ? 'rgba(212,175,55,0.4)' : '#E7E0D3',
        boxShadow: hovered ? '0 4px 16px -4px rgba(212,175,55,0.15)' : 'none',
        transform: hovered ? 'translateY(-1px)' : 'translateY(0)',
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="flex items-center gap-2 mb-2">
        <span
          className="px-1.5 py-0.5 rounded text-[10px] font-medium"
          style={{ background: cfg.bg, color: cfg.color }}
        >
          {EVIDENCE_TYPE_LABELS[item.type] ?? item.type}
        </span>
        {item.sourceLocator?.page ? (
          <span className="text-[10px] text-slate-400">第 {item.sourceLocator.page} 页</span>
        ) : null}
      </div>
      {item.title ? (
        <p className="text-sm font-semibold mb-1 break-words" style={{ color: '#0B1B2B' }}>
          {item.title}
        </p>
      ) : null}
      <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap break-words">
        {item.content}
      </p>
    </div>
  );
}

export function AssetEvidencePreview({ assetId, assetName, open, onClose }: AssetEvidencePreviewProps) {
  const [isLoading, setIsLoading] = useState(true);
  const [data, setData] = useState<EvidenceListResponse | null>(null);
  const [page, setPage] = useState(1);
  const [closeHovered, setCloseHovered] = useState(false);

  const load = useCallback(async (p: number) => {
    setIsLoading(true);
    try {
      const result = await listKnowledgeEvidences({ documentId: assetId }, { page: p, pageSize: 10 });
      setData(result);
    } catch {
      // silent
    } finally {
      setIsLoading(false);
    }
  }, [assetId]);

  useEffect(() => {
    if (open) {
      setPage(1);
      load(1);
    }
  }, [open, load]);

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    load(newPage);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-y-0 right-0 w-[520px] bg-[#FFFCF6] border-l border-[#E7E0D3] shadow-2xl z-[60] flex flex-col">
      <div
        className="flex items-center justify-between px-6 py-4"
        style={{
          background: 'rgba(11,18,32,0.95)',
          backdropFilter: 'blur(16px)',
          borderBottom: '1px solid rgba(212,175,55,0.1)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck size={18} className="text-[#D4AF37] shrink-0" />
          <h3 className="text-sm font-bold text-white truncate">{assetName}</h3>
          {data && (
            <span className="text-[10px] shrink-0" style={{ color: 'rgba(255,255,255,0.4)' }}>
              {data.total} 条证据
            </span>
          )}
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg transition-colors"
          style={{ color: closeHovered ? '#D4AF37' : 'rgba(255,255,255,0.4)' }}
          onMouseEnter={() => setCloseHovered(true)}
          onMouseLeave={() => setCloseHovered(false)}
        >
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 size={24} className="text-[#D4AF37] animate-spin" />
          </div>
        ) : data && data.items.length > 0 ? (
          data.items.map((item) => <EvidenceCard key={item.id} item={item} />)
        ) : (
          <div className="text-center py-12 text-sm text-slate-400">暂无证据</div>
        )}
      </div>

      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between px-6 py-3 border-t border-[#E7E0D3]">
          <span className="text-xs text-slate-400">
            第 {data.page} / {data.totalPages} 页
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => handlePageChange(page - 1)}
              disabled={page <= 1}
              className="p-1.5 rounded-lg text-slate-400 hover:text-[#D4AF37] hover:bg-[#E7E0D3]/50 disabled:opacity-30 transition-colors"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              onClick={() => handlePageChange(page + 1)}
              disabled={page >= data.totalPages}
              className="p-1.5 rounded-lg text-slate-400 hover:text-[#D4AF37] hover:bg-[#E7E0D3]/50 disabled:opacity-30 transition-colors"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
