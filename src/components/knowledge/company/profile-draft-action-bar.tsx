'use client';

import { forwardRef } from 'react';

interface ProfileDraftActionBarProps {
  isSaving: boolean;
  onSaveDraft: () => void;
  onCancelChanges: () => void;
}

export const ProfileDraftActionBar = forwardRef<HTMLDivElement, ProfileDraftActionBarProps>(
  function ProfileDraftActionBar({ isSaving, onSaveDraft, onCancelChanges }, ref) {
    return (
      <div ref={ref} className="sticky bottom-3 z-30 mt-4 flex justify-center">
        <div
          className="flex w-full max-w-xl items-center justify-between gap-3 rounded-2xl border border-[#E8E0D0] bg-[#FFFCF7]/95 px-4 py-3 shadow-[0_8px_32px_-8px_rgba(11,27,43,0.18)] backdrop-blur-sm"
          role="toolbar"
          aria-label="草稿操作"
        >
          <p className="text-xs font-medium text-[#0B1220]">有未保存修改</p>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={onCancelChanges}
              disabled={isSaving}
              className="rounded-lg border border-[#E8E0D0] px-3 py-1.5 text-xs text-slate-600 hover:bg-[#F7F3E8] disabled:opacity-50"
            >
              取消修改
            </button>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={onSaveDraft}
              disabled={isSaving}
              className="rounded-lg bg-[#D4AF37] px-3 py-1.5 text-xs font-medium text-[#0B1220] hover:bg-[#c9a432] disabled:opacity-50"
            >
              {isSaving ? '保存中...' : '保存草稿'}
            </button>
          </div>
        </div>
      </div>
    );
  },
);
