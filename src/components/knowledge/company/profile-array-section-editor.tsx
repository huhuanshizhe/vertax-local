'use client';

import type { ReactNode } from 'react';
import { GripVertical, Plus, Trash2 } from 'lucide-react';
import type { CompanyProfileData } from '@/types/company-profile';
import type { ProfileSectionKey } from './shared';

type ArraySectionKey = 'coreProducts' | 'techAdvantages' | 'scenarios' | 'differentiators';

const ARRAY_SECTION_KEYS = new Set<ArraySectionKey>([
  'coreProducts',
  'techAdvantages',
  'scenarios',
  'differentiators',
]);

export function isArraySectionKey(key: string): key is ArraySectionKey {
  return ARRAY_SECTION_KEYS.has(key as ArraySectionKey);
}

function fieldClassName(extra?: string) {
  return [
    'w-full rounded-lg border border-[#E8E0D0] bg-[#FFFCF7] px-3 py-2 text-sm text-[#0B1220]',
    'placeholder:text-slate-400 focus:border-[#D4AF37] focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/20',
    extra,
  ]
    .filter(Boolean)
    .join(' ');
}

function labelClassName() {
  return 'mb-1 block text-xs font-medium text-slate-500';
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

function ItemShell({
  index,
  title,
  onRemove,
  children,
}: {
  index: number;
  title: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-[#E8E0D0] bg-[#FFFCF7] p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#0B1220]">
          <GripVertical size={14} className="text-slate-300" />
          <span>
            {title} {index + 1}
          </span>
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-slate-500 hover:bg-red-50 hover:text-red-600"
        >
          <Trash2 size={12} />
          删除
        </button>
      </div>
      {children}
    </div>
  );
}

function CoreProductsEditor({
  items,
  onChange,
  autoFocus,
}: {
  items: CompanyProfileData['coreProducts'];
  onChange: (items: CompanyProfileData['coreProducts']) => void;
  autoFocus?: boolean;
}) {
  const updateItem = (index: number, patch: Partial<CompanyProfileData['coreProducts'][number]>) => {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const removeItem = (index: number) => {
    onChange(items.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-3">
      {items.map((item, index) => (
        <ItemShell key={index} index={index} title="产品" onRemove={() => removeItem(index)}>
          <div>
            <label className={labelClassName()}>产品名称</label>
            <input
              autoFocus={autoFocus && index === 0}
              value={item.name ?? ''}
              onChange={(e) => updateItem(index, { name: e.target.value })}
              className={fieldClassName()}
              placeholder="例如：兽医骨科植入物与器械系统"
            />
          </div>
          <div>
            <label className={labelClassName()}>简要描述</label>
            <textarea
              value={item.description ?? ''}
              onChange={(e) => updateItem(index, { description: e.target.value })}
              className={fieldClassName('min-h-[72px] resize-y')}
              placeholder="一句话说明产品定位或价值"
              rows={2}
            />
          </div>
          <div>
            <label className={labelClassName()}>核心亮点（每行一条）</label>
            <textarea
              value={listToLines(item.highlights)}
              onChange={(e) => updateItem(index, { highlights: linesToList(e.target.value) })}
              className={fieldClassName('min-h-[88px] resize-y')}
              placeholder={'规格精细化：覆盖多直径系统\n解剖适配设计'}
              rows={3}
            />
          </div>
        </ItemShell>
      ))}
      <button
        type="button"
        onClick={() => onChange([...items, { name: '', description: '', highlights: [] }])}
        className="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-[#D4AF37]/40 py-2 text-xs font-medium text-[#7A5B00] hover:bg-[#D4AF37]/5"
      >
        <Plus size={14} />
        添加产品
      </button>
    </div>
  );
}

function TechAdvantagesEditor({
  items,
  onChange,
  autoFocus,
}: {
  items: CompanyProfileData['techAdvantages'];
  onChange: (items: CompanyProfileData['techAdvantages']) => void;
  autoFocus?: boolean;
}) {
  const updateItem = (index: number, patch: Partial<CompanyProfileData['techAdvantages'][number]>) => {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  return (
    <div className="space-y-3">
      {items.map((item, index) => (
        <ItemShell
          key={index}
          index={index}
          title="优势"
          onRemove={() => onChange(items.filter((_, i) => i !== index))}
        >
          <div>
            <label className={labelClassName()}>优势标题</label>
            <input
              autoFocus={autoFocus && index === 0}
              value={item.title ?? ''}
              onChange={(e) => updateItem(index, { title: e.target.value })}
              className={fieldClassName()}
              placeholder="例如：训销一体生态闭环"
            />
          </div>
          <div>
            <label className={labelClassName()}>具体说明</label>
            <textarea
              value={item.description ?? ''}
              onChange={(e) => updateItem(index, { description: e.target.value })}
              className={fieldClassName('min-h-[72px] resize-y')}
              rows={3}
            />
          </div>
        </ItemShell>
      ))}
      <button
        type="button"
        onClick={() => onChange([...items, { title: '', description: '' }])}
        className="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-[#D4AF37]/40 py-2 text-xs font-medium text-[#7A5B00] hover:bg-[#D4AF37]/5"
      >
        <Plus size={14} />
        添加技术优势
      </button>
    </div>
  );
}

function ScenariosEditor({
  items,
  onChange,
  autoFocus,
}: {
  items: CompanyProfileData['scenarios'];
  onChange: (items: CompanyProfileData['scenarios']) => void;
  autoFocus?: boolean;
}) {
  const updateItem = (index: number, patch: Partial<CompanyProfileData['scenarios'][number]>) => {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  return (
    <div className="space-y-3">
      {items.map((item, index) => (
        <ItemShell
          key={index}
          index={index}
          title="场景"
          onRemove={() => onChange(items.filter((_, i) => i !== index))}
        >
          <div>
            <label className={labelClassName()}>适用行业</label>
            <input
              autoFocus={autoFocus && index === 0}
              value={item.industry ?? ''}
              onChange={(e) => updateItem(index, { industry: e.target.value })}
              className={fieldClassName()}
              placeholder="例如：动物医院 / 兽医诊所"
            />
          </div>
          <div>
            <label className={labelClassName()}>应用场景</label>
            <textarea
              value={item.scenario ?? ''}
              onChange={(e) => updateItem(index, { scenario: e.target.value })}
              className={fieldClassName('min-h-[64px] resize-y')}
              rows={2}
            />
          </div>
          <div>
            <label className={labelClassName()}>客户价值（可选）</label>
            <textarea
              value={item.value ?? ''}
              onChange={(e) => updateItem(index, { value: e.target.value })}
              className={fieldClassName('min-h-[64px] resize-y')}
              rows={2}
            />
          </div>
        </ItemShell>
      ))}
      <button
        type="button"
        onClick={() => onChange([...items, { industry: '', scenario: '', value: '' }])}
        className="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-[#D4AF37]/40 py-2 text-xs font-medium text-[#7A5B00] hover:bg-[#D4AF37]/5"
      >
        <Plus size={14} />
        添加应用场景
      </button>
    </div>
  );
}

function DifferentiatorsEditor({
  items,
  onChange,
  autoFocus,
}: {
  items: CompanyProfileData['differentiators'];
  onChange: (items: CompanyProfileData['differentiators']) => void;
  autoFocus?: boolean;
}) {
  const updateItem = (index: number, patch: Partial<CompanyProfileData['differentiators'][number]>) => {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  return (
    <div className="space-y-3">
      {items.map((item, index) => (
        <ItemShell
          key={index}
          index={index}
          title="差异点"
          onRemove={() => onChange(items.filter((_, i) => i !== index))}
        >
          <div>
            <label className={labelClassName()}>差异化要点</label>
            <input
              autoFocus={autoFocus && index === 0}
              value={item.point ?? ''}
              onChange={(e) => updateItem(index, { point: e.target.value })}
              className={fieldClassName()}
              placeholder="例如：教育 + 零售双轮驱动"
            />
          </div>
          <div>
            <label className={labelClassName()}>优势说明</label>
            <textarea
              value={item.description ?? ''}
              onChange={(e) => updateItem(index, { description: e.target.value })}
              className={fieldClassName('min-h-[72px] resize-y')}
              rows={3}
            />
          </div>
        </ItemShell>
      ))}
      <button
        type="button"
        onClick={() => onChange([...items, { point: '', description: '' }])}
        className="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-[#D4AF37]/40 py-2 text-xs font-medium text-[#7A5B00] hover:bg-[#D4AF37]/5"
      >
        <Plus size={14} />
        添加差异化优势
      </button>
    </div>
  );
}

export function createEmptyArraySection(sectionKey: ArraySectionKey): unknown[] {
  if (sectionKey === 'coreProducts') return [{ name: '', description: '', highlights: [] }];
  if (sectionKey === 'techAdvantages') return [{ title: '', description: '' }];
  if (sectionKey === 'scenarios') return [{ industry: '', scenario: '', value: '' }];
  return [{ point: '', description: '' }];
}

export function cloneArraySectionValue(sectionKey: ProfileSectionKey, value: unknown): unknown[] {
  const items = Array.isArray(value) ? value : [];
  if (items.length > 0) {
    return JSON.parse(JSON.stringify(items)) as unknown[];
  }
  if (isArraySectionKey(sectionKey)) {
    return createEmptyArraySection(sectionKey);
  }
  return [];
}

interface ProfileArraySectionEditorProps {
  sectionKey: ArraySectionKey;
  value: unknown[];
  onChange: (value: unknown[]) => void;
  autoFocus?: boolean;
}

export function ProfileArraySectionEditor({ sectionKey, value, onChange, autoFocus }: ProfileArraySectionEditorProps) {
  if (sectionKey === 'coreProducts') {
    return (
      <CoreProductsEditor
        items={value as CompanyProfileData['coreProducts']}
        onChange={onChange as (items: CompanyProfileData['coreProducts']) => void}
        autoFocus={autoFocus}
      />
    );
  }
  if (sectionKey === 'techAdvantages') {
    return (
      <TechAdvantagesEditor
        items={value as CompanyProfileData['techAdvantages']}
        onChange={onChange as (items: CompanyProfileData['techAdvantages']) => void}
        autoFocus={autoFocus}
      />
    );
  }
  if (sectionKey === 'scenarios') {
    return (
      <ScenariosEditor
        items={value as CompanyProfileData['scenarios']}
        onChange={onChange as (items: CompanyProfileData['scenarios']) => void}
        autoFocus={autoFocus}
      />
    );
  }
  return (
    <DifferentiatorsEditor
      items={value as CompanyProfileData['differentiators']}
      onChange={onChange as (items: CompanyProfileData['differentiators']) => void}
      autoFocus={autoFocus}
    />
  );
}
