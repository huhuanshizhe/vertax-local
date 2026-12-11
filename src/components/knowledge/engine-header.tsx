"use client";
import { Link, useNavigate } from "react-router-dom";

/**
 * 知识引擎顶部条 - 统一显示在所有知识引擎子页面
 *
 * 包含：
 * - 左：页面标题 + 说明
 * - 中：5步 Stepper（进度指示器）
 * - 右：主 CTA 按钮 + 最近同步时间
 */

import { useState } from 'react';
import {
  Upload, Sparkles, CheckCircle2, AlertCircle,
  ChevronRight, Clock, Loader2, BookOpen, ArrowRight,
} from 'lucide-react';
import type { StepState, StepStatus, PipelineCounts } from '@/lib/knowledge/pipeline';

// ============================================
// 类型定义
// ============================================

interface EngineHeaderProps {
  title: string;
  description: string;
  steps: StepState[];
  counts: PipelineCounts;
  currentStep: number;
  showProcessingHint?: boolean;
  processingHintLabel?: string;
  primaryAction?: {
    label: string;
    onClick?: () => void;
    href?: string;
    disabled?: boolean;
    loading?: boolean;
    hint?: string;
    icon?: 'sparkles' | 'upload';
    confirm?: {
      title: string;
      message: string;
      confirmText?: string;
      cancelText?: string;
    };
  };
}

// ============================================
// Stepper 组件
// ============================================

function PipelineStepper({
  steps,
  currentStep,
}: {
  steps: StepState[];
  currentStep: number;
}) {
  const navigate = useNavigate();

  const getStepIcon = (status: StepStatus, isCurrentStep: boolean) => {
    if (status === 'DONE') {
      return <CheckCircle2 size={14} style={{ color: '#22C55E' }} />;
    }
    if (status === 'BLOCKED') {
      return <AlertCircle size={14} style={{ color: '#EF4444' }} />;
    }
    if (isCurrentStep) {
      return (
        <div
          className="w-3.5 h-3.5 rounded-full flex items-center justify-center"
          style={{
            background: 'rgba(212,175,55,0.2)',
            border: '1.5px solid #D4AF37',
            boxShadow: '0 0 6px rgba(212,175,55,0.4)',
          }}
        >
          <div className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" />
        </div>
      );
    }
    return (
      <div
        className="w-3.5 h-3.5 rounded-full"
        style={{ border: '1.5px solid rgba(255,255,255,0.2)' }}
      />
    );
  };

  const safeSteps = Array.isArray(steps) ? steps : [];

  return (
    <div className="flex items-center gap-0.5">
      {safeSteps.map((step, idx) => {
        const isCurrentStep = idx + 1 === currentStep;
        const isDone = step.status === 'DONE';
        const isLast = idx === safeSteps.length - 1;

        return (
          <div key={step.key} className="flex items-center">
            <button
              type="button"
              onClick={() => navigate(step.href)}
              className="group flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-colors"
              style={
                isCurrentStep
                  ? {
                      background: 'rgba(212,175,55,0.1)',
                      border: '1px solid rgba(212,175,55,0.2)',
                    }
                  : {
                      background: 'transparent',
                      border: '1px solid transparent',
                    }
              }
              title={step.blocker || step.label}
            >
              {getStepIcon(step.status, isCurrentStep)}
              <span
                className="text-[11px] whitespace-nowrap font-medium transition-colors"
                style={{
                  color: isDone
                    ? '#22C55E'
                    : step.status === 'BLOCKED'
                    ? '#EF4444'
                    : isCurrentStep
                    ? '#D4AF37'
                    : 'rgba(255,255,255,0.35)',
                }}
              >
                {step.label}
              </span>
            </button>

            {!isLast && (
              <ChevronRight
                size={11}
                style={{ color: 'rgba(255,255,255,0.15)', margin: '0 1px' }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ============================================
// 主组件
// ============================================

export function EngineHeader({
  title,
  description,
  steps,
  counts,
  currentStep,
  showProcessingHint = true,
  processingHintLabel = '个文件处理中',
  primaryAction,
}: EngineHeaderProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const formatDate = (date: Date | null) => {
    if (!date) return '暂无记录';
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return '刚刚';
    if (minutes < 60) return `${minutes} 分钟前`;
    if (hours < 24) return `${hours} 小时前`;
    if (days < 7) return `${days} 天前`;
    return new Date(date).toLocaleDateString('zh-CN');
  };

  const processingHint =
    showProcessingHint && counts.assetsProcessing > 0
      ? `${counts.assetsProcessing} ${processingHintLabel}`
      : null;

  const getPrimaryActionStyle = () => {
    if (!primaryAction) return {};
    if (primaryAction.loading) {
      return {
        background: 'linear-gradient(135deg, #E6C34A 0%, #D4AF37 100%)',
        color: '#0B1220',
        cursor: 'wait',
        border: '1px solid rgba(230,195,74,0.55)',
        boxShadow: '0 4px 18px -4px rgba(212,175,55,0.55)',
        opacity: 1,
      };
    }
    if (primaryAction.disabled) {
      return {
        background: 'rgba(255,255,255,0.05)',
        color: 'rgba(255,255,255,0.25)',
        cursor: 'not-allowed',
        border: '1px solid rgba(255,255,255,0.06)',
      };
    }
    return {
      background: 'linear-gradient(135deg, #D4AF37 0%, #C4A028 100%)',
      color: '#0B1220',
      boxShadow: '0 2px 12px -2px rgba(212,175,55,0.4)',
      border: '1px solid rgba(212,175,55,0.3)',
    };
  };

  const primaryIcon = primaryAction?.icon === 'upload' ? <Upload size={15} /> : <Sparkles size={15} />;

  const triggerPrimaryAction = () => {
    if (!primaryAction?.onClick || primaryAction.disabled || primaryAction.loading) return;
    if (primaryAction.confirm) {
      setConfirmOpen(true);
      return;
    }
    primaryAction.onClick();
  };

  const handleConfirm = () => {
    setConfirmOpen(false);
    primaryAction?.onClick?.();
  };

  return (
    <>
      <div
        className="px-5 py-3"
        style={{
          background: '#0B1220',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          borderBottom: '1px solid rgba(212,175,55,0.1)',
          boxShadow: '0 1px 0 rgba(255,255,255,0.02), 0 8px 28px -6px rgba(0,0,0,0.55)',
        }}
      >
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(220px,28%)_minmax(360px,44%)_minmax(220px,28%)] lg:items-center lg:gap-5">
        {/* Left: Title + Description */}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BookOpen size={18} style={{ color: '#D4AF37' }} />
            <h1 className="text-[15px] font-bold text-white">{title}</h1>
          </div>
          <p className="text-[11px] ml-[26px] mt-0.5" style={{ color: 'rgba(255,255,255,0.4)' }}>
            {description}
          </p>
        </div>

        {/* Center: Stepper */}
        <div className="min-w-0 flex justify-start lg:justify-start">
          <PipelineStepper steps={steps} currentStep={currentStep} />
        </div>

        {/* Right: CTA + Meta */}
        <div className="min-w-0 flex flex-wrap items-center gap-2.5 lg:justify-end">
          {/* Processing Indicator */}
          {processingHint && (
            <div
              className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-[10px]"
              style={{
                background: 'rgba(245,158,11,0.1)',
                color: '#F59E0B',
                border: '1px solid rgba(245,158,11,0.2)',
              }}
            >
              <Loader2 size={11} className="animate-spin" />
              {processingHint}
            </div>
          )}

          {/* Last Sync Time */}
          <div
            className="flex items-center gap-1 text-[10px]"
            style={{ color: 'rgba(255,255,255,0.3)' }}
          >
            <Clock size={10} />
            <span>{formatDate(counts.lastUpdatedAt)}</span>
          </div>

          {/* Primary CTA */}
          {primaryAction && (
            <div className="relative">
              {primaryAction.href ? (
                <Link
                  to={primaryAction.href}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all"
                  style={
                    primaryAction.disabled
                      ? {
                          background: 'rgba(255,255,255,0.05)',
                          color: 'rgba(255,255,255,0.25)',
                          cursor: 'not-allowed',
                          pointerEvents: 'none',
                          border: '1px solid rgba(255,255,255,0.06)',
                        }
                      : {
                          background: 'linear-gradient(135deg, #D4AF37 0%, #C4A028 100%)',
                          color: '#0B1220',
                          boxShadow: '0 2px 12px -2px rgba(212,175,55,0.4)',
                          border: '1px solid rgba(212,175,55,0.3)',
                        }
                  }
                >
                  <Upload size={15} />
                  {primaryAction.label}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    triggerPrimaryAction();
                  }}
                  disabled={primaryAction.disabled || primaryAction.loading}
                  className="flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all"
                  style={getPrimaryActionStyle()}
                >
                  {primaryAction.loading ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    primaryIcon
                  )}
                  {primaryAction.label}
                </button>
              )}

              {/* Hint Tooltip */}
              {primaryAction.hint && !primaryAction.disabled && (
                <div
                  className="absolute top-full mt-1.5 right-0 px-2.5 py-1.5 rounded-lg text-[10px] whitespace-nowrap z-20"
                  style={{
                    background: '#0F1728',
                    color: 'rgba(255,255,255,0.5)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
                  }}
                >
                  {primaryAction.hint}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      </div>

      {primaryAction?.confirm && confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(11,18,32,0.6)' }}>
          <div className="w-full max-w-md rounded-2xl overflow-hidden" style={{ background: '#FFFCF7', border: '1px solid #E8E0D0', boxShadow: '0 16px 48px -12px rgba(0,0,0,0.35)' }}>
            <div className="px-5 py-4" style={{ borderBottom: '1px solid #E8E0D0', background: '#F7F3E8' }}>
              <p className="text-sm font-bold text-[#0B1220]">{primaryAction.confirm.title}</p>
            </div>
            <div className="px-5 py-4">
              <p className="text-sm text-slate-600 whitespace-pre-line">{primaryAction.confirm.message}</p>
            </div>
            <div className="px-5 py-3 flex items-center justify-end gap-2" style={{ borderTop: '1px solid #E8E0D0' }}>
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setConfirmOpen(false);
                }}
                className="px-3 py-1.5 text-xs rounded-lg border border-[#E8E0D0] text-slate-500 hover:bg-[#F7F3E8] transition-colors"
              >
                {primaryAction.confirm.cancelText || '取消'}
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  handleConfirm();
                }}
                className="px-3 py-1.5 text-xs rounded-lg font-medium text-[#0B1220]"
                style={{ background: 'linear-gradient(135deg, #D4AF37 0%, #C4A028 100%)' }}
              >
                {primaryAction.confirm.confirmText || '确认'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ============================================
// 下一步引导 Banner
// ============================================

/**
 * 在当前步骤完成后，在页面底部渲染"继续下一步"引导条
 * 由各页面自行在内容末尾渲染
 */
export function NextStepBanner({
  steps,
  currentStep,
}: {
  steps: StepState[];
  currentStep: number;
}) {
  const safeSteps = Array.isArray(steps) ? steps : [];
  const currentStepData = safeSteps[currentStep - 1];
  const nextStepData = safeSteps[currentStep]; // currentStep 是 1-based，steps 是 0-based，所以 steps[currentStep] 就是下一步

  // 当前步骤未完成或没有下一步，不显示
  if (!currentStepData || currentStepData.status !== 'DONE' || !nextStepData) return null;

  return (
    <div
      className="mx-5 mb-5 px-5 py-4 rounded-2xl flex items-center justify-between"
      style={{
        background: 'rgba(212,175,55,0.04)',
        border: '1px solid rgba(212,175,55,0.15)',
      }}
    >
      <div className="flex items-center gap-3">
        <CheckCircle2 size={18} style={{ color: '#22C55E' }} />
        <div>
          <p className="text-sm font-semibold text-[#0B1220]">
            当前步骤已完成：{currentStepData.label}
          </p>
          <p className="text-xs mt-0.5" style={{ color: 'rgba(0,0,0,0.4)' }}>
            下一步：{nextStepData.label}
          </p>
        </div>
      </div>
      <Link
        to={nextStepData.href}
        className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all"
        style={{
          background: 'linear-gradient(135deg, #D4AF37 0%, #C4A028 100%)',
          color: '#0B1220',
          boxShadow: '0 2px 12px -2px rgba(212,175,55,0.4)',
        }}
      >
        继续下一步
        <ArrowRight size={15} />
      </Link>
    </div>
  );
}

// ============================================
// 空态引导组件
// ============================================

interface EmptyStateGuideProps {
  currentStep: number;
  steps: StepState[];
  blocker?: string;
  onUploadClick?: () => void;
}

export function EmptyStateGuide({ currentStep, steps, blocker, onUploadClick }: EmptyStateGuideProps) {
  const currentStepData = steps[currentStep - 1];
  const nextStepData = steps[currentStep] || null;

  return (
    <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
      <div
        className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
        style={{
          background: 'rgba(212,175,55,0.08)',
          border: '1px solid rgba(212,175,55,0.2)',
          boxShadow: '0 0 24px rgba(212,175,55,0.1)',
        }}
      >
        <AlertCircle size={28} style={{ color: '#D4AF37' }} />
      </div>

      <h3 className="text-lg font-bold mb-2" style={{ color: '#0B1B2B' }}>
        当前处于第 {currentStep} 步：{currentStepData?.label}
      </h3>

      {blocker ? (
        <p className="text-sm mb-5" style={{ color: '#EF4444' }}>{blocker}</p>
      ) : (
        <p className="text-sm mb-5" style={{ color: 'rgba(0,0,0,0.45)' }}>
          完成此步骤后，可以继续{nextStepData?.label || '下一步'}
        </p>
      )}

      {currentStepData && currentStep === 1 && onUploadClick ? (
        <button
          type="button"
          onClick={onUploadClick}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all"
          style={{
            background: '#D4AF37',
            color: '#0B1220',
            boxShadow: '0 4px 16px -2px rgba(212,175,55,0.35)',
          }}
        >
          <Upload size={15} />
          上传资料
        </button>
      ) : currentStepData ? (
        <Link
          to={currentStepData.href}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all"
          style={{
            background: currentStep === 1 ? '#D4AF37' : 'linear-gradient(135deg, #D4AF37 0%, #C4A028 100%)',
            color: '#0B1220',
            boxShadow: '0 4px 16px -2px rgba(212,175,55,0.35)',
          }}
        >
          {currentStep === 1 ? <Upload size={15} /> : <Sparkles size={15} />}
          {currentStep === 1 ? '上传资料' : `去${currentStepData.label}`}
        </Link>
      ) : null}
    </div>
  );
}
