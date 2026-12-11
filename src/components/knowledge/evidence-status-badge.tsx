"use client";

import { Loader2, ShieldCheck, AlertCircle, Clock, ShieldQuestion, RotateCw } from 'lucide-react';
import { useState } from 'react';

export type EvidenceExtractionStatus = 'untracked' | 'queued' | 'extracting' | 'ready' | 'failed';

const CONFIG: Record<EvidenceExtractionStatus, {
  label: string;
  bg: string;
  color: string;
  border: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = {
  untracked: {
    label: '待抽取证据',
    bg: 'rgba(100,116,139,0.08)',
    color: '#64748B',
    border: 'rgba(100,116,139,0.18)',
    icon: ShieldQuestion,
  },
  queued: {
    label: '证据抽取排队',
    bg: 'rgba(168,85,247,0.08)',
    color: '#9333EA',
    border: 'rgba(168,85,247,0.2)',
    icon: Clock,
  },
  extracting: {
    label: '正在抽取证据',
    bg: 'rgba(245,158,11,0.10)',
    color: '#B45309',
    border: 'rgba(245,158,11,0.25)',
    icon: Loader2,
  },
  ready: {
    label: '证据已提取',
    bg: 'rgba(34,197,94,0.10)',
    color: '#15803D',
    border: 'rgba(34,197,94,0.25)',
    icon: ShieldCheck,
  },
  failed: {
    label: '证据抽取失败',
    bg: 'rgba(239,68,68,0.08)',
    color: '#DC2626',
    border: 'rgba(239,68,68,0.22)',
    icon: AlertCircle,
  },
};

export function EvidenceStatusBadge({
  status,
  count,
  errorMessage,
  onRetry,
  onView,
  size = 'xs',
}: {
  status: EvidenceExtractionStatus;
  count?: number;
  errorMessage?: string;
  onRetry?: () => Promise<void> | void;
  onView?: () => void;
  size?: 'xs' | 'sm';
}) {
  const cfg = CONFIG[status];
  const Icon = cfg.icon;
  const spinning = status === 'extracting' || status === 'queued';
  const readyCount = status === 'ready' ? (count ?? 0) : 0;
  const canView = !!onView && status === 'ready' && readyCount > 0;
  const canRetry = !canView && !!onRetry && (status === 'untracked' || status === 'failed');
  const [isRetrying, setIsRetrying] = useState(false);

  const isEmptyReady = status === 'ready' && readyCount === 0;
  const displayCfg = isEmptyReady
    ? { bg: 'rgba(100,116,139,0.12)', color: '#64748B', border: 'rgba(100,116,139,0.22)' }
    : cfg;

  let label = cfg.label;
  if (status === 'ready') {
    label = `${readyCount} 条证据`;
  }

  const handleRetry = async () => {
    if (!onRetry || isRetrying) return;
    setIsRetrying(true);
    try {
      await onRetry();
    } finally {
      setIsRetrying(false);
    }
  };

  const RetryIcon = isRetrying ? Loader2 : RotateCw;

  const content = (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-medium whitespace-nowrap ${
        size === 'xs' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-xs'
      }`}
      style={{ background: displayCfg.bg, color: displayCfg.color, border: `1px solid ${displayCfg.border}` }}
      title={status === 'failed' && errorMessage ? errorMessage : undefined}
    >
      <Icon size={size === 'xs' ? 10 : 12} className={spinning ? 'animate-spin' : ''} />
      {label}
    </span>
  );

  if (canView) {
    return (
      <button
        type="button"
        onClick={onView}
        className="inline-flex items-center rounded-full transition-all cursor-pointer"
        title="查看证据"
      >
        {content}
      </button>
    );
  }

  if (!canRetry) return content;

  return (
    <button
      type="button"
      onClick={handleRetry}
      disabled={isRetrying}
      className="inline-flex items-center gap-1 rounded-full transition-all disabled:opacity-50 cursor-pointer"
      title={status === 'failed' && errorMessage ? `${errorMessage}（点击重试）` : '点击抽取证据'}
    >
      {content}
      <RetryIcon
        size={size === 'xs' ? 10 : 12}
        className={isRetrying ? 'animate-spin' : ''}
        style={{ color: cfg.color }}
      />
    </button>
  );
}
