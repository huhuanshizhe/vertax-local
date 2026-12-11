'use client';

import { forwardRef, useCallback, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import {
  Building2,
  Clock,
  Globe2,
  Lock,
  Pencil,
  Target,
  Award,
  Zap,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { CompanyProfileData } from '@/types/company-profile';
import {
  ProfileArraySectionEditor,
  isArraySectionKey,
} from './profile-array-section-editor';
import { ProfileDraftActionBar } from './profile-draft-action-bar';
import { PROFILE_EDIT_ENTRY_ATTR, focusFirstEditField } from './profile-edit-utils';
import { getTargetRegionLabel } from '@/lib/knowledge/target-regions';
import type { TargetRegionOption } from '@/lib/knowledge/target-regions';
import { TargetIndustriesEditor, TargetRegionsEditor } from './profile-icp-section-editor';
import { ProfileSectionEditFooter } from './profile-section-edit-footer';
import { PROFILE_SECTIONS, type EditableProfileSectionKey, type ProfileSectionKey } from './shared';

export type ProfileEditBuffer = string | unknown[];

interface ProfileMainContentProps {
  profile: CompanyProfileData;
  isReadOnly: boolean;
  editingSection: string | null;
  editBuffer: ProfileEditBuffer;
  isSaving: boolean;
  isEditDirty: boolean;
  showDraftActions: boolean;
  highlightedSection: string | null;
  targetRegionOptions: TargetRegionOption[];
  targetRegionLabelMap: Record<string, string>;
  onEditBufferChange: (value: ProfileEditBuffer) => void;
  onStartEditing: (sectionKey: EditableProfileSectionKey) => void;
  onConfirmSectionEdit: (sectionKey: EditableProfileSectionKey) => void;
  onCancelSectionEdit: (sectionKey: EditableProfileSectionKey) => void;
  onCancelAllModifications: () => void;
  onSaveDraft: () => void;
}

const ProfileEditShell = forwardRef<HTMLDivElement, {
  children: ReactNode;
  className?: string;
}>(function ProfileEditShell({ children, className = '' }, ref) {
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
});

function getSectionIcon(sectionKey: Exclude<ProfileSectionKey, 'companyIntro'>) {
  if (sectionKey === 'coreProducts') return Award;
  if (sectionKey === 'techAdvantages') return Zap;
  if (sectionKey === 'scenarios') return Target;
  return TrendingUp;
}

function getSectionHighlightClass(highlightedSection: string | null, sectionKey: string) {
  return highlightedSection === sectionKey
    ? 'ring-2 ring-[#D4AF37] ring-offset-2 transition-all duration-300'
    : '';
}

/** 固定外框高度，内容在内部滚动；随视口变化但不被内容撑开 */
const SECTION_PANEL_HEIGHT_CLASS =
  'h-[min(400px,calc(100vh-13.5rem))] max-h-[min(400px,calc(100vh-13.5rem))]';

function renderSectionItem(sectionKey: Exclude<ProfileSectionKey, 'companyIntro'>, item: unknown, index: number) {
  const obj = item as Record<string, unknown> | null;
  if (!obj || typeof obj !== 'object') return null;

  if (sectionKey === 'coreProducts') {
    const highlights = Array.isArray(obj.highlights) ? (obj.highlights as string[]) : [];
    return (
      <div key={index} className="rounded-lg bg-[#FFFCF7] px-3 py-2 border border-[#E8E0D0]/80">
        <p className="font-medium text-[#0B1B2B] text-xs">{String(obj.name || '未命名产品')}</p>
        {obj.description ? <p className="text-slate-500 mt-1 text-xs leading-relaxed">{String(obj.description)}</p> : null}
        {highlights.length > 0 ? (
          <ul className="mt-1.5 space-y-0.5">
            {highlights.map((line, lineIndex) => (
              <li key={lineIndex} className="text-[11px] text-slate-500 leading-relaxed before:content-['•'] before:mr-1.5 before:text-[#D4AF37]">
                {line}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }

  if (sectionKey === 'scenarios') {
    return (
      <div key={index} className="rounded-lg bg-[#FFFCF7] px-3 py-2 border border-[#E8E0D0]/80">
        <p className="font-medium text-[#0B1B2B] text-xs">{String(obj.industry || '未命名行业')}</p>
        {obj.scenario ? <p className="text-slate-500 mt-1 text-xs leading-relaxed">{String(obj.scenario)}</p> : null}
        {obj.value ? <p className="text-slate-400 mt-1 text-[11px] leading-relaxed">价值：{String(obj.value)}</p> : null}
      </div>
    );
  }

  const title = String(obj.title || obj.point || '');
  const body = String(obj.description || '');
  return (
    <div key={index} className="rounded-lg bg-[#FFFCF7] px-3 py-2 border border-[#E8E0D0]/80">
      <p className="font-medium text-[#0B1B2B] text-xs">{title || '未填写标题'}</p>
      {body ? <p className="text-slate-500 mt-1 text-xs leading-relaxed">{body}</p> : null}
    </div>
  );
}

export function ProfileMainContent({
  profile,
  isReadOnly,
  editingSection,
  editBuffer,
  isSaving,
  isEditDirty,
  showDraftActions,
  highlightedSection,
  targetRegionOptions,
  targetRegionLabelMap,
  onEditBufferChange,
  onStartEditing,
  onConfirmSectionEdit,
  onCancelSectionEdit,
  onCancelAllModifications,
  onSaveDraft,
}: ProfileMainContentProps) {
  const stringEditValue = typeof editBuffer === 'string' ? editBuffer : '';
  const stringArrayEditValue = Array.isArray(editBuffer)
    ? editBuffer.filter((item): item is string => typeof item === 'string')
    : [];
  const activeEditRef = useRef<HTMLDivElement>(null);
  const draftBarRef = useRef<HTMLDivElement>(null);

  const beginEditSection = useCallback(
    (sectionKey: EditableProfileSectionKey) => (event: MouseEvent) => {
      if (isReadOnly || editingSection === sectionKey) return;
      event.preventDefault();
      onStartEditing(sectionKey);
    },
    [editingSection, isReadOnly, onStartEditing],
  );

  useLayoutEffect(() => {
    if (!editingSection) return;
    focusFirstEditField(activeEditRef.current);
  }, [editingSection]);

  return (
    <div className="relative space-y-4">
      {isReadOnly && (
        <div className="bg-[#D4AF37]/10 border border-[#D4AF37]/30 rounded-xl p-3 flex items-center gap-3">
          <Lock className="text-[#D4AF37] shrink-0" size={16} />
          <p className="text-xs text-[#0B1B2B]">此版本已批准，内容已锁定。如需修改请在协作面板中创建新版本。</p>
        </div>
      )}

      <div id="section-overview" className="scroll-mt-24 bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-5">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-12 h-12 bg-gradient-to-br from-[#D4AF37] to-[#D4AF37]/80 rounded-xl flex items-center justify-center">
            <Building2 size={24} className="text-[#0B1B2B]" />
          </div>
          <div className="flex-1">
            {editingSection === 'companyName' ? (
              <ProfileEditShell ref={activeEditRef}>
                <input
                  autoFocus
                  value={stringEditValue}
                  onChange={(e) => onEditBufferChange(e.target.value)}
                  className="w-full rounded-xl border border-[#D4AF37] bg-[#F0EBD8] px-4 py-2 text-xl font-bold text-[#0B1220] focus:outline-none"
                  placeholder="请输入企业名称"
                />
                <ProfileSectionEditFooter
                  onCancel={() => onCancelSectionEdit('companyName')}
                  onConfirm={() => onConfirmSectionEdit('companyName')}
                />
              </ProfileEditShell>
            ) : (
              <div className="group relative rounded-xl pr-8" {...{ [PROFILE_EDIT_ENTRY_ATTR]: '' }}>
                <h2
                  onMouseDown={beginEditSection('companyName')}
                  className={`${!isReadOnly ? 'cursor-pointer' : ''} text-xl font-bold text-[#0B1220]`}
                >
                  {profile.companyName || '点击编辑企业名称'}
                </h2>
                {!isReadOnly && (
                  <button
                    type="button"
                    onMouseDown={beginEditSection('companyName')}
                    className="absolute right-0 top-0 p-1 text-slate-300 opacity-0 transition-all group-hover:opacity-100 hover:text-[#D4AF37]"
                    aria-label="编辑企业名称"
                  >
                    <Pencil size={14} />
                  </button>
                )}
              </div>
            )}
            <p className="text-sm text-slate-500">企业画像</p>
          </div>
          {profile.lastAnalyzedAt && (
            <span className="text-xs text-slate-400 flex items-center gap-1">
              <Clock size={12} />
              {new Date(profile.lastAnalyzedAt).toLocaleString('zh-CN')}
            </span>
          )}
        </div>

        {editingSection === 'companyIntro' ? (
          <ProfileEditShell ref={activeEditRef}>
            <textarea
              autoFocus
              value={stringEditValue}
              onChange={(e) => onEditBufferChange(e.target.value)}
              className="w-full p-4 bg-[#F0EBD8] border border-[#D4AF37] rounded-xl text-sm text-slate-700 leading-relaxed resize-none focus:outline-none"
              rows={4}
            />
            <ProfileSectionEditFooter
              onCancel={() => onCancelSectionEdit('companyIntro')}
              onConfirm={() => onConfirmSectionEdit('companyIntro')}
            />
          </ProfileEditShell>
        ) : (
          <div
            {...{ [PROFILE_EDIT_ENTRY_ATTR]: '' }}
            onMouseDown={beginEditSection('companyIntro')}
            className={`p-4 bg-[#F0EBD8] rounded-xl ${!isReadOnly ? 'cursor-pointer hover:ring-2 hover:ring-[#D4AF37]/20' : ''} transition-all group relative ${getSectionHighlightClass(highlightedSection, 'companyIntro')}`}
          >
            <p className="text-sm text-slate-600 leading-relaxed">
              {profile.companyIntro || '点击编辑企业简介...'}
            </p>
            {!isReadOnly && <Pencil size={14} className="absolute top-3 right-3 text-slate-300 opacity-0 group-hover:opacity-100" />}
          </div>
        )}
      </div>

      <div id="section-products" className="scroll-mt-24 grid grid-cols-2 items-stretch gap-4">
        {PROFILE_SECTIONS.filter((section) => section.key !== 'companyIntro').map((section) => {
          const SectionIcon = getSectionIcon(section.key);
          const isEditing = editingSection === section.key;
          const value = profile[section.key as keyof CompanyProfileData];
          const items = Array.isArray(value) ? value : [];

          return (
            <div
              key={section.key}
              id={section.key === 'techAdvantages' ? 'section-advantages' : undefined}
              className={`${section.key === 'techAdvantages' ? 'scroll-mt-24 ' : ''}${SECTION_PANEL_HEIGHT_CLASS} flex flex-col overflow-hidden bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-4 group relative transition-all duration-200 ${getSectionHighlightClass(highlightedSection, section.key)}`}
              onMouseEnter={(e) => { const t = e.currentTarget; t.style.borderColor = 'rgba(212,175,55,0.4)'; t.style.boxShadow = '0 4px 16px -4px rgba(212,175,55,0.15)'; t.style.transform = 'translateY(-1px)'; }}
              onMouseLeave={(e) => { const t = e.currentTarget; t.style.borderColor = ''; t.style.boxShadow = ''; t.style.transform = ''; }}
            >
              <div className="mb-3 flex shrink-0 items-center gap-2">
                <SectionIcon size={16} className="text-[#D4AF37]" />
                <h4 className="font-bold text-[#0B1220] text-sm flex-1">{section.label}</h4>
                {!isEditing && !isReadOnly && (
                  <button
                    type="button"
                    {...{ [PROFILE_EDIT_ENTRY_ATTR]: '' }}
                    onMouseDown={beginEditSection(section.key)}
                    className="p-1 text-slate-300 opacity-0 group-hover:opacity-100 hover:text-[#D4AF37] transition-all"
                  >
                    <Pencil size={13} />
                  </button>
                )}
              </div>

              {isEditing && isArraySectionKey(section.key) ? (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  <ProfileEditShell
                    ref={activeEditRef}
                    className="flex min-h-0 flex-1 flex-col overflow-hidden"
                  >
                    <div className="company-profile-section-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
                      <ProfileArraySectionEditor
                        sectionKey={section.key}
                        value={Array.isArray(editBuffer) ? editBuffer : []}
                        onChange={(next) => onEditBufferChange(next)}
                        autoFocus
                      />
                    </div>
                    <ProfileSectionEditFooter
                      onCancel={() => onCancelSectionEdit(section.key)}
                      onConfirm={() => onConfirmSectionEdit(section.key)}
                    />
                  </ProfileEditShell>
                </div>
              ) : (
                <div
                  {...{ [PROFILE_EDIT_ENTRY_ATTR]: '' }}
                  onMouseDown={beginEditSection(section.key)}
                  className={`company-profile-section-scroll min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-1 ${!isReadOnly ? 'cursor-pointer' : ''}`}
                >
                  {items.length > 0 ? (
                    items.map((item: unknown, index: number) => renderSectionItem(section.key, item, index))
                  ) : (
                    <p className="text-xs text-slate-400">暂无数据，点击编辑添加</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div
        id="section-icp"
        className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-5 transition-all duration-200"
        onMouseEnter={(e) => { const t = e.currentTarget; t.style.borderColor = 'rgba(212,175,55,0.4)'; t.style.boxShadow = '0 4px 16px -4px rgba(212,175,55,0.15)'; t.style.transform = 'translateY(-1px)'; }}
        onMouseLeave={(e) => { const t = e.currentTarget; t.style.borderColor = ''; t.style.boxShadow = ''; t.style.transform = ''; }}
      >
        <h3 className="font-bold text-[#0B1220] mb-4 flex items-center gap-2">
          <Users size={18} className="text-[#D4AF37]" />
          目标客户画像 (ICP)
        </h3>

        <div className="grid grid-cols-2 gap-4 mb-4">
          <div className="group relative rounded-xl bg-[#F0EBD8] p-3">
            {editingSection === 'targetIndustries' ? (
              <ProfileEditShell ref={activeEditRef}>
                <TargetIndustriesEditor
                  value={stringArrayEditValue}
                  onChange={(next) => onEditBufferChange(next)}
                  autoFocus
                />
                <ProfileSectionEditFooter
                  onCancel={() => onCancelSectionEdit('targetIndustries')}
                  onConfirm={() => onConfirmSectionEdit('targetIndustries')}
                />
              </ProfileEditShell>
            ) : (
              <div
                {...{ [PROFILE_EDIT_ENTRY_ATTR]: '' }}
                onMouseDown={beginEditSection('targetIndustries')}
                className={`${!isReadOnly ? 'cursor-pointer' : ''}`}
              >
                <div className="mb-2 flex items-center gap-2">
                  <p className="text-xs text-slate-500">目标行业</p>
                  {!isReadOnly && (
                    <Pencil size={12} className="text-slate-300 opacity-0 transition-all group-hover:opacity-100" />
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {profile.targetIndustries?.length > 0 ? (
                    profile.targetIndustries.map((item, index) => (
                      <span key={index} className="rounded border border-[#E8E0D0] bg-[#FFFCF7] px-2 py-1 text-xs text-[#0B1220]">{item}</span>
                    ))
                  ) : (
                    <span className="text-xs text-slate-400">暂无数据，点击编辑</span>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="group relative rounded-xl bg-[#F0EBD8] p-3">
            {editingSection === 'targetRegions' ? (
              <ProfileEditShell ref={activeEditRef}>
                <TargetRegionsEditor
                  value={stringArrayEditValue}
                  options={targetRegionOptions}
                  onChange={(next) => onEditBufferChange(next)}
                  autoFocus
                />
                <ProfileSectionEditFooter
                  onCancel={() => onCancelSectionEdit('targetRegions')}
                  onConfirm={() => onConfirmSectionEdit('targetRegions')}
                />
              </ProfileEditShell>
            ) : (
              <div
                {...{ [PROFILE_EDIT_ENTRY_ATTR]: '' }}
                onMouseDown={beginEditSection('targetRegions')}
                className={`${!isReadOnly ? 'cursor-pointer' : ''}`}
              >
                <div className="mb-2 flex items-center gap-2">
                  <p className="flex items-center gap-1 text-xs text-slate-500">
                    <Globe2 size={12} />
                    目标区域
                  </p>
                  {!isReadOnly && (
                    <Pencil size={12} className="text-slate-300 opacity-0 transition-all group-hover:opacity-100" />
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {profile.targetRegions?.length > 0 ? (
                    profile.targetRegions.map((item, index) => (
                      <span key={index} className="rounded border border-[#E8E0D0] bg-[#FFFCF7] px-2 py-1 text-xs text-[#0B1220]">
                        {getTargetRegionLabel(item, targetRegionLabelMap)}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-slate-400">暂无数据，点击编辑</span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {profile.buyerPersonas?.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            {profile.buyerPersonas.map((persona, index) => (
              <div key={index} className="p-3 border border-[#E8E0D0] rounded-xl bg-[#FFFCF7]">
                <p className="font-medium text-[#0B1220] text-sm">{persona.role}</p>
                {persona.title && <p className="text-xs text-slate-500">{persona.title}</p>}
                {persona.concerns?.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {persona.concerns.map((concern, concernIndex) => (
                      <span key={concernIndex} className="px-2 py-0.5 text-[10px] rounded" style={{ background: 'rgba(212,175,55,0.08)', color: '#B8860B', border: '1px solid rgba(212,175,55,0.15)' }}>{concern}</span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {showDraftActions && isEditDirty ? (
        <ProfileDraftActionBar
          ref={draftBarRef}
          isSaving={isSaving}
          onSaveDraft={onSaveDraft}
          onCancelChanges={onCancelAllModifications}
        />
      ) : null}
    </div>
  );
}
