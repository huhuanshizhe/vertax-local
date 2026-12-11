'use client';

import { NAV_ITEMS, type NavItem } from './shared';

interface ProfileSidebarProps {
  activeNav: string;
  completeness: number;
  onNavClick: (item: NavItem) => void;
}

export function ProfileSidebar({ activeNav, completeness, onNavClick }: ProfileSidebarProps) {
  return (
    <div className="space-y-2 sticky top-20 self-start max-h-[calc(100vh-6rem)] overflow-y-auto pr-1">
      <div className="bg-[#F0EBD8] rounded-2xl border-b border-[#E8E0D0] p-3" style={{ background: '#F0EBD8', borderBottom: '1px solid #E8E0D0' }}>
        <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider mb-2 px-2">目录</p>
        {NAV_ITEMS.map((item) => (
          <button
            key={item.key}
            onClick={() => onNavClick(item)}
            className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
              activeNav === item.key
                ? 'bg-[#0B1220] text-[#D4AF37] font-medium'
                : 'text-slate-500 hover:text-[#0B1220] hover:bg-[#F0EBD8]/50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="bg-[#F7F3E8] rounded-2xl border border-[#E8E0D0] p-4">
        <p className="text-xs text-slate-400 mb-2">知识完整度</p>
        <div className="flex items-center gap-2">
          <div className="flex-1 h-2 bg-[#E7E0D3] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#D4AF37] rounded-full transition-all duration-500"
              style={{ width: `${completeness}%` }}
            />
          </div>
          <span className="text-sm font-bold text-[#D4AF37]">{completeness}%</span>
        </div>
        <p className="text-[11px] text-slate-400 mt-2">基于字段覆盖和条目数量动态计算</p>
      </div>
    </div>
  );
}