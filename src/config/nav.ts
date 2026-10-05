/**
 * VertaX 客户端导航配置
 * 
 * 统一管理所有导航文案、顺序、徽章配置
 * sidebar 与 page header 共享此配置
 * 
 * 设计原则：
 * - 老板视角：战略 → 获客 → 交付
 * - 一眼懂、尊贵稳重、少术语
 */

import {
  Home,
  Radar,
  Globe,
  Library,
  Users,
  Building2,
  FileStack,
  ShieldCheck,
  TrendingUp,
  Layers,
  ClipboardList,
  FileText,
  Target,
  CalendarDays,
  Lightbulb,
  Plug,
  Monitor,
  type LucideIcon,
} from 'lucide-react';

import type { PaidModule } from '@/lib/license/types';

// ============================================
// 核心类型定义
// ============================================

export type NavItemKey = 
  | 'strategic-home'
  | 'radar'
  | 'social'
  | 'growth'
  | 'knowledge';

export type BadgeType = 'count' | 'status' | 'premium';
export type HealthStatus = 'healthy' | 'warning' | 'critical' | 'inactive';

export interface NavBadgeConfig {
  type: BadgeType;
  /** 数据来源字段（用于动态获取） */
  source?: string;
  /** 静态文本（如"增值"） */
  text?: string;
}

export interface SubNavItem {
  key: string;
  /** 侧边栏显示名 */
  label: string;
  /** 路由路径 */
  href: string;
  /** 图标 */
  icon: LucideIcon;
  /** 显示顺序 */
  order: number;
  /** 徽章配置 */
  badge?: NavBadgeConfig;
  /** 是否隐藏（条件隐藏用） */
  hidden?: boolean;
}

export interface NavItem {
  /** 唯一标识（不可改） */
  key: NavItemKey;
  /** 侧边栏显示名 */
  label: string;
  /** 页面 H1 大标题（老板语） */
  pageTitle: string;
  /** 页面 H1 小字副标题 */
  pageSubtitle: string;
  /** 路由路径 */
  href: string;
  /** 图标 */
  icon: LucideIcon;
  /** 显示顺序（按老板动线排序） */
  order: number;
  /** 所属分组 */
  group: NavGroupKey;
  /** 健康状态指示 */
  healthSource?: string;
  /** 徽章配置 */
  badge?: NavBadgeConfig;
  /** 二级菜单 */
  subItems?: SubNavItem[];
  /** 付费模块授权 key（未授权时禁用导航） */
  licenseModule?: PaidModule;
}

export type NavGroupKey = 'overview' | 'core' | 'channel';

export interface NavGroup {
  key: NavGroupKey;
  label: string;
  order: number;
}

// ============================================
// 分组配置
// ============================================

export const navGroups: NavGroup[] = [
  { key: 'overview', label: '总览', order: 1 },
  { key: 'core', label: '核心业务', order: 2 },
  { key: 'channel', label: '企业资产', order: 3 },
];

// ============================================
// 导航配置（按老板动线排序）
// ============================================

export const navConfig: NavItem[] = [
  // ────────────────────────────────────────
  // 1. 决策中心 - 首页主入口
  // ────────────────────────────────────────
  {
    key: 'strategic-home',
    label: '决策中心',
    pageTitle: '董事长驾驶舱',
    pageSubtitle: '决策中心',
    href: '/customer/home',
    icon: Home,
    order: 1,
    group: 'overview',
  },

  // ────────────────────────────────────────
  // 2. 获客雷达 - 主动找商机/线索
  // ────────────────────────────────────────
  {
    key: 'radar',
    label: '获客雷达',
    pageTitle: '获客雷达',
    pageSubtitle: '自动发现、补全并沉淀外联对象',
    href: '/customer/radar',
    icon: Radar,
    order: 2,
    group: 'core',
    licenseModule: 'radar',
    healthSource: 'radar.status',
    subItems: [
      { key: 'overview', label: '工作台', href: '/customer/radar', icon: Home, order: 1 },
      { key: 'candidates', label: '候选池', href: '/customer/radar/candidates', icon: Users, order: 2 },
      { key: 'prospects', label: '外联库', href: '/customer/radar/prospects', icon: Building2, order: 3 },
    ],
  },

  // ────────────────────────────────────────
  // 3. 社媒营销 - 品牌外宣/PR社媒
  // ────────────────────────────────────────
  {
    key: 'social',
    label: '社媒营销',
    pageTitle: '品牌外宣',
    pageSubtitle: '社媒营销',
    href: '/customer/social',
    icon: Globe,
    order: 3,
    group: 'core',
    licenseModule: 'social',
    healthSource: 'social.status',
    subItems: [
      { key: 'calendar', label: '营销日历', href: '/customer/social/calendar', icon: CalendarDays, order: 0 },
      { key: 'campaigns', label: '营销活动', href: '/customer/social/campaigns', icon: Target, order: 0.5 },
      { key: 'strategies', label: '营销策略', href: '/customer/social/strategies', icon: Lightbulb, order: 0.7 },
      { key: 'browser-integrations', label: '浏览器集成', href: '/customer/social/browser-integrations', icon: Monitor, order: 1.5 },
      { key: 'integrations', label: 'API 配置', href: '/customer/social/integrations', icon: Plug, order: 2 },
    ],
  },

  // ────────────────────────────────────────
  // 4. 内容增长 - 主题规划 / 内容生产
  // ────────────────────────────────────────
  {
    key: 'growth',
    label: '内容增长',
    pageTitle: '内容增长',
    pageSubtitle: '主题规划 · 内容生产 · SEO/GEO',
    href: '/customer/growth/topics',
    icon: TrendingUp,
    order: 4,
    group: 'core',
    licenseModule: 'growth',
    subItems: [
      { key: 'topics', label: '主题集群', href: '/customer/growth/topics', icon: Layers, order: 1 },
      { key: 'plans', label: '内容规划', href: '/customer/growth/plans', icon: ClipboardList, order: 2 },
      { key: 'contents', label: '内容库', href: '/customer/growth/contents', icon: FileText, order: 3 },
    ],
  },

  // ────────────────────────────────────────
  // 5. 企业知识 - 企业智库/资料底座
  // ────────────────────────────────────────
  {
    key: 'knowledge',
    label: '企业知识',
    pageTitle: '企业智库',
    pageSubtitle: '企业知识',
    href: '/customer/knowledge',
    icon: Library,
    order: 5,
    group: 'channel',
    healthSource: 'knowledge.status',
    subItems: [
      { key: 'assets', label: '资料库', href: '/customer/knowledge/assets', icon: FileStack, order: 1 },
      { key: 'evidence', label: '证据库', href: '/customer/knowledge/evidence', icon: ShieldCheck, order: 2 },
      { key: 'company', label: '企业档案', href: '/customer/knowledge/company', icon: Building2, order: 3 },
    ],
  },
];

// ============================================
// 辅助函数
// ============================================

/**
 * 获取排序后的导航列表
 */
export function getSortedNavItems(): NavItem[] {
  return [...navConfig].sort((a, b) => a.order - b.order);
}

/**
 * 获取排序后的分组
 */
export function getSortedGroups(): NavGroup[] {
  return [...navGroups].sort((a, b) => a.order - b.order);
}

/**
 * 按分组获取导航项
 */
export function getNavItemsByGroup(): Record<NavGroupKey, NavItem[]> {
  const grouped: Record<NavGroupKey, NavItem[]> = {
    overview: [],
    core: [],
    channel: [],
  };
  
  for (const group of getSortedGroups()) {
    const items = navConfig
      .filter(item => item.group === group.key)
      .sort((a, b) => a.order - b.order);
    grouped[group.key] = items;
  }
  
  return grouped;
}

/**
 * 根据路由路径获取导航项
 */
export function getNavItemByPath(pathname: string): NavItem | undefined {
  return navConfig.find(item => {
    if (pathname === item.href || pathname.startsWith(item.href + '/')) {
      return true;
    }
    return false;
  });
}

/**
 * 根据路由路径获取页面标题配置
 */
export function getPageTitleByPath(pathname: string): { title: string; subtitle: string } | undefined {
  const navItem = getNavItemByPath(pathname);
  if (navItem) {
    return {
      title: navItem.pageTitle,
      subtitle: navItem.pageSubtitle,
    };
  }
  return undefined;
}

/**
 * 根据 key 获取导航项
 */
export function getNavItemByKey(key: NavItemKey): NavItem | undefined {
  return navConfig.find(item => item.key === key);
}

/**
 * 获取子导航项（已排序）
 */
export function getSortedSubItems(navItem: NavItem): SubNavItem[] {
  if (!navItem.subItems) return [];
  return [...navItem.subItems]
    .filter(item => !item.hidden)
    .sort((a, b) => a.order - b.order);
}

// ============================================
// 健康状态映射
// ============================================

export type HealthIndicator = 'emerald' | 'amber' | 'red';

export function getHealthIndicator(status?: HealthStatus): HealthIndicator | undefined {
  if (!status) return undefined;
  switch (status) {
    case 'healthy':
      return 'emerald';
    case 'warning':
    case 'inactive':
      return 'amber';
    case 'critical':
      return 'red';
    default:
      return undefined;
  }
}
