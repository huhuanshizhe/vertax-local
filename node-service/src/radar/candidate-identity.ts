import { createHash } from 'node:crypto';
import { resolveCountry } from '../company-profile/target-regions.js';

const PAREN_SUFFIX_PATTERN = /^(?<outer>.*?)\s*[\(（](?<inner>[^()（）]+)[\)）]\s*$/;
const COMPOSITE_VALUE_SPLIT = /\s*(?:\/|\\|\||,|;|、|，|；|\n)\s*/;
const MIXED_ZH_EN_NAME_PATTERN =
  /^([\u4e00-\u9fff][\u4e00-\u9fff·&()（）\-\s]{1,80})\s+([A-Za-z][A-Za-z0-9&.,'()\-/\s]{1,120})$/;
const MIXED_EN_ZH_NAME_PATTERN =
  /^([A-Za-z][A-Za-z0-9&.,'()\-/\s]{1,120})\s+([\u4e00-\u9fff][\u4e00-\u9fff·&()（）\-\s]{1,80})$/;

const CITY_ALIAS_TO_DISPLAY: Record<string, string> = {
  beijing: '北京',
  北京: '北京',
  shanghai: '上海',
  上海: '上海',
  shenzhen: '深圳',
  深圳: '深圳',
  guangzhou: '广州',
  广州: '广州',
  hangzhou: '杭州',
  杭州: '杭州',
  singapore: '新加坡',
  新加坡: '新加坡',
  tokyo: '东京',
  东京: '东京',
  london: '伦敦',
  伦敦: '伦敦',
  'new york': '纽约',
  newyork: '纽约',
};

export function normalizeText(value: string | null | undefined): string {
  if (!value) return '';
  let lowered = value.trim().toLowerCase();
  lowered = lowered.replace(
    /\b(inc|inc\.|llc|ltd|ltd\.|corp|corp\.|co|co\.|gmbh|s\.a\.|ag|bv|nv|plc)\b/g,
    ' ',
  );
  lowered = lowered.replace(/[^\w\u4e00-\u9fff]+/g, ' ');
  return lowered.replace(/\s+/g, ' ').trim();
}

function compactAliasKey(value: string | null | undefined): string {
  return normalizeText(value).replace(/\s+/g, '');
}

function iterNormalizationCandidates(value: string | null | undefined): string[] {
  const raw = String(value || '').trim();
  if (!raw) return [];
  const seen = new Set<string>();
  const candidates: string[] = [];
  const add = (candidate: string | null | undefined) => {
    const token = String(candidate || '')
      .trim()
      .replace(/^[(（]+|[)）]+$/g, '');
    if (!token) return;
    const lowered = token.toLowerCase();
    if (seen.has(lowered)) return;
    seen.add(lowered);
    candidates.push(token);
  };
  add(raw);
  add(raw.replace(/\s*[\(（][^()（）]+[\)）]\s*/g, ' '));
  for (const part of raw.split(COMPOSITE_VALUE_SPLIT)) add(part);
  for (const inner of raw.matchAll(/[\(（]([^()（）]+)[\)）]/g)) add(inner[1]);
  return candidates;
}

export function detectLanguageBucket(value: string | null | undefined): string {
  const text = String(value || '').trim();
  if (!text) return 'unknown';
  const hasZh = /[\u4e00-\u9fff]/.test(text);
  const hasEn = /[A-Za-z]/.test(text);
  if (hasZh && !hasEn) return 'zh';
  if (hasEn && !hasZh) return 'en';
  if (hasZh && hasEn) return 'mixed';
  return 'other';
}

function extractMixedLanguageNameParts(rawName: string): [string | null, string | null] {
  const text = rawName.trim();
  if (detectLanguageBucket(text) !== 'mixed') return [null, null];
  for (const separator of [' / ', ' | ', ' - ', ' – ', ' — ']) {
    if (!text.includes(separator)) continue;
    const parts = text.split(separator).map((s) => s.trim()).filter(Boolean);
    if (parts.length !== 2) continue;
    const [left, right] = parts;
    const leftLang = detectLanguageBucket(left);
    const rightLang = detectLanguageBucket(right);
    if (leftLang === 'zh' && rightLang === 'en') return [left, right];
    if (leftLang === 'en' && rightLang === 'zh') return [right, left];
  }
  const zhEn = MIXED_ZH_EN_NAME_PATTERN.exec(text);
  if (zhEn) return [zhEn[1].trim(), zhEn[2].trim()];
  const enZh = MIXED_EN_ZH_NAME_PATTERN.exec(text);
  if (enZh) return [enZh[2].trim(), enZh[1].trim()];
  return [null, null];
}

function isKnownCity(value: string | null | undefined): boolean {
  return iterNormalizationCandidates(value).some(
    (c) => compactAliasKey(c) in CITY_ALIAS_TO_DISPLAY,
  );
}

export function normalizeCity(city: string | null | undefined): string | null {
  const raw = String(city || '').trim();
  if (!raw) return null;
  for (const candidate of iterNormalizationCandidates(raw)) {
    const display = CITY_ALIAS_TO_DISPLAY[compactAliasKey(candidate)];
    if (display) return display;
  }
  return raw;
}

export function normalizeCountry(country: string | null | undefined): [string | null, string | null] {
  const raw = String(country || '').trim();
  if (!raw) return [null, null];
  for (const candidate of iterNormalizationCandidates(raw)) {
    const [iso, display] = resolveCountry(candidate);
    if (iso) return [iso, display];
  }
  return [null, raw];
}

export function parseCompanyName(
  companyName: string,
  city?: string | null,
): {
  primaryName: string;
  companyNameZh: string | null;
  companyNameEn: string | null;
  cityNormalized: string | null;
  nameIdentityKey: string;
} {
  const rawName = String(companyName || '').trim();
  const fallbackCity = normalizeCity(city);
  if (!rawName) {
    return {
      primaryName: '',
      companyNameZh: null,
      companyNameEn: null,
      cityNormalized: fallbackCity,
      nameIdentityKey: '',
    };
  }

  let primaryName = rawName;
  let companyNameZh: string | null = null;
  let companyNameEn: string | null = null;
  let cityNormalized = fallbackCity;

  const [mixedZh, mixedEn] = extractMixedLanguageNameParts(rawName);
  if (mixedZh || mixedEn) {
    companyNameZh = mixedZh;
    companyNameEn = mixedEn;
    primaryName = companyNameZh || companyNameEn || rawName;
  }

  const match = PAREN_SUFFIX_PATTERN.exec(rawName);
  if (match?.groups) {
    const outer = match.groups.outer.trim();
    const inner = match.groups.inner.trim();
    const outerLang = detectLanguageBucket(outer);
    const innerLang = detectLanguageBucket(inner);

    if (isKnownCity(inner)) {
      cityNormalized = normalizeCity(inner) || cityNormalized;
      primaryName = outer || rawName;
      if (outerLang === 'zh') companyNameZh = outer;
      else if (outerLang === 'en') companyNameEn = outer;
    } else if (outerLang === 'zh') {
      primaryName = outer || rawName;
      companyNameZh = outer || rawName;
      if (innerLang === 'en') companyNameEn = inner;
    } else if (outerLang === 'en') {
      primaryName = outer || rawName;
      companyNameEn = outer || rawName;
      if (innerLang === 'zh') companyNameZh = inner;
    } else if (outerLang === innerLang) {
      primaryName = outer || rawName;
      if (outerLang === 'zh') companyNameZh = outer || rawName;
      else if (outerLang === 'en') companyNameEn = outer || rawName;
    } else {
      primaryName = outer || rawName;
    }
  }

  if (companyNameZh === null && companyNameEn === null) {
    const language = detectLanguageBucket(primaryName);
    if (language === 'zh') companyNameZh = primaryName;
    else if (language === 'en') companyNameEn = primaryName;
  }
  if (companyNameZh === null && detectLanguageBucket(rawName) === 'zh') companyNameZh = rawName;
  if (companyNameEn === null && detectLanguageBucket(rawName) === 'en') companyNameEn = rawName;

  primaryName = companyNameZh || companyNameEn || primaryName || rawName;
  const nameIdentityKey = normalizeText(primaryName);
  return { primaryName, companyNameZh, companyNameEn, cityNormalized, nameIdentityKey };
}

export function extractRootDomain(urlOrDomain: string | null | undefined): string | null {
  if (!urlOrDomain) return null;
  const raw = urlOrDomain.trim();
  if (!raw) return null;
  const candidate = raw.startsWith('http') ? raw : `https://${raw}`;
  try {
    let hostname = new URL(candidate).hostname.toLowerCase();
    if (hostname.startsWith('www.')) hostname = hostname.slice(4);
    return hostname || null;
  } catch {
    return null;
  }
}

export function buildCandidateHash(nameIdentityKey: string, countryIso: string | null): string {
  const identity = `${nameIdentityKey}|${countryIso || ''}`;
  return createHash('sha256').update(identity, 'utf8').digest('hex');
}

export function buildCandidateIdentity(
  companyName: string,
  website: string | null | undefined,
  country: string | null | undefined,
  city: string | null | undefined,
): {
  candidateHash: string;
  normalizedName: string;
  nameIdentityKey: string;
  companyNameZh: string | null;
  companyNameEn: string | null;
  countryIso: string | null;
  countryDisplayName: string | null;
  cityNormalized: string | null;
  rootDomain: string | null;
} {
  const parsed = parseCompanyName(companyName, city);
  const [countryIso, countryDisplayName] = normalizeCountry(country);
  const cityNormalized = parsed.cityNormalized || normalizeCity(city);
  const nameIdentityKey = parsed.nameIdentityKey || normalizeText(companyName);
  return {
    candidateHash: buildCandidateHash(nameIdentityKey, countryIso),
    normalizedName: nameIdentityKey,
    nameIdentityKey,
    companyNameZh: parsed.companyNameZh,
    companyNameEn: parsed.companyNameEn,
    countryIso,
    countryDisplayName,
    cityNormalized,
    rootDomain: extractRootDomain(website),
  };
}

export function getCandidateEffectiveCountryIso(candidate: {
  countryIso?: string | null;
  country?: string | null;
}): string | null {
  if (candidate.countryIso) return candidate.countryIso;
  const [iso] = normalizeCountry(candidate.country);
  return iso;
}
