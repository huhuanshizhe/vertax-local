import { Link, useLocation } from "react-router-dom";

import React, { useState, useEffect, useMemo } from 'react';
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Menu, X } from 'lucide-react';
import {
  getSortedGroups,
  getNavItemsByGroup,
  getSortedSubItems,
  type NavItem,
  type NavGroupKey,
  type HealthIndicator,
} from '@/config/nav';
import { useLicense } from '@/contexts/license-context';
import { SidebarStatusPanel } from '@/components/license/sidebar-status-panel';

// ============================================
// 类型定义
// ============================================

interface CustomerSidebarProps {
  projectName?: string;
  /** 顶栏头像：用户名缩写 */
  userMark?: string;
  /** 底栏头像：公司名缩写 */
  brandMark?: string;
  companyName?: string;
  /** 动态徽章数据 */
  badgeData?: {
    'approvals.pending'?: number;
    [key: string]: number | undefined;
  };
  /** 动态健康状态数据 */
  healthData?: {
    'radar.status'?: HealthIndicator;
    'marketing.status'?: HealthIndicator;
    'knowledge.status'?: HealthIndicator;
    'social.status'?: HealthIndicator;
    [key: string]: HealthIndicator | undefined;
  };
}

const STORAGE_KEY = 'vertax-nav-expanded';

// ============================================
// 主组件
// ============================================

export function CustomerSidebar({
  projectName = 'Vertax',
  userMark = 'V',
  brandMark = 'V',
  companyName = '',
  badgeData = {},
  healthData = {},
}: CustomerSidebarProps) {
  const { hasModule } = useLicense();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = useLocation().pathname;

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileOpen(false); // eslint-disable-line react-hooks/set-state-in-effect -- sync with route
  }, [pathname]);

  // 获取配置数据（纯函数，结果稳定）
  const groups = useMemo(() => getSortedGroups(), []);
  const itemsByGroup = useMemo(() => getNavItemsByGroup(), []);

  // SSR-safe: always start as null, then hydrate from localStorage
  const [expandedNav, setExpandedNav] = useState<string | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      setExpandedNav(stored); // eslint-disable-line react-hooks/set-state-in-effect -- hydrate from localStorage
      return;
    }
    // Auto-expand group matching current route
    const groups = getNavItemsByGroup();
    for (const groupKey of Object.keys(groups) as NavGroupKey[]) {
      for (const item of groups[groupKey]) {
        if (pathname?.startsWith(item.href)) {
          setExpandedNav(item.key);
          return;
        }
      }
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 保存展开状态到 localStorage
  const toggleExpand = (key: string) => {
    setExpandedNav((prev) => {
      const next = prev === key ? null : key;
      if (next) {
        localStorage.setItem(STORAGE_KEY, next);
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
      return next;
    });
  };

  const isActive = (href: string) => pathname?.startsWith(href);
  // Collect hrefs of top-level NavItems that have sub-items.
  // Sub-items sharing a parent's href should only match exactly, not by prefix.
  const parentHrefSet = useMemo(() => {
    const set = new Set<string>();
    for (const groupKey of Object.keys(itemsByGroup) as NavGroupKey[]) {
      for (const navItem of itemsByGroup[groupKey]) {
        if (navItem.subItems && navItem.subItems.length > 0) {
          set.add(navItem.href);
        }
      }
    }
    return set;
  }, [itemsByGroup]);
  const isExactActive = (href: string) => {
    if (pathname === href) return true;
    // Sub-item shares href with a parent NavItem → exact match only
    if (parentHrefSet.has(href)) return false;
    // Normal leaf sub-item: prefix match for nested pages (e.g., detail pages)
    return pathname?.startsWith(href + '/');
  };

  // 获取徽章数量
  const getBadgeCount = (source?: string): number | undefined => {
    if (!source) return undefined;
    return badgeData[source];
  };

  // 获取健康状态
  const getHealthStatus = (source?: string): HealthIndicator | undefined => {
    if (!source) return undefined;
    return healthData[source];
  };

  return (
    <>
      {/* Mobile hamburger button */}
      <button
        onClick={() => setMobileOpen(true)}
        className="fixed top-3 left-3 z-50 lg:hidden p-2 rounded-lg text-white"
        style={{ background: 'rgba(11,18,32,0.9)' }}
        aria-label="打开导航菜单"
      >
        <Menu size={20} />
      </button>

      {/* Mobile overlay backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside 
        className={`${collapsed ? 'w-[72px]' : 'w-60'} flex-col h-full transition-all duration-300 hidden lg:flex ${
          mobileOpen ? '!flex fixed inset-y-0 left-0 z-50' : ''
        }`}
        style={{
          background: 'linear-gradient(180deg, #0B1220 0%, #0A1018 100%)',
        }}
      >
        {/* Mobile close button */}
        {mobileOpen && (
          <button
            onClick={() => setMobileOpen(false)}
            className="absolute top-4 right-3 z-10 p-1.5 text-[rgba(255,255,255,0.5)] hover:text-white transition-colors lg:hidden"
            aria-label="关闭导航菜单"
          >
            <X size={18} />
          </button>
        )}
      {/* Brand Header - 高端会所风格 */}
      <div className={`${collapsed ? 'px-4 py-6' : 'px-5 py-6'} border-b border-[rgba(255,255,255,0.06)]`}>
        <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`}>
          <div
            className="w-10 h-10 bg-gold rounded-xl flex items-center justify-center text-sm font-black text-[#0B1220] shadow-[0_0_20px_rgba(212,175,55,0.3)] shrink-0"
            title={projectName || userMark}
          >
            {userMark || 'V'}
          </div>
          {!collapsed && (
            <div className="min-w-0 overflow-hidden">
              <h1 className="max-w-[140px] truncate text-sm font-bold tracking-tight text-white" title={projectName}>
                {projectName}
              </h1>
              <p className="text-[9px] text-gold font-bold uppercase tracking-widest opacity-80">GROWTH CHAMBER</p>
            </div>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-4 overflow-y-auto scrollbar-exec">
        {groups.map((group, gIdx) => {
          const items = itemsByGroup[group.key] || [];
          if (items.length === 0) return null;

          return (
            <div key={group.key} className={gIdx > 0 ? 'mt-5' : ''}>
              {!collapsed && (
                <p className="px-5 mb-2 text-[9px] font-medium text-[rgba(255,255,255,0.35)] uppercase tracking-[0.15em]">
                  {group.label}
                </p>
              )}
              {collapsed && gIdx > 0 && (
                <div className="mx-4 mb-3 border-t border-[rgba(255,255,255,0.06)]" />
              )}
              <div className={`${collapsed ? 'px-2' : 'px-3'} space-y-0.5`}>
                {items.map((item) => (
                  <NavItemRow
                    key={item.key}
                    item={item}
                    collapsed={collapsed}
                    isActive={isActive(item.href)}
                    isExpanded={expandedNav === item.key && !collapsed}
                    isExactActive={isExactActive}
                    healthStatus={getHealthStatus(item.healthSource)}
                    badgeCount={getBadgeCount(item.badge?.source)}
                    isLocked={item.licenseModule ? !hasModule(item.licenseModule) : false}
                    onToggleExpand={() => toggleExpand(item.key)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer - 引擎 + 授权状态 */}
      <div className={`${collapsed ? 'px-2' : 'px-4'} py-4 border-t border-[rgba(255,255,255,0.06)]`}>
        <div className={collapsed ? '' : 'px-2 mb-3'}>
          <SidebarStatusPanel
            projectName={projectName}
            brandMark={brandMark}
            companyName={companyName}
            collapsed={collapsed}
          />
        </div>
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="w-full flex items-center justify-center py-2.5 text-[rgba(255,255,255,0.4)] hover:text-[rgba(255,255,255,0.7)] transition-colors rounded-lg hover:bg-[rgba(255,255,255,0.03)]"
          aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>
    </aside>
    </>
  );
}

// ============================================
// 一级导航项
// ============================================

interface NavItemRowProps {
  item: NavItem;
  collapsed: boolean;
  isActive: boolean;
  isExpanded: boolean;
  isExactActive: (href: string) => boolean;
  healthStatus?: HealthIndicator;
  badgeCount?: number;
  isLocked?: boolean;
  onToggleExpand: () => void;
}

function NavItemRow({
  item,
  collapsed,
  isActive,
  isExpanded,
  isExactActive,
  healthStatus,
  badgeCount,
  isLocked = false,
  onToggleExpand,
}: NavItemRowProps) {
  const IconComponent = item.icon;
  const sortedSubItems = getSortedSubItems(item);
  const hasSubItems = sortedSubItems.length > 0;

  // 一级链接：有子菜单则跳转第一个子菜单，否则跳转自身
  const linkHref = hasSubItems ? sortedSubItems[0].href : item.href;

  const linkClassName = `flex-1 flex items-center ${collapsed ? 'justify-center px-2' : 'px-3'} py-2.5 text-sm rounded-lg transition-all relative group ${
    isLocked
      ? 'opacity-50 cursor-not-allowed pointer-events-none text-[rgba(255,255,255,0.35)]'
      : isActive
        ? 'bg-[rgba(255,255,255,0.06)] text-white'
        : 'hover:bg-[rgba(255,255,255,0.03)] hover:text-[rgba(255,255,255,0.85)] text-[rgba(255,255,255,0.5)]'
  }`;

  const mainNavContent = (
    <>
      {isActive && !isLocked && (
        <>
          <div className="absolute left-0 top-1/4 bottom-1/4 w-[2px] bg-gold rounded-r-full shadow-[0_0_8px_rgba(212,175,55,0.5)]" />
          <div className="absolute inset-0 rounded-lg border border-[rgba(212,175,55,0.2)]" />
        </>
      )}

      <div className="relative shrink-0">
        <IconComponent
          size={18}
          strokeWidth={1.75}
          className={`transition-colors ${isActive && !isLocked ? 'text-gold' : 'text-[rgba(255,255,255,0.45)] group-hover:text-[rgba(255,255,255,0.7)]'}`}
        />
        {healthStatus && !isActive && (
          <div className={`absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full ${
            healthStatus === 'red' ? 'bg-[#EF4444]' :
            healthStatus === 'amber' ? 'bg-[#F59E0B]' :
            'bg-[#22C55E]'
          }`} />
        )}
      </div>

      {!collapsed && (
        <span className={`ml-3 text-[13px] font-medium truncate flex-1 ${isActive && !isLocked ? 'text-white' : ''}`}>
          {item.label}
        </span>
      )}

      {!collapsed && badgeCount !== undefined && badgeCount > 0 && (
        <span className="ml-2 px-1.5 py-0.5 text-[10px] font-bold bg-[#EF4444] text-white rounded">
          {badgeCount > 99 ? '99+' : badgeCount}
        </span>
      )}
    </>
  );

  return (
    <div>
      <div className="flex items-center">
        {isLocked ? (
          <span
            title={collapsed ? `${item.label}（未授权）` : undefined}
            className={linkClassName}
          >
            {mainNavContent}
          </span>
        ) : (
          <Link
            to={linkHref}
            title={collapsed ? item.label : undefined}
            className={linkClassName}
          >
            {mainNavContent}
          </Link>
        )}
        
        {/* 展开/折叠按钮 */}
        {hasSubItems && !collapsed && (
          <button
            onClick={onToggleExpand}
            className="p-2 min-w-[28px] min-h-[28px] flex items-center justify-center text-[rgba(255,255,255,0.35)] hover:text-[rgba(255,255,255,0.6)] transition-colors rounded"
            aria-label={isExpanded ? `收起${item.label}子菜单` : `展开${item.label}子菜单`}
          >
            <ChevronDown
              size={14}
              className={`transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
            />
          </button>
        )}
      </div>

      {/* Sub items */}
      {hasSubItems && isExpanded && (
        <div className="ml-4 pl-4 border-l border-[rgba(255,255,255,0.06)] mt-1 mb-2 space-y-0.5">
          {sortedSubItems.map((sub) => {
            const SubIcon = sub.icon;
            const subActive = isExactActive(sub.href);
            const subClassName = `flex items-center gap-2.5 px-2.5 py-2 text-[12px] rounded-md transition-all ${
              isLocked
                ? 'opacity-50 cursor-not-allowed pointer-events-none text-[rgba(255,255,255,0.3)]'
                : subActive
                  ? 'text-gold bg-[rgba(212,175,55,0.08)] font-medium'
                  : 'text-[rgba(255,255,255,0.45)] hover:text-[rgba(255,255,255,0.7)] hover:bg-[rgba(255,255,255,0.03)]'
            }`;
            const subContent = (
              <>
                <SubIcon size={14} className={subActive && !isLocked ? 'text-gold' : ''} />
                {sub.label}
                {sub.badge?.type === 'premium' && sub.badge.text && (
                  <span className="ml-auto px-1.5 py-0.5 text-[9px] font-medium bg-[rgba(212,175,55,0.1)] text-gold border border-[rgba(212,175,55,0.25)] rounded">
                    {sub.badge.text}
                  </span>
                )}
              </>
            );

            return isLocked ? (
              <span key={sub.key} className={subClassName}>
                {subContent}
              </span>
            ) : (
              <Link key={sub.key} to={sub.href} className={subClassName}>
                {subContent}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

// 导出枚举供外部使用（兼容旧代码）
export enum CustomerNavItem {
  StrategicHome = 'strategic-home',
  KnowledgeEngine = 'knowledge',
  OutreachRadar = 'radar',
  MarketingDrive = 'marketing',
  SocialPresence = 'social',
  PromotionHub = 'hub',
}
