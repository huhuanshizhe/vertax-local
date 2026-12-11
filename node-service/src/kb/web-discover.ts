/**
 * Local URL discovery for KB web-import (no body extraction).
 * Port of python-service web_service.discover_pages.
 */

import { createHash } from 'node:crypto';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const DEFAULT_EXCLUDE_PATHS = [
  '/admin',
  '/login',
  '/cart',
  '/checkout',
  '/account',
  '/wp-admin',
  '/api',
  '/privacy',
  '/terms',
  '/cookie',
  '/legal',
  '/gdpr',
  '/sitemap',
  '/feed',
  '/rss',
  '/tag/',
  '/tags/',
  '/author/',
  '/wp-content',
  '/cdn-cgi',
  '/unsubscribe',
  '/imprint',
  '/disclaimer',
  '/product/',
  '/products/',
  '/category/',
  '/categories/',
  '/collection/',
  '/collections/',
  '/item/',
  '/shop/',
  '/store/',
  '/mall/',
  '/marketplace/',
  '/forum/',
  '/forums/',
  '/thread/',
  '/threads/',
  '/post/',
  '/posts/',
  '/comment/',
  '/comments/',
  '/review/',
  '/reviews/',
  '/question/',
  '/answer/',
  '/media/',
  '/downloads/',
  '/download/',
  '/files/',
  '/file/',
  '/search',
  '/filter',
  '/sort',
];

const SKIP_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.svg',
  '.webp',
  '.ico',
  '.bmp',
  '.mp4',
  '.mp3',
  '.avi',
  '.mov',
  '.wmv',
  '.flv',
  '.wav',
  '.zip',
  '.rar',
  '.gz',
  '.tar',
  '.7z',
  '.css',
  '.js',
  '.json',
  '.xml',
  '.txt',
  '.csv',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
]);

export function normalizeUrl(url: string): string {
  let value = url.trim();
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  const parsed = new URL(value);
  let path = parsed.pathname || '/';
  if (path !== '/' && path.endsWith('/')) path = path.slice(0, -1);
  parsed.hash = '';
  parsed.pathname = path;
  if (parsed.search) {
    const params = [...parsed.searchParams.entries()].sort((a, b) => {
      const ka = a[0].toLowerCase();
      const kb = b[0].toLowerCase();
      if (ka !== kb) return ka < kb ? -1 : 1;
      if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
      return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;
    });
    parsed.search = '';
    for (const [k, v] of params) parsed.searchParams.append(k, v);
  }
  return parsed.toString();
}

export function buildUrlHash(url: string): string {
  return createHash('md5').update(normalizeUrl(url)).digest('hex');
}

export function canonicalHostname(hostname: string | null | undefined): string {
  const value = (hostname || '').trim().toLowerCase();
  return value.startsWith('www.') ? value.slice(4) : value;
}

export function deriveTitleFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length) return decodeURIComponent(parts[parts.length - 1]).slice(0, 120);
    return parsed.hostname || url;
  } catch {
    return url.slice(0, 120);
  }
}

export function shouldIncludeUrl(url: string, rootHostname: string): boolean {
  try {
    const parsed = new URL(url);
    if (canonicalHostname(parsed.hostname) !== rootHostname) return false;
    const path = (parsed.pathname || '/').toLowerCase();
    if (DEFAULT_EXCLUDE_PATHS.some((prefix) => path.startsWith(prefix.toLowerCase()))) return false;
    for (const ext of SKIP_EXTENSIONS) {
      if (path.endsWith(ext)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function filterUrls(urls: string[], rootHostname: string): string[] {
  const filtered: string[] = [];
  const seen = new Set<string>();
  for (const item of urls) {
    try {
      const normalized = normalizeUrl(item);
      if (seen.has(normalized)) continue;
      if (shouldIncludeUrl(normalized, rootHostname)) {
        seen.add(normalized);
        filtered.push(normalized);
      }
    } catch {
      /* skip */
    }
  }
  return filtered;
}

export function extractLocTags(xml: string): string[] {
  const out: string[] = [];
  const re = /<loc[^>]*>\s*([^<]+)\s*<\/loc>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const v = m[1].trim();
    if (v) out.push(v);
  }
  return out;
}

async function fetchText(url: string, timeoutMs: number, accept?: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: accept || '*/*',
        'Accept-Language': 'en-US,en;q=0.5',
      },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function fetchSingleSitemap(url: string): Promise<string[]> {
  const xml = await fetchText(url, 10_000);
  if (!xml) return [];
  // urlset locs only — ignore nested sitemapindex here
  if (/<sitemapindex/i.test(xml)) return [];
  return extractLocTags(xml);
}

async function parseSitemap(rootUrl: string): Promise<string[]> {
  const parsed = new URL(rootUrl);
  const origin = `${parsed.protocol}//${parsed.host}`;
  const candidates = ['/sitemap.xml', '/sitemap_index.xml'];
  const urls: string[] = [];

  for (const path of candidates) {
    const xml = await fetchText(`${origin}${path}`, 10_000);
    if (!xml) continue;
    if (/<sitemapindex/i.test(xml)) {
      const childUrls = extractLocTags(xml).slice(0, 5);
      for (const child of childUrls) {
        urls.push(...(await fetchSingleSitemap(child)));
      }
    } else {
      urls.push(...extractLocTags(xml));
    }
    if (urls.length) break;
  }
  return [...new Set(urls)];
}

export function extractPageLinks(html: string, pageUrl: string, rootHostname: string): string[] {
  const links: string[] = [];
  const re = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const href = m[1].trim();
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('javascript:')) continue;
    try {
      const resolved = new URL(href, pageUrl).toString();
      if (canonicalHostname(new URL(resolved).hostname) === rootHostname) links.push(resolved);
    } catch {
      /* skip */
    }
  }
  return links;
}

async function crawlLinks(startUrl: string, rootHostname: string, maxPages: number): Promise<string[]> {
  const visited = new Set<string>([normalizeUrl(startUrl)]);
  const queue = [startUrl];
  const discovered: string[] = [];

  while (queue.length && discovered.length < maxPages) {
    const current = queue.shift()!;
    discovered.push(current);
    const html = await fetchText(current, 15_000, 'text/html,application/xhtml+xml');
    if (!html) continue;
    for (const link of extractPageLinks(html, current, rootHostname)) {
      let normalized: string;
      try {
        normalized = normalizeUrl(link);
      } catch {
        continue;
      }
      if (visited.has(normalized)) continue;
      visited.add(normalized);
      if (shouldIncludeUrl(normalized, rootHostname)) queue.push(normalized);
      if (discovered.length + queue.length >= maxPages) break;
    }
  }
  return discovered;
}

export async function discoverPages(
  rootUrl: string,
  maxPages = 500,
): Promise<{ urls: string[]; method: string }> {
  const normalizedRoot = normalizeUrl(rootUrl);
  const rootHostname = canonicalHostname(new URL(normalizedRoot).hostname);
  const limit = Math.max(1, Math.min(maxPages, 1000));

  const sitemapUrls = await parseSitemap(normalizedRoot);
  if (sitemapUrls.length) {
    const filtered = filterUrls(sitemapUrls, rootHostname).slice(0, limit);
    if (filtered.length) return { urls: filtered, method: 'sitemap' };
  }

  const crawled = await crawlLinks(normalizedRoot, rootHostname, limit);
  if (crawled.length) return { urls: crawled.slice(0, limit), method: 'crawl' };

  return { urls: [normalizedRoot], method: 'root_fallback' };
}
