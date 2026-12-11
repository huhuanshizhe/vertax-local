'use client';

interface ProfileSectionEditFooterProps {
  onCancel: () => void;
  onConfirm: () => void;
}

export function ProfileSectionEditFooter({ onCancel, onConfirm }: ProfileSectionEditFooterProps) {
  return (
    <div className="mt-3 flex shrink-0 justify-end gap-2 border-t border-[#E8E0D0]/80 pt-3">
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onCancel}
        className="rounded-lg border border-[#E8E0D0] px-3 py-1.5 text-xs text-slate-600 hover:bg-[#F7F3E8]"
      >
        取消
      </button>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onConfirm}
        className="rounded-lg bg-[#D4AF37] px-3 py-1.5 text-xs font-medium text-[#0B1220] hover:bg-[#c9a432]"
      >
        确定
      </button>
    </div>
  );
}
