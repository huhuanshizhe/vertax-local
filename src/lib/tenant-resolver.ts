/**
 * View Resolver based on domain.
 */

import { isDesktopMode } from "@/lib/runtime-mode";

export type ViewMode = 'customer';

export interface AppViewInfo {
  viewMode: ViewMode;
  domain: string;
}

/**
 * Resolve current app view from hostname.
 */
export function resolveAppView(hostname: string): AppViewInfo {
  const domain = hostname.split(':')[0];

  if (isDesktopMode()) {
    return {
      viewMode: 'customer',
      domain,
    };
  }

  if (domain === 'localhost' || domain === '127.0.0.1') {
    return {
      viewMode: 'customer',
      domain,
    };
  }

  return {
    viewMode: 'customer',
    domain,
  };
}

/**
 * Get app view info from request headers (for server components).
 */
export function getAppViewFromHeaders(headers: Headers): AppViewInfo {
  const host = headers.get('host') || 'localhost';
  return resolveAppView(host);
}

/**
 * Check if current view is customer view.
 */
export function isCustomerView(hostname: string): boolean {
  return resolveAppView(hostname).viewMode === 'customer';
}

