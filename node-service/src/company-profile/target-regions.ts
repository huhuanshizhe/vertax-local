/** Port of python-service geo.catalog — ISO / region keys for company profile. */

export type CountryEntry = { iso: string; nameEn: string; nameZh: string };
export type RegionEntry = { key: string; nameEn: string; nameZh: string; isoCodes: string[] };

export const COUNTRIES: CountryEntry[] = [
  { iso: 'US', nameEn: 'United States', nameZh: '美国' },
  { iso: 'CA', nameEn: 'Canada', nameZh: '加拿大' },
  { iso: 'MX', nameEn: 'Mexico', nameZh: '墨西哥' },
  { iso: 'BR', nameEn: 'Brazil', nameZh: '巴西' },
  { iso: 'GB', nameEn: 'United Kingdom', nameZh: '英国' },
  { iso: 'DE', nameEn: 'Germany', nameZh: '德国' },
  { iso: 'FR', nameEn: 'France', nameZh: '法国' },
  { iso: 'IT', nameEn: 'Italy', nameZh: '意大利' },
  { iso: 'ES', nameEn: 'Spain', nameZh: '西班牙' },
  { iso: 'NL', nameEn: 'Netherlands', nameZh: '荷兰' },
  { iso: 'SE', nameEn: 'Sweden', nameZh: '瑞典' },
  { iso: 'CH', nameEn: 'Switzerland', nameZh: '瑞士' },
  { iso: 'AT', nameEn: 'Austria', nameZh: '奥地利' },
  { iso: 'JP', nameEn: 'Japan', nameZh: '日本' },
  { iso: 'KR', nameEn: 'South Korea', nameZh: '韩国' },
  { iso: 'AU', nameEn: 'Australia', nameZh: '澳大利亚' },
  { iso: 'IN', nameEn: 'India', nameZh: '印度' },
  { iso: 'IL', nameEn: 'Israel', nameZh: '以色列' },
  { iso: 'SA', nameEn: 'Saudi Arabia', nameZh: '沙特阿拉伯' },
  { iso: 'AE', nameEn: 'United Arab Emirates', nameZh: '阿联酋' },
  { iso: 'TH', nameEn: 'Thailand', nameZh: '泰国' },
  { iso: 'VN', nameEn: 'Vietnam', nameZh: '越南' },
  { iso: 'MY', nameEn: 'Malaysia', nameZh: '马来西亚' },
  { iso: 'SG', nameEn: 'Singapore', nameZh: '新加坡' },
  { iso: 'ID', nameEn: 'Indonesia', nameZh: '印度尼西亚' },
  { iso: 'PH', nameEn: 'Philippines', nameZh: '菲律宾' },
  { iso: 'TR', nameEn: 'Turkey', nameZh: '土耳其' },
];

const COUNTRY_BY_ISO = new Map(COUNTRIES.map((c) => [c.iso, c]));
const DEFAULT_GLOBAL_ISOS = COUNTRIES.map((c) => c.iso);

export const REGIONS: RegionEntry[] = [
  { key: 'southeast_asia', nameEn: 'Southeast Asia', nameZh: '东南亚', isoCodes: ['TH', 'VN', 'MY', 'SG', 'ID', 'PH'] },
  { key: 'east_asia', nameEn: 'East Asia', nameZh: '东亚', isoCodes: ['JP', 'KR'] },
  {
    key: 'europe',
    nameEn: 'Europe',
    nameZh: '欧洲',
    isoCodes: ['GB', 'DE', 'FR', 'IT', 'ES', 'NL', 'SE', 'CH', 'AT', 'TR'],
  },
  { key: 'north_america', nameEn: 'North America', nameZh: '北美', isoCodes: ['US', 'CA', 'MX'] },
  { key: 'latin_america', nameEn: 'Latin America', nameZh: '拉美', isoCodes: ['BR', 'MX'] },
  { key: 'middle_east', nameEn: 'Middle East', nameZh: '中东', isoCodes: ['AE', 'SA', 'IL', 'TR'] },
  { key: 'oceania', nameEn: 'Oceania', nameZh: '大洋洲', isoCodes: ['AU'] },
  { key: 'global', nameEn: 'Global', nameZh: '全球市场', isoCodes: [...DEFAULT_GLOBAL_ISOS] },
];

const REGION_BY_KEY = new Map(REGIONS.map((r) => [r.key, r]));

/** Accept only ISO codes or region keys; drop everything else. */
export function normalizeTargetRegions(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of values) {
    if (typeof item !== 'string') continue;
    const raw = item.trim();
    if (!raw) continue;
    let storage: string | null = null;
    if (REGION_BY_KEY.has(raw)) storage = raw;
    else if (COUNTRY_BY_ISO.has(raw.toUpperCase())) storage = raw.toUpperCase();
    if (!storage || seen.has(storage)) continue;
    seen.add(storage);
    out.push(storage);
  }
  return out;
}

export function formatTargetRegionPromptList(): string {
  const lines: string[] = [];
  for (const region of REGIONS) {
    lines.push(`- "${region.key}": ${region.nameZh} (multi-country region)`);
  }
  for (const country of COUNTRIES) {
    lines.push(`- "${country.iso}": ${country.nameZh}`);
  }
  return lines.join('\n');
}

export function listTargetRegionOptions(): Array<{
  key: string;
  labelZh: string;
  labelEn: string;
  kind: 'region' | 'country';
}> {
  return [
    ...REGIONS.map((r) => ({
      key: r.key,
      labelZh: r.nameZh,
      labelEn: r.nameEn,
      kind: 'region' as const,
    })),
    ...COUNTRIES.map((c) => ({
      key: c.iso,
      labelZh: c.nameZh,
      labelEn: c.nameEn,
      kind: 'country' as const,
    })),
  ];
}

/** Expand stored ISO/region keys into a deduped ISO list (for discovery country sampling). */
export function expandToIsoCodes(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of values) {
    if (typeof item !== 'string') continue;
    const raw = item.trim();
    if (!raw) continue;
    let codes: string[] = [];
    const region = REGION_BY_KEY.get(raw);
    if (region) codes = region.isoCodes;
    else if (COUNTRY_BY_ISO.has(raw.toUpperCase())) codes = [raw.toUpperCase()];
    for (const code of codes) {
      if (!COUNTRY_BY_ISO.has(code) || seen.has(code)) continue;
      seen.add(code);
      out.push(code);
    }
  }
  return out;
}

export function isoToNameEn(iso: string): string {
  return COUNTRY_BY_ISO.get((iso || '').toUpperCase())?.nameEn || iso || 'United States';
}

const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'US',
  america: 'US',
  uk: 'GB',
  britain: 'GB',
  korea: 'KR',
  uae: 'AE',
  美国: 'US',
  英国: 'GB',
  日本: 'JP',
  德国: 'DE',
  法国: 'FR',
  澳大利亚: 'AU',
  新加坡: 'SG',
  泰国: 'TH',
  越南: 'VN',
  印度: 'IN',
};

/** Resolve free-text country → [iso, displayNameZh|En]. */
export function resolveCountry(value: string | null | undefined): [string | null, string | null] {
  const raw = String(value || '').trim();
  if (!raw) return [null, null];
  const upper = raw.toUpperCase();
  if (COUNTRY_BY_ISO.has(upper)) {
    const c = COUNTRY_BY_ISO.get(upper)!;
    return [c.iso, c.nameZh];
  }
  const compact = raw.toLowerCase().replace(/[^\w\u4e00-\u9fff]+/g, '');
  const aliased = COUNTRY_ALIASES[compact];
  if (aliased && COUNTRY_BY_ISO.has(aliased)) {
    const c = COUNTRY_BY_ISO.get(aliased)!;
    return [c.iso, c.nameZh];
  }
  for (const c of COUNTRIES) {
    if (c.nameEn.toLowerCase() === raw.toLowerCase() || c.nameZh === raw) {
      return [c.iso, c.nameZh];
    }
  }
  return [null, raw];
}
