import { randomUUID } from 'node:crypto';

/**
 * Primary entity id — match Python `str(uuid.uuid4())` (dashed UUID).
 * Migrated PG rows and SQLAlchemy UUID columns use this form.
 */
export function newId32(): string {
  return randomUUID();
}

/** Token / lock ids where dashless hex is fine (Python often uses uuid4().hex). */
export function newIdHex(): string {
  return randomUUID().replace(/-/g, '');
}

const UUID32 = /^[0-9a-f]{32}$/i;
const UUID36 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Canonical 32-hex form (lowercase, no hyphens), or null if not a UUID. */
export function normalizeCandidateId(candidateId: string): string | null {
  const trimmed = candidateId.trim();
  if (!trimmed) return null;
  if (UUID32.test(trimmed)) return trimmed.toLowerCase();
  if (UUID36.test(trimmed)) return trimmed.replace(/-/g, '').toLowerCase();
  return null;
}

/** Hyphenated UUID form for a 32-hex id (Python / PG canonical). */
export function toUuid36(id32: string): string {
  const h = id32.toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Lookup keys for candidate / prospect ids.
 * Prefer dashed form first (Python/PG); also try Nest legacy 32-hex.
 */
export function candidateIdLookupKeys(candidateId: string): string[] {
  const id32 = normalizeCandidateId(candidateId);
  if (!id32) {
    const raw = candidateId.trim();
    return raw ? [raw] : [];
  }
  const id36 = toUuid36(id32);
  return id32 === id36 ? [id32] : [id36, id32];
}
