import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { Logger } from '@nestjs/common';
import { createChatModel } from '../agent/llm.js';
import type { schema } from '../db/index.js';
import { buildCandidateIdentity, extractRootDomain } from './candidate-identity.js';
import { searchExa, searchTavily } from './discovery-search.js';

const logger = new Logger('RadarEnrichmentContacts');

type CandidateRow = typeof schema.pyRadarCandidates.$inferSelect;

const CONTACT_EXTRACT_PROMPT = `你是企业联系方式清洗器。请基于输入文本、候选邮箱和候选电话，提取真实可靠的公司公开联系方式。

输出要求：
1. 只输出 JSON 对象，不要输出其他文字。
2. 结构固定：
{
    "emails": ["邮箱1"],
    "phones": ["电话1"]
}
3. 邮箱：
    - 只保留看起来属于该公司的公开工作邮箱。
    - 全部转为小写。
    - 不要输出明显占位、测试、noreply 类型邮箱。
4. 电话：
    - 面向全球号码做宽松判断，不要只按当前国家限制。
    - 明显不是电话的过滤掉，例如日期、身份证号、坐标、路径数字、招标编号、长数字 ID。
    - 明显是电话的，统一格式为“+国家码 空格 电话号码”。
    - 如果是本地号码且已知国家，请补国家码。
    - 例如北京固话 010-82896288 应规范为 +86 10 82896288。
    - 如果一个号码存疑，但看起来仍可能是全球某地真实电话，可保留原样，不要强行规范化，也不要编造国家码。
    - 当缺少明确国家/地区线索时，不要仅凭数字模式主动猜测国家码。
5. 对 phones 的处理原则：
    - 明显错误：删除。
    - 明显正确：规范化后保留。
    - 存疑但可能为真：原样保留。
6. 对全球号码的保守策略：
    - 只有在输入里已有国家信息、国家码前缀、网址国家线索、或文本上下文足够明确时，才把号码规范化成 +国家码 格式。
    - 对纯长数字、无分隔符号码，如果缺少足够上下文，不要擅自补国家码；可以原样保留。
    - 宁可少做一步规范化，也不要把国家码猜错。
7. 不要编造输入中不存在的联系方式。
`;

const EXCLUDED_EMAIL_SNIPPETS = new Set(['noreply', 'no-reply', 'example.com', 'test.com']);
const DATE_LIKE_PHONE_PATTERNS = [/^\d{4}-\d{2}-\d{2}(?:\s+\d+)?$/, /^\d{4}\/\d{1,2}\/\d{1,2}(?:\s+\d+)?$/];
const HTTP_TIMEOUT_MS = 20_000;
const CONTACT_EXTRACTION_TIMEOUT_MS = 30_000;
const CONTACT_URL_LIST_LIMIT = 8;
const CONTACT_FETCH_LIMIT = 4;
const CONTACT_URL_BLOCKED_HOST_SNIPPETS = [
  'linkedin.com',
  'facebook.com',
  'twitter.com',
  'x.com',
  'instagram.com',
  'crunchbase.com',
  'zoominfo.com',
  'yelp.com',
  'wikipedia.org',
];
const CONTACT_URL_PATH_HINTS =
  /contact|support|about|imprint|kontakt|customer-service|get-in-touch|联系我们|联络/i;

const PHONE_COUNTRY_CODE_MAP: Record<string, string> = {
  AU: '61',
  BR: '55',
  CA: '1',
  CH: '41',
  CN: '86',
  DE: '49',
  ES: '34',
  FR: '33',
  GB: '44',
  ID: '62',
  IN: '91',
  IT: '39',
  JP: '81',
  KR: '82',
  MX: '52',
  MY: '60',
  NL: '31',
  PH: '63',
  SE: '46',
  SG: '65',
  TH: '66',
  TR: '90',
  US: '1',
  VN: '84',
};

function safeJsonObject(raw: string): Record<string, unknown> {
  let text = raw.trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  }
  const match = /\{[\s\S]*\}/.exec(text);
  if (match) text = match[0];
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('LLM output is not a JSON object');
  }
  return parsed as Record<string, unknown>;
}

function normalizeHomepageUrl(website: string | null | undefined): string | null {
  if (!website) return null;
  let base = website.trim().replace(/\/+$/, '');
  if (!base) return null;
  if (!base.startsWith('http')) base = `https://${base}`;
  return base;
}

function buildContactPageDiscoveryQueries(
  companyName: string,
  domain: string | null,
): Array<[string, string]> {
  const normalizedName = companyName.trim();
  if (domain) {
    return [
      ['exa', `site:${domain} contact email phone`],
      ['tavily', `site:${domain} contact email phone`],
      ['exa', `"${normalizedName}" contact support about site:${domain}`],
      ['tavily', `"${normalizedName}" contact support about site:${domain}`],
    ];
  }
  return [
    ['exa', `"${normalizedName}" official website contact email phone`],
    ['tavily', `"${normalizedName}" official website contact email phone`],
  ];
}

function isBlockedContactUrl(url: string): boolean {
  try {
    let hostname = new URL(url).hostname.toLowerCase();
    if (hostname.startsWith('www.')) hostname = hostname.slice(4);
    return CONTACT_URL_BLOCKED_HOST_SNIPPETS.some((blocked) => hostname.includes(blocked));
  } catch {
    return true;
  }
}

function scoreContactPageUrl(url: string, domain: string | null, source: string): number {
  if (isBlockedContactUrl(url)) return -1000;
  let score = 0;
  if (source === 'homepage') score += 80;
  try {
    const parsed = new URL(url);
    let hostname = (parsed.hostname || '').toLowerCase();
    if (hostname.startsWith('www.')) hostname = hostname.slice(4);
    const path = (parsed.pathname || '').toLowerCase();
    if (domain && hostname === domain) score += 100;
    else if (domain && hostname.endsWith(`.${domain}`)) score += 80;
    if (CONTACT_URL_PATH_HINTS.test(path)) score += 50;
    if (path === '' || path === '/') score += 30;
    if (source === 'exa' || source === 'tavily') score += 10;
    return score;
  } catch {
    return -1000;
  }
}

function rankAndFilterContactPageUrls(
  entries: Array<{ url: string; source: string }>,
  domain: string | null,
  limit: number,
): string[] {
  const ranked: Array<[number, string]> = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const url = String(entry.url || '').trim();
    if (!url || seen.has(url)) continue;
    const score = scoreContactPageUrl(url, domain, entry.source);
    if (score < 0) continue;
    seen.add(url);
    ranked.push([score, url]);
  }
  ranked.sort((a, b) => b[0] - a[0]);
  return ranked.slice(0, limit).map(([, url]) => url);
}

async function buildFetchUrlList(candidate: CandidateRow): Promise<{
  urls: string[];
  snippetTexts: string[];
  meta: Record<string, unknown>;
}> {
  const sourceErrors: Record<string, string> = {};
  const urlEntries: Array<{ url: string; source: string; snippet: string }> = [];
  const snippetTexts: string[] = [];
  const urlSourceCounts: Record<string, number> = { homepage: 0, exa: 0, tavily: 0 };

  const domain = candidate.rootDomain || extractRootDomain(candidate.website);
  const homepage = normalizeHomepageUrl(candidate.website);
  if (homepage) {
    urlEntries.push({ url: homepage, source: 'homepage', snippet: '' });
    urlSourceCounts.homepage = 1;
  }

  const searchHandlers: Record<string, (query: string) => Promise<Array<{ url?: string | null; snippet?: string | null }>>> =
    {
      exa: searchExa,
      tavily: searchTavily,
    };

  for (const [sourceName, query] of buildContactPageDiscoveryQueries(candidate.companyName, domain)) {
    try {
      const results = await searchHandlers[sourceName]!(query);
      urlSourceCounts[sourceName] = (urlSourceCounts[sourceName] || 0) + results.length;
      for (const item of results) {
        const url = String(item.url || '').trim();
        if (!url) continue;
        const snippet = String(item.snippet || '').trim();
        if (snippet) snippetTexts.push(snippet);
        urlEntries.push({ url, source: sourceName, snippet });
      }
    } catch (exc) {
      logger.warn(
        `radar contact page ${sourceName} search failed for ${candidate.companyName}: ${exc instanceof Error ? exc.message : String(exc)}`,
      );
      sourceErrors[`${sourceName}:${query}`] = exc instanceof Error ? exc.message : String(exc);
    }
  }

  const urls = rankAndFilterContactPageUrls(urlEntries, domain, CONTACT_URL_LIST_LIMIT);
  return {
    urls,
    snippetTexts,
    meta: {
      sourceErrors,
      urlSources: urlSourceCounts,
      snippetCount: snippetTexts.length,
      hasWebsite: Boolean(homepage),
      rootDomain: domain,
    },
  };
}

async function fetchText(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.8',
      },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rawText = await res.text();
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      return rawText.slice(0, 8000);
    }

    const contactHints: string[] = [];
    for (const match of rawText.matchAll(/href=["']([^"']+)["']/gi)) {
      const href = String(match[1] || '').trim();
      const lower = href.toLowerCase();
      if (lower.startsWith('mailto:') || lower.startsWith('tel:')) contactHints.push(href);
    }
    contactHints.push(
      ...[...rawText.matchAll(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g)].map((m) => m[0]!),
    );

    let cleaned = rawText
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
    cleaned = [cleaned, ...contactHints].join(' ');
    return cleaned.replace(/\s+/g, ' ').trim().slice(0, 20000);
  } finally {
    clearTimeout(timer);
  }
}

export function extractEmails(text: string): string[] {
  const emails: string[] = [];
  for (const match of text.matchAll(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g)) {
    const email = String(match[0] || '')
      .trim()
      .toLowerCase();
    if ([...EXCLUDED_EMAIL_SNIPPETS].some((snippet) => email.includes(snippet))) continue;
    emails.push(email);
  }
  return [...new Set(emails)].sort();
}

export function extractPhones(text: string): string[] {
  const phones: string[] = [];
  for (const match of text.matchAll(/(?:\+?\d[\d\s().\-]{7,}\d)/g)) {
    phones.push(
      String(match[0] || '')
        .replace(/\s+/g, ' ')
        .trim(),
    );
  }
  return [...new Set(phones)].sort();
}

export function normalizeContactEmails(emails: string[]): string[] {
  return [
    ...new Set(
      emails
        .filter((item) => typeof item === 'string')
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
    ),
  ].sort();
}

function isObviouslyInvalidPhoneCandidate(value: string): boolean {
  const text = String(value).trim();
  if (!text) return true;
  if (DATE_LIKE_PHONE_PATTERNS.some((pattern) => pattern.test(text))) return true;
  const digits = text.replace(/\D/g, '');
  if (digits.length < 7) return true;
  if (/^(?:19|20)\d{6}$/.test(digits)) return true;
  if (/^\d{14,}$/.test(digits) && !text.startsWith('+')) return true;
  return false;
}

function buildPhoneIdentity(value: string, countryCode: string | null): string | null {
  const digits = String(value).replace(/\D/g, '');
  if (!digits) return null;
  const identities = new Set<string>([digits]);
  if (countryCode) {
    if (digits.startsWith(countryCode)) {
      const national = digits.slice(countryCode.length);
      if (national) {
        identities.add(national);
        identities.add(`0${national}`);
      }
    }
    if (digits.startsWith('0') && digits.length > 1) {
      const national = digits.slice(1);
      identities.add(national);
      identities.add(`${countryCode}${national}`);
    }
  }
  return [...identities].sort((a, b) => a.length - b.length || a.localeCompare(b))[0] || null;
}

function phoneDisplayScore(value: string, countryCode: string | null): [number, number, number, string] {
  let score = 0;
  if (countryCode && value.startsWith(`+${countryCode} `)) score += 120;
  else if (countryCode && value.startsWith(`+${countryCode}`)) score += 100;
  else if (value.startsWith('+')) score += 80;
  score += Math.min((value.match(/ /g) || []).length, 3) * 5;
  if (value.includes('-')) score -= 5;
  if (/^\d+$/.test(value.replace(/\D/g, ''))) score -= 10;
  return [score, -value.length, -(value.match(/-/g) || []).length, value];
}

function isBetterPhoneDisplay(left: string, right: string, countryCode: string | null): boolean {
  const a = phoneDisplayScore(left, countryCode);
  const b = phoneDisplayScore(right, countryCode);
  for (let i = 0; i < 3; i++) {
    if (a[i]! !== b[i]!) return a[i]! > b[i]!;
  }
  return a[3]! > b[3]!;
}

function resolveCandidatePhoneCountryCode(candidate: CandidateRow): string | null {
  const identity = buildCandidateIdentity(
    candidate.companyName,
    candidate.website,
    candidate.country,
    candidate.city,
  );
  const countryIso = (candidate.countryIso || identity.countryIso || '').toUpperCase();
  return PHONE_COUNTRY_CODE_MAP[countryIso] || null;
}

export function sanitizePhoneCandidates(candidate: CandidateRow, phones: string[]): string[] {
  const countryCode = resolveCandidatePhoneCountryCode(candidate);
  const selected = new Map<string, string>();
  for (const item of phones) {
    const text = String(item).trim().replace(/\s+/g, ' ');
    if (!text || isObviouslyInvalidPhoneCandidate(text)) continue;
    const identity = buildPhoneIdentity(text, countryCode);
    if (!identity) continue;
    const current = selected.get(identity);
    if (current == null || isBetterPhoneDisplay(text, current, countryCode)) {
      selected.set(identity, text);
    }
  }
  return [...selected.values()].sort();
}

async function refineCandidateContactsWithLlm(
  candidate: CandidateRow,
  mergedText: string,
  emails: string[],
  phones: string[],
): Promise<[string[], string[]]> {
  if (!mergedText.trim()) {
    return [normalizeContactEmails(emails), sanitizePhoneCandidates(candidate, phones)];
  }

  const identity = buildCandidateIdentity(
    candidate.companyName,
    candidate.website,
    candidate.country,
    candidate.city,
  );
  const countryIso = (candidate.countryIso || identity.countryIso || '').toUpperCase();
  const countryName =
    candidate.countryDisplayName || candidate.country || identity.countryDisplayName || '';
  const phoneCountryCode = PHONE_COUNTRY_CODE_MAP[countryIso] || null;
  const promptPayload = {
    companyName: candidate.companyName,
    website: candidate.website,
    countryIso: countryIso || null,
    country: countryName || null,
    phoneCountryCode,
    candidateEmails: emails,
    candidatePhones: phones,
    pageText: mergedText.slice(0, 6000),
  };

  try {
    const model = createChatModel({
      thinking: false,
      temperature: 0.1,
      timeout: CONTACT_EXTRACTION_TIMEOUT_MS,
      maxTokens: 1200,
    });
    const res = await model.invoke([
      new SystemMessage(CONTACT_EXTRACT_PROMPT),
      new HumanMessage(JSON.stringify(promptPayload)),
    ]);
    const content = typeof res.content === 'string' ? res.content : String(res.content ?? '');
    const parsed = safeJsonObject(content);
    const llmEmails = Array.isArray(parsed.emails) ? parsed.emails : [];
    const llmPhones = Array.isArray(parsed.phones) ? parsed.phones : [];
    const normalizedEmails = normalizeContactEmails(
      llmEmails.filter((item): item is string => typeof item === 'string'),
    );
    const normalizedPhones = sanitizePhoneCandidates(
      candidate,
      llmPhones.filter((item): item is string => typeof item === 'string').map((item) => item.trim()),
    );
    return [normalizedEmails, normalizedPhones];
  } catch (exc) {
    logger.warn(
      `candidate contact extraction llm failed for ${candidate.companyName}: ${exc instanceof Error ? exc.message : String(exc)}`,
    );
    return [normalizeContactEmails(emails), sanitizePhoneCandidates(candidate, phones)];
  }
}

export async function collectCandidateContactData(candidate: CandidateRow): Promise<{
  emails: string[];
  phones: string[];
  stats: Record<string, unknown>;
}> {
  const { urls, snippetTexts, meta } = await buildFetchUrlList(candidate);
  const collectedTexts = snippetTexts.filter((text) => text.length >= 40);
  const fetchedUrls: string[] = [];

  for (const url of urls) {
    if (fetchedUrls.length >= CONTACT_FETCH_LIMIT) break;
    try {
      const text = await fetchText(url);
      if (text.length < 40) continue;
      fetchedUrls.push(url);
      collectedTexts.push(text);
    } catch {
      continue;
    }
  }

  const mergedText = collectedTexts.join('\n');
  const rawEmails = extractEmails(mergedText);
  const rawPhones = extractPhones(mergedText);
  const [emails, phones] = await refineCandidateContactsWithLlm(
    candidate,
    mergedText,
    rawEmails,
    rawPhones,
  );

  return {
    emails,
    phones,
    stats: {
      urlsTried: urls,
      urlsFetched: fetchedUrls,
      emailCount: emails.length,
      phoneCount: phones.length,
      emails,
      phones,
      rawEmails,
      rawPhones,
      sourceErrors: (meta.sourceErrors as Record<string, string>) || {},
      urlDiscovery: meta,
    },
  };
}
