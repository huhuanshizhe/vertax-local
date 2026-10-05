import { Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { chatJsonSchema, type JsonSchemaSpec } from '../agent/llm.js';
import { nowIso, parseJson, toJson } from '../common/json.js';
import { logSearchProviderFailure } from '../common/provider-errors.js';
import { getDb, schema } from '../db/index.js';
import {
  beginJobState,
  completeJobState,
  failJobState,
  readJobState,
} from './outreach.job-state.js';
import * as repo from './outreach.repository.js';

const logger = new Logger('OutreachContactSearch');

const CONTACT_SEARCH_TIMEOUT_MS = 30_000;
const CONTACT_EXTRACTION_TIMEOUT_MS = 180_000;

const CONTACT_EXTRACT_SCHEMA: JsonSchemaSpec = {
  name: 'outreach_contacts',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['contacts'],
    properties: {
      contacts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'title', 'currentCompany', 'email', 'phone', 'linkedIn', 'source'],
          properties: {
            name: { type: 'string' },
            title: { type: 'string' },
            currentCompany: { type: 'string' },
            email: { type: 'string' },
            phone: { type: 'string' },
            linkedIn: { type: 'string' },
            source: { type: 'string' },
          },
        },
      },
    },
  },
};

const CONTACT_SEARCH_ROLES = [
  'CEO OR President OR Managing Director OR General Manager',
  'Owner OR Founder',
  'Procurement Manager OR Purchasing Manager OR Sourcing Manager',
  'COO OR Operations Director OR Operations Manager',
  'Supply Chain Director OR Supply Chain Manager OR Logistics Manager',
  'Business Development Director OR Commercial Director OR Sales Director',
] as const;

type CompanyRow = typeof schema.prospectCompany.$inferSelect;
type CandidateRow = typeof schema.pyRadarCandidates.$inferSelect;
type ContactCandidate = Record<string, unknown>;

function resolveContactSearchRoles(): string[] {
  const raw = (process.env.OUTREACH_CONTACT_SEARCH_ROLES || '').trim();
  if (!raw) return [...CONTACT_SEARCH_ROLES];
  const parsed = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return parsed.length ? parsed : [...CONTACT_SEARCH_ROLES];
}

function normalizeLinkedInUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  let textValue = value.trim();
  if (!textValue) return null;
  if (!textValue.startsWith('http://') && !textValue.startsWith('https://')) {
    textValue = `https://${textValue.replace(/^\/+/, '')}`;
  }
  return textValue.replace(/\/+$/, '');
}

function normalizeCompanyDomain(value: string | null | undefined): string | null {
  let textValue = String(value || '').trim();
  if (!textValue) return null;
  if (!textValue.includes('://')) textValue = `https://${textValue}`;
  try {
    let hostname = (new URL(textValue).hostname || '').toLowerCase().trim();
    hostname = hostname.replace(/^www\./, '');
    return hostname || null;
  } catch {
    return null;
  }
}

function normalizeCompanyMatchText(value: string | null | undefined): string {
  let textValue = String(value || '')
    .trim()
    .toLowerCase();
  if (!textValue) return '';

  const normalizedDomain = normalizeCompanyDomain(textValue);
  if (normalizedDomain) textValue = normalizedDomain;

  textValue = textValue.replace(/&/g, 'and');
  textValue = textValue.replace(/[^0-9a-z\u4e00-\u9fff]+/g, '');

  const suffixes = [
    'co',
    'company',
    'corp',
    'corporation',
    'inc',
    'limited',
    'ltd',
    'llc',
    '有限公司',
    '有限责任公司',
    '股份有限公司',
  ];
  let changed = true;
  while (changed && textValue) {
    changed = false;
    for (const suffix of suffixes) {
      if (textValue.endsWith(suffix) && textValue.length > suffix.length + 1) {
        textValue = textValue.slice(0, -suffix.length);
        changed = true;
        break;
      }
    }
  }
  return textValue;
}

function normalizeCompanyAliasKey(value: string | null | undefined): string {
  const normalized = normalizeCompanyMatchText(value);
  if (!normalized) return '';
  return normalized.replace(/(.)\1+/g, '$1');
}

function buildTargetCompanyMatchHints(companyNames: string[], companyDomain: string | null): Set<string> {
  const hints = new Set<string>();
  for (const value of companyNames) {
    const normalized = normalizeCompanyMatchText(value);
    if (normalized.length >= 2) hints.add(normalized);
  }
  const normalizedDomain = normalizeCompanyDomain(companyDomain);
  if (normalizedDomain) {
    const hostnameHint = normalizeCompanyMatchText(normalizedDomain);
    if (hostnameHint.length >= 3) hints.add(hostnameHint);
    const rootLabel = normalizedDomain.split('.')[0]?.trim() || '';
    const rootHint = normalizeCompanyMatchText(rootLabel);
    if (rootHint.length >= 3) hints.add(rootHint);
  }
  return hints;
}

function matchesTargetCompanyText(value: string | null | undefined, targetHints: Set<string>): boolean {
  const normalized = normalizeCompanyMatchText(value);
  if (!normalized || !targetHints.size) return false;
  for (const hint of targetHints) {
    if (normalized.includes(hint)) return true;
  }
  const aliasNormalized = normalizeCompanyAliasKey(value);
  if (!aliasNormalized) return false;
  const aliasHints = new Set(
    [...targetHints].map((hint) => normalizeCompanyAliasKey(hint)).filter(Boolean),
  );
  return aliasHints.has(aliasNormalized);
}

function findMatchingSearchResult(
  results: ContactCandidate[],
  sourceValue: string | null | undefined,
): ContactCandidate | null {
  const normalizedSource = normalizeLinkedInUrl(sourceValue);
  if (!normalizedSource) return null;
  for (const result of results) {
    const candidateUrl = normalizeLinkedInUrl(
      String(result.url || result.source || '').trim() || null,
    );
    if (candidateUrl && candidateUrl === normalizedSource) return result;
  }
  return null;
}

function isTargetCompanyOfficialSource(
  sourceResult: ContactCandidate | null,
  targetCompanyDomain: string | null,
): boolean {
  if (!sourceResult || !targetCompanyDomain) return false;
  const sourceDomain = normalizeCompanyDomain(String(sourceResult.url || sourceResult.source || '').trim());
  const targetDomain = normalizeCompanyDomain(targetCompanyDomain);
  if (!sourceDomain || !targetDomain) return false;
  if (sourceDomain === targetDomain || sourceDomain.endsWith(`.${targetDomain}`)) return true;
  return normalizeCompanyAliasKey(sourceDomain) === normalizeCompanyAliasKey(targetDomain);
}

function resolveContactSearchNames(company: CompanyRow, candidate: CandidateRow | null): string[] {
  const englishName = String(candidate?.companyNameEn || '').trim();
  const chineseName = String(candidate?.companyNameZh || '').trim();
  const rawName = String(company.name || candidate?.companyName || '').trim();
  const names: string[] = [];
  const seen = new Set<string>();
  for (const value of [englishName, chineseName, rawName]) {
    const textValue = String(value || '').trim();
    if (!textValue) continue;
    const dedupeKey = textValue.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    names.push(textValue);
  }
  return names;
}

function buildContactProfileQueries(companyName: string, roles: string[]): Array<[string, string]> {
  return roles.map((role) => [role, `"${companyName}" ${role} LinkedIn profile`]);
}

function buildContactOfficialQueries(
  companyName: string,
  companyDomain: string | null,
): Array<[string, string]> {
  const normalizedDomain = normalizeCompanyDomain(companyDomain);
  if (!normalizedDomain) return [];
  return [
    ['Official leadership page', `"${companyName}" leadership site:${normalizedDomain}`],
    ['Official team page', `"${companyName}" team site:${normalizedDomain}`],
    ['Official about page', `"${companyName}" about site:${normalizedDomain}`],
  ];
}

async function requestJson(
  url: string,
  opts: { method?: string; headers?: Record<string, string>; body?: unknown; timeoutMs?: number },
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? CONTACT_SEARCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers: opts.headers,
      body: opts.body != null ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    return (await res.json()) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}

async function searchContactsWithExa(
  companyName: string,
  roles: string[],
  companyDomain: string | null,
): Promise<ContactCandidate[]> {
  const apiKey = (process.env.EXA_API_KEY || '').trim();
  if (!apiKey) throw new Error('EXA_API_KEY is not configured');

  const collected: ContactCandidate[] = [];
  let succeeded = 0;
  const queries = [
    ...buildContactProfileQueries(companyName, roles),
    ...buildContactOfficialQueries(companyName, companyDomain),
  ];

  for (const [role, query] of queries) {
    try {
      const payload = await requestJson('https://api.exa.ai/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
        body: {
          query,
          numResults: 5,
          type: 'neural',
          useAutoprompt: true,
          contents: { text: { maxCharacters: 1000 } },
        },
      });
      const results = Array.isArray(payload.results) ? payload.results : [];
      for (const item of results) {
        if (!item || typeof item !== 'object') continue;
        collected.push({ ...(item as ContactCandidate), _role: role });
      }
      succeeded += 1;
    } catch (exc) {
      logSearchProviderFailure(
        logger,
        `outreach exa contact search failed for ${companyName} / ${role}`,
        exc,
      );
    }
  }

  logger.log(
    `outreach exa contact search completed for ${companyName}: ${collected.length} results across ${succeeded}/${queries.length} queries`,
  );
  return collected;
}

async function searchContactsWithTavily(
  companyName: string,
  roles: string[],
  companyDomain: string | null,
): Promise<ContactCandidate[]> {
  const apiKey = (process.env.TAVILY_API_KEY || '').trim();
  if (!apiKey) throw new Error('TAVILY_API_KEY is not configured');

  const collected: ContactCandidate[] = [];
  let succeeded = 0;
  const queries = [
    ...buildContactProfileQueries(companyName, roles),
    ...buildContactOfficialQueries(companyName, companyDomain),
  ];

  for (const [role, query] of queries) {
    try {
      const payload = await requestJson('https://api.tavily.com/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: { query, max_results: 5, search_depth: 'advanced' },
      });
      const results = Array.isArray(payload.results) ? payload.results : [];
      for (const item of results) {
        if (!item || typeof item !== 'object') continue;
        const row = item as ContactCandidate;
        collected.push({
          title: row.title,
          url: row.url,
          text: row.content,
          source: row.url || 'Tavily',
          _role: role,
          _provider: 'Tavily',
        });
      }
      succeeded += 1;
    } catch (exc) {
      logSearchProviderFailure(
        logger,
        `outreach tavily contact search failed for ${companyName} / ${role}`,
        exc,
      );
    }
  }

  logger.log(
    `outreach tavily contact search completed for ${companyName}: ${collected.length} results across ${succeeded}/${queries.length} queries`,
  );
  return collected;
}

async function searchContacts(
  companyName: string,
  roles: string[],
  companyDomain: string | null,
): Promise<ContactCandidate[]> {
  const searchers = [searchContactsWithExa, searchContactsWithTavily];
  const settled = await Promise.allSettled(
    searchers.map((searcher) => searcher(companyName, roles, companyDomain)),
  );
  const collected: ContactCandidate[] = [];
  for (const result of settled) {
    if (result.status === 'fulfilled') {
      collected.push(...result.value);
    } else {
      logger.warn(
        `outreach contact search source failed for ${companyName}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`,
      );
    }
  }
  return collected;
}

async function extractContactsForRole(
  results: ContactCandidate[],
  role: string,
  opts: { targetCompanyNames: string[]; targetCompanyDomain: string | null },
): Promise<ContactCandidate[]> {
  if (!results.length) return [];

  const targetHints = buildTargetCompanyMatchHints(opts.targetCompanyNames, opts.targetCompanyDomain);
  const targetNamesText =
    opts.targetCompanyNames.map((n) => String(n || '').trim()).filter(Boolean).join(', ') || '目标公司';
  const targetDomainText = opts.targetCompanyDomain || '';

  const system = [
    `Extract contacts for role "${role}". `,
    'Return a JSON object { "contacts": [...] }. Each person must be a separate object. ',
    'Only include people whose current company matches the target company. ',
    'If the source is a third-party profile such as LinkedIn or The Org, each returned item must include currentCompany exactly as shown in the profile. ',
    'If the source is an official page on the target company website, you may include a person even when currentCompany is empty, but only when the page clearly shows they belong to the target company team. ',
    'If company ownership cannot be confirmed from the source, exclude the person. ',
    'Do not infer company ownership from the email domain. ',
    'Use empty strings for unknown email/phone/linkedIn/currentCompany fields.',
  ].join('');

  const user =
    `Target company names: ${targetNamesText}\n` +
    (targetDomainText ? `Target company domain: ${targetDomainText}\n` : '') +
    'Results:\n' +
    JSON.stringify(results);

  let parsedItems: ContactCandidate[] = [];
  try {
    const parsed = await chatJsonSchema<{ contacts: ContactCandidate[] }>({
      system,
      user,
      schema: CONTACT_EXTRACT_SCHEMA,
      temperature: 0.1,
      timeout: CONTACT_EXTRACTION_TIMEOUT_MS,
      maxTokens: 2000,
    });
    parsedItems = (parsed.contacts || []).filter(
      (item): item is ContactCandidate => item != null && typeof item === 'object',
    );
  } catch (exc) {
    logger.warn(
      `outreach contact extraction failed for role ${role}: ${exc instanceof Error ? exc.message : String(exc)}`,
    );
    return [];
  }

  const contacts: ContactCandidate[] = [];
  for (const item of parsedItems) {
    const name = String(item.name || '').trim();
    const title = String(item.title || '').trim();
    const currentCompany =
      String(item.currentCompany || item.company || '').trim() || null;
    if (!name || !title) continue;

    const sourceValue = String(item.source || 'Exa').trim() || 'Exa';
    const sourceResult = findMatchingSearchResult(results, sourceValue);

    if (currentCompany) {
      if (!matchesTargetCompanyText(currentCompany, targetHints)) continue;
    } else if (!isTargetCompanyOfficialSource(sourceResult, opts.targetCompanyDomain)) {
      continue;
    }

    contacts.push({
      name,
      title,
      role,
      currentCompany,
      email: String(item.email || '').trim() || null,
      phone: String(item.phone || '').trim() || null,
      linkedIn: normalizeLinkedInUrl(
        String(item.linkedIn || item.linkedin || '').trim() || null,
      ),
      source: sourceValue,
    });
  }
  return contacts;
}

async function extractContactsFromSearchResults(
  searchResults: ContactCandidate[],
  opts: { targetCompanyNames: string[]; targetCompanyDomain: string | null },
): Promise<ContactCandidate[]> {
  if (!searchResults.length) return [];
  const grouped = new Map<string, ContactCandidate[]>();
  for (const item of searchResults) {
    const role = String(item._role || 'Unknown').trim() || 'Unknown';
    const list = grouped.get(role) || [];
    list.push(item);
    grouped.set(role, list);
  }
  const contacts: ContactCandidate[] = [];
  for (const [role, items] of grouped) {
    contacts.push(...(await extractContactsForRole(items, role, opts)));
  }
  return contacts;
}

function splitPersonName(name: string): [string, string] {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return ['', ''];
  if (parts.length === 1) return [parts[0]!, ''];
  return [parts[0]!, parts.slice(1).join(' ')];
}

async function enrichContactsWithHunter(
  companyWebsite: string | null | undefined,
  contacts: ContactCandidate[],
): Promise<ContactCandidate[]> {
  const apiKey = (process.env.HUNTER_API_KEY || '').trim();
  const domain = normalizeCompanyDomain(companyWebsite);
  if (!apiKey || !domain || !contacts.length) return contacts;

  const enriched: ContactCandidate[] = [];
  let foundEmails = 0;
  for (const item of contacts) {
    const enrichedItem = { ...item };
    const [firstName, lastName] = splitPersonName(String(enrichedItem.name || ''));
    if (enrichedItem.email || !firstName || !lastName) {
      enriched.push(enrichedItem);
      continue;
    }
    const params = new URLSearchParams({
      domain,
      first_name: firstName,
      last_name: lastName,
      api_key: apiKey,
    });
    try {
      const payload = await requestJson(`https://api.hunter.io/v2/email-finder?${params.toString()}`, {
        method: 'GET',
      });
      const data = (payload.data || {}) as ContactCandidate;
      const emailValue = String(data.email || '').trim();
      if (emailValue) {
        enrichedItem.email = emailValue;
        enrichedItem.emailConfidence = data.confidence;
        if (data.position && !enrichedItem.title) {
          enrichedItem.title = String(data.position).trim();
        }
        foundEmails += 1;
      }
    } catch (exc) {
      logger.warn(
        `outreach hunter email-finder failed for ${enrichedItem.name} at ${domain}: ${exc instanceof Error ? exc.message : String(exc)}`,
      );
    }
    enriched.push(enrichedItem);
  }
  logger.log(
    `outreach hunter enrichment completed for ${domain}: ${foundEmails}/${contacts.length} emails found`,
  );
  return enriched;
}

function normalizeContactNameKey(value: unknown): string | null {
  const textValue = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
  return textValue || null;
}

function contactRolePriority(role: unknown, title: unknown): number {
  const textValue = `${role || ''} ${title || ''}`.toLowerCase();
  if (['founder', 'owner'].some((k) => textValue.includes(k))) return 300;
  if (
    [
      'ceo',
      'chief executive',
      'president',
      'managing director',
      'general manager',
      'coo',
      'chief operating officer',
    ].some((k) => textValue.includes(k))
  ) {
    return 200;
  }
  if (
    [
      'business development director',
      'commercial director',
      'sales director',
      'operations director',
      'supply chain director',
    ].some((k) => textValue.includes(k))
  ) {
    return 150;
  }
  if (
    ['procurement manager', 'purchasing manager', 'procurement', 'purchase', 'sourcing'].some((k) =>
      textValue.includes(k),
    )
  ) {
    return 100;
  }
  if (
    [
      'operations manager',
      'supply chain manager',
      'logistics manager',
      'sales manager',
      'business development manager',
      'commercial manager',
    ].some((k) => textValue.includes(k))
  ) {
    return 80;
  }
  return 0;
}

function mergeContactSources(existing: ContactCandidate, incoming: ContactCandidate): void {
  const existingSources = Array.isArray(existing.source) ? existing.source : [existing.source];
  const incomingSources = Array.isArray(incoming.source) ? incoming.source : [incoming.source];
  const merged: string[] = [];
  for (const source of [...existingSources, ...incomingSources]) {
    if (typeof source === 'string' && source.trim() && !merged.includes(source)) merged.push(source);
  }
  if (merged.length) existing.source = merged;
}

function preferContact(existing: ContactCandidate, incoming: ContactCandidate): ContactCandidate {
  const existingPriority = contactRolePriority(existing.role, existing.title);
  const incomingPriority = contactRolePriority(incoming.role, incoming.title);
  let preferred: ContactCandidate;
  let fallback: ContactCandidate;
  if (incomingPriority > existingPriority) {
    preferred = { ...incoming };
    fallback = existing;
  } else {
    preferred = { ...existing };
    fallback = incoming;
  }
  for (const field of ['email', 'phone', 'linkedIn', 'emailConfidence'] as const) {
    if (!preferred[field] && fallback[field]) preferred[field] = fallback[field];
  }
  mergeContactSources(preferred, fallback);
  return preferred;
}

function dedupeContactCandidates(contacts: ContactCandidate[]): ContactCandidate[] {
  const keyed = new Map<string, ContactCandidate>();
  for (const item of contacts) {
    const dedupeKey = normalizeContactNameKey(item.name);
    if (!dedupeKey) continue;
    const existing = keyed.get(dedupeKey);
    if (!existing) {
      const merged = { ...item };
      if (merged.source && !Array.isArray(merged.source)) merged.source = [merged.source];
      keyed.set(dedupeKey, merged);
      continue;
    }
    keyed.set(dedupeKey, preferContact(existing, item));
  }
  return [...keyed.values()].sort((a, b) => {
    const pri = contactRolePriority(b.role, b.title) - contactRolePriority(a.role, a.title);
    if (pri !== 0) return pri;
    return String(a.name || '')
      .toLowerCase()
      .localeCompare(String(b.name || '').toLowerCase());
  });
}

function inferDepartment(role: unknown, title: unknown): string | null {
  const textValue = `${role || ''} ${title || ''}`.toLowerCase();
  if (!textValue.trim()) return null;
  if (['procurement', 'purchase', 'sourcing', 'supply chain'].some((k) => textValue.includes(k))) {
    return 'Procurement';
  }
  if (
    ['owner', 'founder', 'ceo', 'chief', 'president', 'managing director', 'general manager'].some((k) =>
      textValue.includes(k),
    )
  ) {
    return 'Executive';
  }
  if (['operations', 'logistics'].some((k) => textValue.includes(k))) return 'Operations';
  if (['business development', 'commercial'].some((k) => textValue.includes(k))) {
    return 'Business Development';
  }
  if (textValue.includes('sales')) return 'Sales';
  if (textValue.includes('marketing')) return 'Marketing';
  return null;
}

function inferSeniority(role: unknown, title: unknown): string | null {
  const textValue = `${role || ''} ${title || ''}`.toLowerCase();
  if (!textValue.trim()) return null;
  if (
    [
      'owner',
      'founder',
      'ceo',
      'chief',
      'president',
      'managing director',
      'general manager',
      'coo',
    ].some((k) => textValue.includes(k))
  ) {
    return 'C-Level';
  }
  if (['director', 'head', 'vp', 'vice president'].some((k) => textValue.includes(k))) return 'Director';
  if (textValue.includes('manager')) return 'Manager';
  return null;
}

function serializeDecisionMaker(contact: ContactCandidate): ContactCandidate {
  const out: ContactCandidate = {
    name: contact.name,
    title: contact.title || contact.role,
    role: contact.role,
    email: contact.email,
    phone: contact.phone,
    linkedIn: contact.linkedIn,
    source: contact.source,
  };
  if (contact.emailConfidence != null) out.emailConfidence = contact.emailConfidence;
  return out;
}

function upsertGeneratedContacts(opts: {
  company: CompanyRow;
  sourceCandidateId: string | null;
  contacts: ContactCandidate[];
  overwriteExisting: boolean;
}): { createdCount: number; updatedCount: number } {
  const existingContacts = repo.listProspectContacts(opts.company.id);
  let existingByName = new Map<string, (typeof existingContacts)[number]>();
  if (opts.overwriteExisting) {
    for (const existing of existingContacts) {
      repo.softDeleteProspectContact(existing.id);
    }
  } else {
    for (const item of existingContacts) {
      const key = normalizeContactNameKey(item.name);
      if (key) existingByName.set(key, item);
    }
  }

  let createdCount = 0;
  let updatedCount = 0;

  for (const item of opts.contacts) {
    const nameKey = normalizeContactNameKey(item.name);
    const existing = nameKey ? existingByName.get(nameKey) : undefined;
    const noteSources = Array.isArray(item.source) ? item.source : [item.source];
    const cleanSources = noteSources.filter(
      (source): source is string => typeof source === 'string' && Boolean(source.trim()),
    );
    const noteParts = ['Generated via Exa + Tavily -> DashScope contact pipeline'];
    if (cleanSources.length) noteParts.push(`Sources: ${cleanSources.join(', ')}`);
    if (item.emailConfidence != null) noteParts.push(`Hunter confidence: ${item.emailConfidence}%`);
    const notes = noteParts.join(' | ');

    const payload = {
      companyId: opts.company.id,
      name: String(item.name || ''),
      email: (item.email as string) || null,
      phone: (item.phone as string) || null,
      role: String(item.title || item.role || '') || null,
      department: inferDepartment(item.role, item.title),
      seniority: inferSeniority(item.role, item.title),
      linkedInUrl: (item.linkedIn as string) || null,
      sourceCandidateId: opts.sourceCandidateId,
      sourceUrl: (item.linkedIn as string) || cleanSources[0] || null,
      notes,
    };

    if (existing) {
      let changed = false;
      const patch: Record<string, unknown> = {};
      const incomingPriority = contactRolePriority(item.role, item.title);
      const existingPriority = contactRolePriority(existing.role, existing.role);
      if (
        incomingPriority > existingPriority &&
        payload.role &&
        payload.role !== existing.role
      ) {
        patch.role = payload.role;
        changed = true;
      }
      for (const key of [
        'email',
        'phone',
        'department',
        'seniority',
        'linkedInUrl',
        'sourceCandidateId',
        'sourceUrl',
        'notes',
      ] as const) {
        const value = payload[key];
        if (key === 'notes') {
          if (value && value !== existing.notes) {
            patch.notes = value;
            changed = true;
          }
          continue;
        }
        const existingValue = existing[key];
        if (value && (incomingPriority > existingPriority || !existingValue)) {
          patch[key] = value;
          changed = true;
        }
      }
      if (changed) {
        repo.updateProspectContact(existing.id, patch);
        updatedCount += 1;
      }
      continue;
    }

    const created = repo.createProspectContact(payload);
    createdCount += 1;
    if (nameKey) existingByName.set(nameKey, created);
  }

  return { createdCount, updatedCount };
}

function persistContactsToCandidate(
  candidate: CandidateRow | null,
  contacts: ContactCandidate[],
  generatedAt: string,
): void {
  if (!candidate) return;
  const payload = parseJson<Record<string, unknown>>(candidate.rawPayload, {});
  const intelligence =
    payload.intelligence && typeof payload.intelligence === 'object' && !Array.isArray(payload.intelligence)
      ? ({ ...(payload.intelligence as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  const contactsPayload =
    intelligence.contacts && typeof intelligence.contacts === 'object' && !Array.isArray(intelligence.contacts)
      ? ({ ...(intelligence.contacts as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  contactsPayload.decisionMakers = contacts.map(serializeDecisionMaker);
  contactsPayload.generatedAt = generatedAt;
  contactsPayload.generatedBy = 'node-outreach-contacts';
  contactsPayload.roles = resolveContactSearchRoles();
  intelligence.contacts = contactsPayload;
  payload.intelligence = intelligence;
  getDb()
    .update(schema.pyRadarCandidates)
    .set({
      rawPayload: toJson(payload),
      lastEnrichedAt: generatedAt,
      updatedAt: nowIso(),
    })
    .where(eq(schema.pyRadarCandidates.id, candidate.id))
    .run();
}

function applyCompanyEnrichment(
  company: CompanyRow,
  candidate: CandidateRow | null,
  contacts: ContactCandidate[],
  generatedAt: string,
): void {
  const patch: Partial<typeof schema.prospectCompany.$inferInsert> = {
    enrichmentStatus: 'completed',
    lastEnrichedAt: generatedAt,
    updatedAt: nowIso(),
  };
  if (candidate) {
    if (!company.website && candidate.website) patch.website = candidate.website;
    if (!company.description && candidate.description) patch.description = candidate.description;
    const phones = parseJson<string[]>(candidate.phones, []);
    const emails = parseJson<string[]>(candidate.emails, []);
    if (!company.phone && phones[0]) patch.phone = String(phones[0]);
    if (!company.email && emails[0]) patch.email = String(emails[0]);
  }
  const firstEmail = contacts.map((c) => String(c.email || '').trim()).find(Boolean);
  const firstPhone = contacts.map((c) => String(c.phone || '').trim()).find(Boolean);
  if (!company.email && !patch.email && firstEmail) patch.email = firstEmail;
  if (!company.phone && !patch.phone && firstPhone) patch.phone = firstPhone;

  getDb().update(schema.prospectCompany).set(patch).where(eq(schema.prospectCompany.id, company.id)).run();
}

async function runProspectContactSearchJob(opts: {
  companyId: string;
  taskId: string;
  overwriteExisting: boolean;
}): Promise<Record<string, unknown>> {
  const company = repo.getProspectCompanyRow(opts.companyId);
  if (!company) throw new Error('prospect company not found');
  const candidate = repo.getSourceCandidate(company);

  const searchNames = resolveContactSearchNames(company, candidate);
  if (!searchNames.length) throw new Error('prospect company name is empty');

  getDb()
    .update(schema.prospectCompany)
    .set({ enrichmentStatus: 'processing', updatedAt: nowIso() })
    .where(eq(schema.prospectCompany.id, opts.companyId))
    .run();

  const generatedAt = nowIso();
  const roles = resolveContactSearchRoles();
  const searchResults: ContactCandidate[] = [];
  const companyDomain = company.website || candidate?.website || null;
  for (const searchName of searchNames) {
    searchResults.push(...(await searchContacts(searchName, roles, companyDomain)));
  }
  const extracted = await extractContactsFromSearchResults(searchResults, {
    targetCompanyNames: searchNames,
    targetCompanyDomain: companyDomain,
  });
  const deduped = dedupeContactCandidates(extracted);
  const finalContacts = await enrichContactsWithHunter(
    company.website || candidate?.website,
    deduped,
  );

  const { createdCount, updatedCount } = upsertGeneratedContacts({
    company,
    sourceCandidateId: candidate ? String(candidate.id) : null,
    contacts: finalContacts,
    overwriteExisting: opts.overwriteExisting,
  });

  persistContactsToCandidate(candidate, finalContacts, generatedAt);
  applyCompanyEnrichment(company, candidate, finalContacts, generatedAt);

  const status = completeJobState(opts.companyId, 'contactSearch', {
    personCount: finalContacts.length,
    createdCount,
    updatedCount,
  });

  logger.log(
    `prospect contact search completed: company_id=${opts.companyId} task_id=${opts.taskId} person_count=${finalContacts.length} created=${createdCount} updated=${updatedCount}`,
  );

  return {
    personCount: finalContacts.length,
    createdCount,
    updatedCount,
    status,
  };
}

export async function executeProspectContactSearchRun(opts: {
  companyId: string;
  taskId: string;
  requestId?: string;
  overwriteExisting?: boolean;
}): Promise<Record<string, unknown>> {
  const companyId = opts.companyId;
  const taskId = opts.taskId;
  const requestId = opts.requestId || taskId;
  const overwriteExisting = Boolean(opts.overwriteExisting);

  const company = repo.getProspectCompanyRow(companyId);
  if (!company) {
    logger.warn(
      `skip orphan prospect contact search task: company_id=${companyId} request_id=${requestId} task_id=${taskId}`,
    );
    return {
      skipped: true,
      reason: 'prospect company not found',
      status: {
        companyId,
        isQueued: false,
        isRunning: false,
        finishedAt: null,
        error: null,
        requestId,
        taskId,
        personCount: null,
        createdCount: null,
        updatedCount: null,
      },
    };
  }

  const currentStatus = readJobState(companyId, 'contactSearch');
  const sameTaskReplayed =
    !currentStatus.isRunning &&
    !currentStatus.isQueued &&
    Boolean(currentStatus.finishedAt) &&
    (currentStatus.taskId === taskId || currentStatus.requestId === requestId);
  const isManualRerun = String(taskId).startsWith('manual-');
  const persistedCompletionReplayed =
    !overwriteExisting && !isManualRerun && company.lastEnrichedAt != null;

  if (sameTaskReplayed || persistedCompletionReplayed) {
    logger.warn(
      `skip replayed prospect contact search task: company_id=${companyId} request_id=${requestId} task_id=${taskId}`,
    );
    if (company.lastEnrichedAt && company.enrichmentStatus !== 'completed') {
      getDb()
        .update(schema.prospectCompany)
        .set({ enrichmentStatus: 'completed', updatedAt: nowIso() })
        .where(eq(schema.prospectCompany.id, companyId))
        .run();
    }
    return {
      skipped: true,
      reason: 'contact search task already completed',
      status: {
        companyId,
        isQueued: false,
        isRunning: false,
        startedAt: currentStatus.startedAt ?? null,
        finishedAt: company.lastEnrichedAt || currentStatus.finishedAt || null,
        error: null,
        requestId: currentStatus.requestId || requestId,
        taskId: currentStatus.taskId || taskId,
        personCount: currentStatus.personCount ?? null,
        createdCount: currentStatus.createdCount ?? null,
        updatedCount: currentStatus.updatedCount ?? null,
      },
    };
  }

  beginJobState(companyId, 'contactSearch', taskId);

  try {
    return await runProspectContactSearchJob({ companyId, taskId, overwriteExisting });
  } catch (exc) {
    try {
      getDb()
        .update(schema.prospectCompany)
        .set({ enrichmentStatus: 'failed', updatedAt: nowIso() })
        .where(eq(schema.prospectCompany.id, companyId))
        .run();
    } catch {
      /* ignore */
    }
    failJobState(companyId, 'contactSearch', exc instanceof Error ? exc.message : String(exc));
    logger.error(
      `prospect contact search failed: company_id=${companyId} request_id=${requestId} task_id=${taskId}`,
      exc instanceof Error ? exc.stack : String(exc),
    );
    throw exc;
  }
}
