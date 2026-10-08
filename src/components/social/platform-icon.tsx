/**
 * 社媒平台图标公用组件
 * 统一提供各平台的 SVG 图标，便于跨页面复用
 */

// 平台品牌色
export const PLATFORM_COLORS: Record<string, string> = {
  linkedin: "#0A66C2",
  x: "#1F2937",
  facebook: "#1877F2",
  youtube: "#DC2626",
  tiktok: "#111111",
  instagram: "#D62976",
  pinterest: "#E60023",
  snapchat: "#FFFC00",
  threads: "#111111",
  weibo: "#E6162D",
  wechat: "#07C160",
  douyin: "#111111",
  bilibili: "#00A1D6",
  xiaohongshu: "#FE2C55",
};

// 平台中文名
export const PLATFORM_NAMES: Record<string, string> = {
  linkedin: "LinkedIn",
  x: "X",
  facebook: "Facebook",
  youtube: "YouTube",
  tiktok: "TikTok",
  instagram: "Instagram",
  pinterest: "Pinterest",
  snapchat: "Snapchat",
  threads: "Threads",
  weibo: "微博",
  wechat: "微信",
  douyin: "抖音",
  bilibili: "哔哩哔哩",
  xiaohongshu: "小红书",
};

interface PlatformIconProps {
  platform: string;
  size?: number;
  className?: string;
}

export function PlatformIcon({ platform, size = 16, className }: PlatformIconProps) {
  const s = size;
  switch (platform) {
    case "linkedin":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#0A66C2" />
          <path d="M6.5 10.5v7M6.5 7.5v.01M10 17.5v-4c0-1.5 1-2.5 2.5-2.5s2 1 2 2.5v4" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "x":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#1F2937" />
          <path d="M7 7l10 10M17 7L7 17" stroke="white" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "facebook":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#1877F2" />
          <path d="M13 10h2.5l.5-3H13V5.5c0-.8.3-1.5 1.5-1.5H16V1.2C15.7 1.1 14.7 1 13.5 1 11 1 9.5 2.5 9.5 5.5V7H7v3h2.5v7h3v-7z" fill="white" />
        </svg>
      );
    case "youtube":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#DC2626" />
          <path d="M10 8.5l5 3.5-5 3.5V8.5z" fill="white" />
        </svg>
      );
    case "tiktok":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#111" />
          <path d="M14 6v8a3 3 0 11-3-3" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M14 6c1 1.5 2.5 2 4 2" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "instagram":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="5" fill="#D62976" />
          <rect x="5.5" y="5.5" width="13" height="13" rx="3.5" stroke="white" strokeWidth="1.5" />
          <circle cx="12" cy="12" r="3.5" stroke="white" strokeWidth="1.5" />
          <circle cx="17.5" cy="6.5" r="1" fill="white" />
        </svg>
      );
    case "pinterest":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#E60023" />
          <path d="M12 6c-3.5 0-6 2.5-6 5.5 0 2 1 3.5 2.5 4.5.3.2.5.1.6-.2l.3-1c0-.1 0-.3-.1-.4-.5-.6-.8-1.4-.8-2.4 0-2.5 1.8-4.8 4.8-4.8 2.6 0 4.2 1.4 4.2 3.3 0 2-1 3.7-2.5 3.7-.8 0-1.4-.7-1.2-1.5.2-1 .7-2 .7-2.7 0-.6-.3-1.1-1-1.1-.8 0-1.5.8-1.5 2 0 .7.2 1.2.2 1.2s-1 4.2-1.2 5c-.2.8 0 1.8 0 1.9 0 .1.2.1.3 0 .1-.2 1.5-1.8 2-3.5.1-.5.7-2.5.7-2.5s.4.7 1.4.7c1.8 0 3-1.7 3-3.9C18 8 15.5 6 12 6z" fill="white" />
        </svg>
      );
    case "snapchat":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#FFFC00" />
          <path d="M12 7c-2.5 0-4 1.5-4 3.5 0 .5.1 1 .3 1.5-.5.2-1.5.5-2 .5-.3 0-.5.2-.5.5 0 .2.2.4.5.5.5.2 1.5.3 2 .4.2.5.5 1 1 1.3-.2.5-.5 1-.5 1.5 0 .3.2.5.5.5h5.5c.3 0 .5-.2.5-.5 0-.5-.3-1-.5-1.5.5-.3.8-.8 1-1.3.5-.1 1.5-.2 2-.4.3-.1.5-.3.5-.5 0-.3-.2-.5-.5-.5-.5 0-1.5-.3-2-.5.2-.5.3-1 .3-1.5 0-2-1.5-3.5-4-3.5z" fill="#111" />
        </svg>
      );
    case "threads":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#111" />
          <path d="M12 8c-2.5 0-4 1.5-4 3.5S9.5 15 12 15c1 0 1.8-.3 2.5-.8" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M14.5 8c1.5.5 2.5 1.8 2.5 3.5S16 15 14.5 15.5" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M9 11.5c0-2 1.2-3.5 3-3.5" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "weibo":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#E6162D" />
          <ellipse cx="12" cy="13" rx="5" ry="3.5" stroke="white" strokeWidth="1.2" />
          <circle cx="12" cy="13" r="1.5" fill="white" />
          <path d="M8 8c1-.5 2-.5 3 0" stroke="white" strokeWidth="1" strokeLinecap="round" />
        </svg>
      );
    case "wechat":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#07C160" />
          <path d="M9 9c-2.5 0-4.5 1.5-4.5 3.5 0 1 .5 2 1.5 2.5L5.5 17l2-1c.5.1 1 .2 1.5.2" stroke="white" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M15 11c2 0 3.5 1.2 3.5 2.8 0 .8-.4 1.5-1 2l.5 1.5-1.5-.8c-.5.1-1 .2-1.5.2" stroke="white" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="7.5" cy="12" r="0.8" fill="white" />
          <circle cx="10.5" cy="12" r="0.8" fill="white" />
        </svg>
      );
    case "douyin":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#111" />
          <path d="M14 6v8a3 3 0 11-3-3" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M14 6c1 1.5 2.5 2 4 2" stroke="#25F4EE" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M14 6c1 1.5 2.5 2 4 2" stroke="#FE2C55" strokeWidth="1.5" strokeLinecap="round" transform="translate(0.5, 0.5)" />
        </svg>
      );
    case "bilibili":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#00A1D6" />
          <rect x="5" y="8" width="14" height="9" rx="2" stroke="white" strokeWidth="1.2" />
          <circle cx="9.5" cy="6.5" r="1.5" fill="white" />
          <circle cx="14.5" cy="6.5" r="1.5" fill="white" />
          <path d="M9 12h1M14 12h1" stroke="white" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case "xiaohongshu":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#FE2C55" />
          <path d="M8 8h3v8H8zM13 8h3v8h-3z" stroke="white" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M8 12h8" stroke="white" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={className}>
          <rect width="24" height="24" rx="4" fill="#94A3B8" />
          <path d="M8 12h8M12 8v8" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

/** 平台图标行：多个平台图标横向排列（保序去重，避免历史脏数据叠图标） */
export function PlatformIconRow({ platforms, size = 16, gap = 4 }: { platforms: string[]; size?: number; gap?: number }) {
  if (!platforms || platforms.length === 0) return null;
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const p of platforms) {
    const key = String(p || "").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(key);
  }
  if (unique.length === 0) return null;
  return (
    <div className="flex items-center gap-1" style={{ gap: `${gap}px` }}>
      {unique.map((p) => (
        <PlatformIcon key={p} platform={p} size={size} />
      ))}
    </div>
  );
}
