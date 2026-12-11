'use client';
import { Link } from "react-router-dom";

import { AlertCircle, Building2, FileStack, Loader2, Sparkles, Upload } from 'lucide-react';
import type { PipelineStatus } from '@/lib/knowledge/pipeline';
import { getAppTimeZone } from '@/lib/timezone';

interface EmptyProfileStateProps {
  hasPrerequisites: boolean;
  pipelineStatus: PipelineStatus | null;
  assetCount: number;
  evidenceCount?: number;
  isAnalyzing: boolean;
  analyzingStartedAt?: Date | null;
  onAnalyze: () => void;
}

export function EmptyProfileState({
  hasPrerequisites,
  pipelineStatus: _pipelineStatus,
  assetCount,
  evidenceCount = 0,
  isAnalyzing,
  analyzingStartedAt,
  onAnalyze,
}: EmptyProfileStateProps) {
  return (
    <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-8">
      {!hasPrerequisites ? (
        <div className="text-center py-8">
          <div className="w-16 h-16 rounded-2xl bg-[rgba(212,175,55,0.12)] border border-[rgba(212,175,55,0.3)] flex items-center justify-center mx-auto mb-4">
            <AlertCircle size={28} className="text-[#D4AF37]" />
          </div>
          <h3 className="text-lg font-bold text-[#0B1220] mb-2">尚未生成企业档案</h3>
          <p className="text-sm text-slate-500 mb-2">需要先在资料库中完成至少 1 个可分析素材</p>
          <div className="flex items-center justify-center gap-6 my-6">
            <div className="flex flex-col items-center gap-2">
              <div className="w-10 h-10 rounded-full flex items-center justify-center" style={
                assetCount >= 1
                  ? { background: 'rgba(212,175,55,0.12)', color: '#B8860B' }
                  : { background: 'rgba(0,0,0,0.04)', color: '#94A3B8' }
              }>
                <FileStack size={18} />
              </div>
              <span className="text-xs text-slate-500">
                可分析素材: {assetCount}
              </span>
            </div>
          </div>
          <Link
            to="/customer/knowledge/assets"
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#D4AF37] text-[#0B1220] rounded-xl text-sm font-medium hover:bg-[#D4AF37]/90 transition-colors shadow-[0_4px_16px_-2px_rgba(212,175,55,0.35)]"
          >
            <Upload size={16} />
            去资料库上传
          </Link>
        </div>
      ) : (
        <div className="text-center py-8">
          <div className="w-16 h-16 rounded-2xl bg-[rgba(212,175,55,0.12)] border border-[rgba(212,175,55,0.3)] flex items-center justify-center mx-auto mb-4">
            <Building2 size={28} className="text-[#D4AF37]" />
          </div>
          <h3 className="text-lg font-bold text-[#0B1220] mb-2">准备生成企业档案</h3>
          <p className="text-sm text-slate-500 mb-4">
            已有 {assetCount} 个可分析素材
          </p>
          {isAnalyzing && analyzingStartedAt && (
            <p className="mb-4 text-xs text-slate-500">
              更新开始于 {new Intl.DateTimeFormat('zh-CN', {
                timeZone: getAppTimeZone(),
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              }).format(analyzingStartedAt)}
            </p>
          )}
          {evidenceCount > 0 && evidenceCount < 3 && (
            <p className="text-xs text-[#B8860B] mb-4">
              建议先补齐证据(≥3条)以获得更好的分析效果
            </p>
          )}
          <button
            type="button"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onAnalyze();
            }}
            disabled={isAnalyzing}
            className="inline-flex items-center gap-2 px-6 py-3 bg-[#D4AF37] text-[#0B1220] rounded-xl text-sm font-medium hover:bg-[#D4AF37]/90 transition-colors disabled:opacity-50 shadow-[0_4px_16px_-2px_rgba(212,175,55,0.35)]"
          >
            {isAnalyzing ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                AI 分析中...
              </>
            ) : (
              <>
                <Sparkles size={16} />
                一键生成企业档案
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}