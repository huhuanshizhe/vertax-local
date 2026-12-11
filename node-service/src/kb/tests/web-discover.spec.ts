import { describe, expect, it } from 'vitest';
import {
  buildUrlHash,
  canonicalHostname,
  deriveTitleFromUrl,
  discoverPages,
  extractLocTags,
  extractPageLinks,
  filterUrls,
  normalizeUrl,
  shouldIncludeUrl,
} from '../web-discover.js';

describe('normalizeUrl', () => {
  it('补 https 协议、去尾斜杠、清 hash、query 按名排序', () => {
    expect(normalizeUrl('example.com/path/')).toBe('https://example.com/path');
    const sorted = normalizeUrl('http://EXAMPLE.com/a?b=2&a=1#frag');
    expect(sorted.startsWith('http://example.com/a?')).toBe(true);
    expect(sorted).not.toContain('#');
    // query 排序后 a 在 b 前
    expect(sorted.indexOf('a=1')).toBeLessThan(sorted.indexOf('b=2'));
  });

  it('无 path 时保持根', () => {
    expect(normalizeUrl('https://example.com')).toBe('https://example.com/');
  });
});

describe('buildUrlHash', () => {
  it('归一化等价的两个 URL 得到相同 hash', () => {
    const h1 = buildUrlHash('https://example.com/a?b=2&a=1');
    const h2 = buildUrlHash('example.com/a?a=1&b=2');
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(32);
  });

  it('不同 URL hash 不同', () => {
    expect(buildUrlHash('https://a.example')).not.toBe(buildUrlHash('https://b.example'));
  });
});

describe('canonicalHostname', () => {
  it('小写并去掉 www. 前缀；空值返回空串', () => {
    expect(canonicalHostname('WWW.Example.com')).toBe('example.com');
    expect(canonicalHostname('sub.example.com')).toBe('sub.example.com');
    expect(canonicalHostname(null)).toBe('');
    expect(canonicalHostname(undefined)).toBe('');
  });
});

describe('deriveTitleFromUrl', () => {
  it('取末段路径并 decode；根域名回退 hostname；非法 URL 回退原串', () => {
    expect(deriveTitleFromUrl('https://example.com/blog/welding-cell')).toBe('welding-cell');
    expect(deriveTitleFromUrl('https://example.com/blog/')).toBe('blog');
    expect(deriveTitleFromUrl('https://example.com')).toBe('example.com');
    expect(deriveTitleFromUrl('not a url')).toBe('not a url');
  });
});

describe('shouldIncludeUrl / filterUrls 同域与排除规则', () => {
  it('shouldIncludeUrl：合法同域放行，跨域/排除路径/媒体后缀拒绝', () => {
    const root = 'example.com';
    expect(shouldIncludeUrl('https://example.com/about', root)).toBe(true);
    expect(shouldIncludeUrl('https://other.com/about', root)).toBe(false);
    expect(shouldIncludeUrl('https://example.com/login', root)).toBe(false);
    expect(shouldIncludeUrl('https://example.com/brochure.pdf', root)).toBe(false);
    expect(shouldIncludeUrl('not-a-url', root)).toBe(false);
  });

  it('filterUrls：归一去重并滤掉跨域/排除项', () => {
    const out = filterUrls(
      [
        'https://example.com/about',
        'https://example.com/about/',
        'https://other.com/x',
        'https://example.com/login',
      ],
      'example.com',
    );
    expect(out).toEqual(['https://example.com/about']);
  });
});

describe('extractLocTags / extractPageLinks 解析', () => {
  it('extractLocTags：抽取所有 <loc>，空 xml 返回 []', () => {
    const xml = '<?xml><urlset><loc>https://example.com/a</loc><loc>https://example.com/b</loc></urlset>';
    expect(extractLocTags(xml)).toEqual(['https://example.com/a', 'https://example.com/b']);
    expect(extractLocTags('<sitemapindex/>')).toEqual([]);
  });

  it('extractPageLinks：相对/绝对同域转绝对，滤掉外链/#/mailto/javascript', () => {
    const html =
      '<a href="/about">About</a>' +
      '<a href="https://example.com/contact">Contact</a>' +
      '<a href="https://other.com/x">External</a>' +
      '<a href="#anchor">Anchor</a>' +
      '<a href="mailto:hello@example.com">Mail</a>' +
      '<a href="javascript:void(0)">JS</a>';
    const links = extractPageLinks(html, 'https://example.com/blog/post', 'example.com');
    expect(links).toContain('https://example.com/about');
    expect(links).toContain('https://example.com/contact');
    expect(links.every((l) => !l.includes('other.com'))).toBe(true);
    expect(links.every((l) => !l.startsWith('mailto:'))).toBe(true);
  });
});

describe('discoverPages 真跑（本地 fetch，容错降级）', () => {
  it('example.com 至少返回 root 或发现列表，method 为 sitemap/crawl/root_fallback', async () => {
    const { urls, method } = await discoverPages('https://example.com', 5);
    expect(Array.isArray(urls)).toBe(true);
    expect(urls.length).toBeGreaterThan(0);
    expect(['sitemap', 'crawl', 'root_fallback']).toContain(method);
    expect(urls[0]).toContain('example.com');
  }, 30_000);
});
