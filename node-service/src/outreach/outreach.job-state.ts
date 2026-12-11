import { nowIso, parseJson, toJson } from '../common/json.js';
import { getDb, schema } from '../db/index.js';
import { eq } from 'drizzle-orm';

type JobStateBucket = Record<string, Record<string, unknown>>;

const NODE_STATE_KEY = '_nodeJobState';

function readArtifacts(companyId: string): Record<string, unknown> {
  const row = getDb().select().from(schema.prospectCompany).where(eq(schema.prospectCompany.id, companyId)).get();
  if (!row) return {};
  return parseJson<Record<string, unknown>>(row.outreachArtifacts, {});
}

function writeArtifacts(companyId: string, artifacts: Record<string, unknown>) {
  getDb()
    .update(schema.prospectCompany)
    .set({ outreachArtifacts: toJson(artifacts), updatedAt: nowIso() })
    .where(eq(schema.prospectCompany.id, companyId))
    .run();
}

function bucket(companyId: string): JobStateBucket {
  const artifacts = readArtifacts(companyId);
  const node = artifacts[NODE_STATE_KEY];
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    return node as JobStateBucket;
  }
  return {};
}

function saveBucket(companyId: string, state: JobStateBucket) {
  const artifacts = readArtifacts(companyId);
  artifacts[NODE_STATE_KEY] = state;
  writeArtifacts(companyId, artifacts);
}

export function readJobState(companyId: string, key: string): Record<string, unknown> {
  const b = bucket(companyId);
  const item = b[key];
  return item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
}

export function writeJobState(companyId: string, key: string, value: Record<string, unknown>) {
  const b = bucket(companyId);
  b[key] = value;
  saveBucket(companyId, b);
}

export function beginJobState(
  companyId: string,
  key: string,
  taskId: string,
): Record<string, unknown> {
  const now = nowIso();
  const status = {
    isRunning: true,
    isQueued: false,
    taskId,
    requestId: taskId,
    queuedAt: now,
    startedAt: now,
    finishedAt: null,
    error: null,
  };
  writeJobState(companyId, key, status);
  return status;
}

export function completeJobState(
  companyId: string,
  key: string,
  patch: Record<string, unknown> = {},
): Record<string, unknown> {
  const prev = readJobState(companyId, key);
  const now = nowIso();
  const status = {
    ...prev,
    ...patch,
    isRunning: false,
    isQueued: false,
    finishedAt: now,
    error: patch.error ?? null,
  };
  writeJobState(companyId, key, status);
  return status;
}

export function failJobState(companyId: string, key: string, error: string): Record<string, unknown> {
  return completeJobState(companyId, key, { error });
}
