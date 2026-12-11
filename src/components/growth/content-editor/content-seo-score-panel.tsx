"use client";

import { AlertCircle, CheckCircle2, Loader2, RefreshCw, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { SeoScorePayload } from "@/lib/growth/python-client";

interface ContentSeoScorePanelProps {
  seoScore: SeoScorePayload | null;
  isScoring: boolean;
  onRefresh: () => void;
  primaryKeyword?: string | null;
  framework?: string | null;
}

export function ContentSeoScorePanel({
  seoScore,
  isScoring,
  onRefresh,
  primaryKeyword,
  framework,
}: ContentSeoScorePanelProps) {
  return (
    <div
      className="rounded-[28px] border border-[#1E3348] p-5 text-white shadow-[0_20px_50px_-24px_rgba(11,27,43,0.55)]"
      style={{ background: "linear-gradient(160deg, #0B1B2B 0%, #132A40 55%, #0D2235 100%)" }}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[11px] uppercase tracking-[0.14em] text-[#D4AF37]/80">SEO · AEO</p>
          <h3 className="mt-1 text-base font-semibold">优化指标</h3>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="text-white/70 hover:bg-white/10 hover:text-white"
          onClick={onRefresh}
          disabled={isScoring}
        >
          <RefreshCw className={`h-4 w-4 ${isScoring ? "animate-spin" : ""}`} />
        </Button>
      </div>

      {framework || primaryKeyword ? (
        <div className="mt-4 space-y-2 rounded-2xl border border-white/10 bg-white/5 p-3 text-xs">
          {framework ? (
            <div className="flex justify-between gap-2">
              <span className="text-white/50">Framework</span>
              <span className="font-medium text-[#D4AF37]">{framework}</span>
            </div>
          ) : null}
          {primaryKeyword ? (
            <div className="flex justify-between gap-2">
              <span className="text-white/50">主关键词</span>
              <span className="truncate font-medium text-sky-200">{primaryKeyword}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {seoScore ? (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-[#D4AF37]/20 bg-[#D4AF37]/10 p-4 text-center">
              <div className="text-3xl font-bold text-[#F5E6B8]">{seoScore.seo_score}</div>
              <div className="mt-1 text-xs text-white/60">SEO 分</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-center">
              <div className="text-3xl font-bold text-white">{seoScore.aeo_score}</div>
              <div className="mt-1 text-xs text-white/60">AEO 分</div>
            </div>
          </div>
          <p className="text-center text-xs text-white/50">字数 {seoScore.word_count.toLocaleString()}</p>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {seoScore.checks.map((check) => (
              <div key={check.key} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    {check.passed ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : check.earned > 0 ? (
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                    )}
                    <span className="text-xs text-white/90">{check.label}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-white/50">
                    {check.earned}/{check.score}
                  </span>
                </div>
                <p className="mt-1 pl-5 text-[10px] text-white/45">{check.detail}</p>
              </div>
            ))}
          </div>
        </div>
      ) : isScoring ? (
        <div className="mt-8 flex justify-center text-white/60">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : (
        <p className="mt-8 text-center text-sm text-white/50">保存后可刷新 SEO 检测</p>
      )}
    </div>
  );
}
