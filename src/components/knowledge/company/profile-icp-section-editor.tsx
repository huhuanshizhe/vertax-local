'use client';

import { Check } from 'lucide-react';
import type { TargetRegionOption } from '@/lib/knowledge/target-regions';

function fieldClassName(extra?: string) {
  return [
    'w-full rounded-lg border border-[#E8E0D0] bg-[#FFFCF7] px-3 py-2 text-sm text-[#0B1220]',
    'placeholder:text-slate-400 focus:border-[#D4AF37] focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/20',
    extra,
  ]
    .filter(Boolean)
    .join(' ');
}

function linesToList(text: string) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function listToLines(items: string[] | undefined) {
  return (items ?? []).join('\n');
}

export function TargetIndustriesEditor({
  value,
  onChange,
  autoFocus,
}: {
  value: string[];
  onChange: (value: string[]) => void;
  autoFocus?: boolean;
}) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-slate-500">目标行业（每行一条）</label>
      <textarea
        autoFocus={autoFocus}
        value={listToLines(value)}
        onChange={(e) => onChange(linesToList(e.target.value))}
        className={fieldClassName('min-h-[120px] resize-y')}
        placeholder={'动物医疗\n兽医教育\n宠物护理'}
        rows={5}
      />
    </div>
  );
}

export function TargetRegionsEditor({
  value,
  options,
  onChange,
  autoFocus,
}: {
  value: string[];
  options: TargetRegionOption[];
  onChange: (value: string[]) => void;
  autoFocus?: boolean;
}) {
  const selected = new Set(value);

  const toggle = (key: string) => {
    if (selected.has(key)) {
      onChange(value.filter((item) => item !== key));
      return;
    }
    onChange([...value, key]);
  };

  return (
    <div>
      <label className="mb-2 block text-xs font-medium text-slate-500">目标区域（从列表中选择）</label>
      <div className="company-profile-section-scroll max-h-[220px] space-y-1 overflow-y-auto overscroll-contain rounded-xl border border-[#E8E0D0] bg-[#FFFCF7] p-2">
        {options.map((option, index) => {
          const isSelected = selected.has(option.key);
          return (
            <button
              key={option.key}
              type="button"
              autoFocus={autoFocus && index === 0}
              onClick={() => toggle(option.key)}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                isSelected
                  ? 'bg-[#D4AF37]/15 text-[#0B1220] ring-1 ring-[#D4AF37]/40'
                  : 'text-slate-600 hover:bg-[#F7F3E8]'
              }`}
            >
              <span>{option.labelZh}</span>
              {isSelected ? <Check size={14} className="shrink-0 text-[#B8860B]" /> : null}
            </button>
          );
        })}
      </div>
      {value.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {value.map((key) => {
            const label = options.find((item) => item.key === key)?.labelZh ?? key;
            return (
              <span
                key={key}
                className="rounded border border-[#E8E0D0] bg-[#FFFCF7] px-2 py-1 text-xs text-[#0B1220]"
              >
                {label}
              </span>
            );
          })}
        </div>
      ) : (
        <p className="mt-2 text-xs text-slate-400">请至少选择一个目标区域</p>
      )}
    </div>
  );
}

export function isIcpSectionKey(key: string): key is 'targetIndustries' | 'targetRegions' {
  return key === 'targetIndustries' || key === 'targetRegions';
}

export function cloneStringArraySectionValue(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}
