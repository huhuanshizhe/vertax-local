import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { createChatModel } from '../agent/llm.js';
import { expandToIsoCodes, isoToNameEn } from '../company-profile/target-regions.js';

export const DISCOVERY_KEYWORD_POOL_SIZE = 10;
export const ENTITY_LONGTAIL_POOL_SIZE = 10;
export const LOCAL_QUERIES_PER_RUN = 4;
export const ONLINE_KEYWORDS_PER_RUN = 2;
export const DEFAULT_COUNTRY_ISO = 'US';
export const KEYWORD_LLM_TIMEOUT = 90_000;
export const CHINA_EXCLUSION_SUFFIX = '-China -site:1688.com -site:made-in-china.com';

const PRODUCT_LONGTAIL_PROMPT = `You are a B2B product taxonomy expert.

Given core product names and a seed, expand them into exactly ${ENTITY_LONGTAIL_POOL_SIZE} DISTINCT English long-tail
product phrases (variants, use-cases, specs, adjacent SKUs). These are ENTITY phrases, not
full search queries — do NOT add buyer roles like distributor/hospital unless part of the product name.

Rules:
1. Output ONLY a JSON string array (no markdown, no commentary).
2. Each phrase should be 2–6 words, concrete product language.
3. Do NOT include any country or city names.
4. Do NOT include company brand names of the seller.
5. Vary phrasing so different seeds produce different expansions of the same core products.

Example:
["veterinary orthopedic locking plate", "small animal TPLO implant kit"]
`;

const INDUSTRY_LONGTAIL_PROMPT = `You are a B2B industry taxonomy expert.

Given target industry names and a seed, expand them into exactly ${ENTITY_LONGTAIL_POOL_SIZE} DISTINCT English long-tail
industry / vertical phrases (sub-segments, buyer verticals, adjacent markets). These are ENTITY
phrases, not full search queries.

Rules:
1. Output ONLY a JSON string array (no markdown, no commentary).
2. Each phrase should be 2–6 words, concrete industry language.
3. Do NOT include any country or city names.
4. Do NOT include company brand names.
5. Vary phrasing so different seeds produce different expansions of the same industries.

Example:
["companion animal specialty clinics", "veterinary referral hospitals"]
`;

const LONG_TAIL_KEYWORD_PROMPT = `You are a B2B outbound search-query expert.

Given a company profile JSON, generate exactly ${DISCOVERY_KEYWORD_POOL_SIZE} DISTINCT English long-tail search phrases
that would find potential overseas buyer companies (not the seller themselves).

The profile's coreProducts and targetIndustries may already be long-tail entity expansions —
use them as building blocks and combine with buyer type / scenario.

Rules:
1. Output ONLY a JSON string array (no markdown, no commentary).
2. Each phrase should be 3–8 words, specific (product + buyer type / scenario), not generic words like "company" alone.
3. Do NOT include any country or city names.
4. Do NOT include the seller's own company name.
5. Prefer buyer-side language (clinic, hospital, distributor, OEM, procurement, etc.).
6. Vary phrases so repeated runs with different seeds produce different sets.

Example:
["veterinary orthopedic implant distributor", "animal hospital diagnostic imaging buyer"]
`;

/** Plain profile object (camelCase), e.g. CompanyProfileService.getCurrent(). */
export type DiscoveryProfile = {
  companyName?: string;
  companyIntro?: string;
  coreProducts?: unknown;
  targetIndustries?: unknown;
  buyerPersonas?: unknown;
  painPoints?: unknown;
  buyingTriggers?: unknown;
  scenarios?: unknown;
  techAdvantages?: unknown;
  targetRegions?: unknown;
};

function dedupe(keywords: string[], limit?: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of keywords) {
    const value = String(item || '').trim();
    if (!value) continue;
    const lower = value.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(value);
    if (limit != null && out.length >= limit) break;
  }
  return out;
}

function collectNames(values: unknown, preferredKeys: string[]): string[] {
  const names: string[] = [];
  if (!Array.isArray(values)) return names;
  for (const item of values) {
    if (typeof item === 'string' && item.trim()) {
      names.push(item.trim());
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    for (const key of preferredKeys) {
      const value = record[key];
      if (typeof value === 'string' && value.trim()) {
        names.push(value.trim());
        break;
      }
    }
  }
  return names;
}

function profileMaterial(profile: DiscoveryProfile): Record<string, unknown> {
  return {
    coreProducts: collectNames(profile.coreProducts, ['nameEn', 'name']).slice(0, 8),
    targetIndustries: collectNames(profile.targetIndustries, ['nameEn', 'name']).slice(0, 8),
    companyIntro: String(profile.companyIntro || '').slice(0, 800),
    buyerPersonas: profile.buyerPersonas || [],
    painPoints: profile.painPoints || [],
    buyingTriggers: profile.buyingTriggers || [],
    scenarios: profile.scenarios || [],
    techAdvantages: profile.techAdvantages || [],
    seed: null,
  };
}

function fallbackKeywords(profile: DiscoveryProfile): string[] {
  const products = collectNames(profile.coreProducts, ['nameEn', 'name']);
  const industries = collectNames(profile.targetIndustries, ['nameEn', 'name']);
  const phrases: string[] = [];
  for (const product of products.slice(0, 4)) {
    phrases.push(`${product} distributor`, `${product} buyer`);
  }
  for (const industry of industries.slice(0, 4)) {
    phrases.push(`${industry} procurement`, `${industry} company`);
  }
  return dedupe(phrases, DISCOVERY_KEYWORD_POOL_SIZE);
}

function parseStringArray(text: string): string[] {
  let raw = text.trim();
  if (raw.startsWith('```')) {
    raw = raw.replace('```json', '').replace(/```/g, '').trim();
  }
  const match = /\[[\s\S]*\]/.exec(raw);
  if (match) raw = match[0];
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) throw new Error('LLM output is not an array');
  return parsed
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
}

async function chatJsonArray(system: string, user: string, temperature: number): Promise<string[]> {
  const model = createChatModel({
    thinking: false,
    temperature,
    timeout: KEYWORD_LLM_TIMEOUT,
    maxTokens: 1200,
  });
  const res = await model.invoke([new SystemMessage(system), new HumanMessage(user)]);
  const content = typeof res.content === 'string' ? res.content : String(res.content ?? '');
  return parseStringArray(content);
}

function mulberry32(seed: number): () => number {
  let s = seed;
  return () => {
    s += 0x6d2b79f5;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededRng(seed: string): () => number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (Math.imul(31, h) + seed.charCodeAt(i)) | 0;
  return mulberry32(h >>> 0);
}

async function expandEntityLongtails(opts: {
  entities: string[];
  seed: string;
  systemPrompt: string;
  entityKey: string;
  label: string;
}): Promise<[string[], Record<string, unknown>]> {
  const meta: Record<string, unknown> = {
    source: 'llm',
    seed: opts.seed,
    entities: opts.entities,
  };
  const fallback = dedupe(opts.entities, ENTITY_LONGTAIL_POOL_SIZE);
  if (!opts.entities.length) {
    meta.source = 'fallback';
    meta.longtails = [];
    return [[], meta];
  }
  try {
    const longtails = dedupe(
      await chatJsonArray(
        opts.systemPrompt,
        JSON.stringify({ [opts.entityKey]: opts.entities, seed: opts.seed }),
        0.9,
      ),
      ENTITY_LONGTAIL_POOL_SIZE,
    );
    if (longtails.length < 3) throw new Error(`too few ${opts.label} longtails from LLM: ${longtails.length}`);
    meta.longtails = longtails;
    return [longtails, meta];
  } catch (exc) {
    meta.source = 'fallback';
    meta.error = exc instanceof Error ? exc.message : String(exc);
    meta.longtails = fallback;
    return [fallback, meta];
  }
}

export async function expandProductLongtails(
  profile: DiscoveryProfile,
  seed: string,
): Promise<[string[], Record<string, unknown>]> {
  const products = collectNames(profile.coreProducts, ['nameEn', 'name']).slice(0, 8);
  return expandEntityLongtails({
    entities: products,
    seed: String(seed),
    systemPrompt: PRODUCT_LONGTAIL_PROMPT,
    entityKey: 'coreProducts',
    label: 'product',
  });
}

export async function expandIndustryLongtails(
  profile: DiscoveryProfile,
  seed: string,
): Promise<[string[], Record<string, unknown>]> {
  const industries = collectNames(profile.targetIndustries, ['nameEn', 'name']).slice(0, 8);
  return expandEntityLongtails({
    entities: industries,
    seed: String(seed),
    systemPrompt: INDUSTRY_LONGTAIL_PROMPT,
    entityKey: 'targetIndustries',
    label: 'industry',
  });
}

export async function generateDiscoveryKeywords(
  profile: DiscoveryProfile,
  seed: string,
): Promise<[string[], Record<string, unknown>]> {
  const material = profileMaterial(profile);
  const originalProducts = [...(material.coreProducts as string[])];
  const originalIndustries = [...(material.targetIndustries as string[])];

  const [productLongtails, productMeta] = await expandProductLongtails(profile, `${seed}:product`);
  const [industryLongtails, industryMeta] = await expandIndustryLongtails(profile, `${seed}:industry`);

  if (productLongtails.length) material.coreProducts = productLongtails;
  if (industryLongtails.length) material.targetIndustries = industryLongtails;
  material.seed = String(seed);

  const meta: Record<string, unknown> = {
    material: {
      coreProducts: originalProducts,
      targetIndustries: originalIndustries,
      expandedCoreProducts: material.coreProducts,
      expandedTargetIndustries: material.targetIndustries,
      seed,
    },
    productLongtails,
    industryLongtails,
    productExpand: productMeta,
    industryExpand: industryMeta,
    source: 'llm',
  };

  try {
    const keywords = dedupe(
      await chatJsonArray(LONG_TAIL_KEYWORD_PROMPT, JSON.stringify(material), 0.85),
      DISCOVERY_KEYWORD_POOL_SIZE,
    );
    if (keywords.length < 3) throw new Error(`too few keywords from LLM: ${keywords.length}`);
    meta.keywordPool = keywords;
    return [keywords, meta];
  } catch (exc) {
    const keywords = fallbackKeywords(profile);
    meta.source = 'fallback';
    meta.error = exc instanceof Error ? exc.message : String(exc);
    meta.keywordPool = keywords;
    return [keywords, meta];
  }
}

export function selectKeywordsForRun(keywords: string[], seed: string, limit: number): string[] {
  const pool = dedupe(keywords.map((item) => String(item).trim()).filter(Boolean));
  if (!pool.length) return [];
  const rng = seededRng(String(seed));
  const shuffled = pool.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, Math.max(0, limit));
}

export function sampleDiscoveryCountries(profile: DiscoveryProfile, seed: string, count: number): string[] {
  if (count <= 0) return [];
  const codes = expandToIsoCodes(profile.targetRegions || []);
  const unique = [...new Set(codes)];
  const pool = unique.length ? unique : [DEFAULT_COUNTRY_ISO];
  const rng = seededRng(`${seed}:countries`);
  const out: string[] = [];
  let deck = pool.slice();
  shuffleInPlace(deck, rng);
  while (out.length < count && deck.length) out.push(deck.pop()!);
  while (out.length < count) {
    deck = pool.slice();
    shuffleInPlace(deck, rng);
    for (const code of deck) {
      if (out.length >= count) break;
      out.push(code);
    }
  }
  return out;
}

function shuffleInPlace(arr: string[], rng: () => number): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

export function composeLocalSearchQuery(keyword: string, countryIso: string): string {
  const regionName = isoToNameEn(countryIso);
  return `${keyword.trim()} ${regionName} ${CHINA_EXCLUSION_SUFFIX}`.trim();
}
