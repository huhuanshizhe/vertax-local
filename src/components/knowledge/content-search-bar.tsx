"use client";

import { useState, useCallback, useRef, useEffect } from 'react';
import { Search, X } from 'lucide-react';

interface ContentSearchBarProps {
  onSearch: (query: string) => void;
  placeholder?: string;
  debounceMs?: number;
  initialValue?: string;
}

export function ContentSearchBar({ onSearch, placeholder = '搜索素材内容...', debounceMs = 300, initialValue = '' }: ContentSearchBarProps) {
  const [value, setValue] = useState(initialValue);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // 当外部 initialValue 变化时（例如父组件“清除筛选”），同步内部输入值
  useEffect(() => {
    setValue(initialValue);
  }, [initialValue]);

  const debouncedSearch = useCallback(
    (q: string) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        onSearch(q);
      }, debounceMs);
    },
    [onSearch, debounceMs]
  );

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setValue(v);
    debouncedSearch(v);
  };

  const handleClear = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setValue('');
    onSearch('');
  };

  // 组件卸载时清理定时器，避免遗留触发。
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <div className="relative">
      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        type="text"
        value={value}
        onChange={handleChange}
        placeholder={placeholder}
        className="w-full pl-9 pr-8 py-2 text-sm bg-white border border-[#E7E0D3] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/30 focus:border-[#D4AF37] placeholder:text-slate-400 text-[#0B1B2B]"
      />
      {value && (
        <button onClick={handleClear} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
          <X size={14} />
        </button>
      )}
    </div>
  );
}
