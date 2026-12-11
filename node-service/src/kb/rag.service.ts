import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { getSqlite } from '../db/index.js';
import { getSqliteVecExt } from '../common/paths.js';
import { parseJson, toJson } from '../common/json.js';
import { embedQuery, embedTexts } from '../agent/llm.js';

export type RagHit = {
  rowid: number;
  text: string;
  score: number;
  metadata: Record<string, unknown>;
};

const TABLE = 'kb_embeddings';
const FTS_TABLE = 'kb_embeddings_fts';
const VEC_TABLE = 'kb_embeddings_vec';
const EMBEDDING_DIMS = 1024;
const RRF_K = 60;

function float32ToBuffer(vec: number[]): Buffer {
  const arr = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) arr[i] = Number(vec[i]) || 0;
  return Buffer.from(arr.buffer);
}

function bufferToFloat32(buf: Buffer | null | undefined): number[] | null {
  if (!buf || !Buffer.isBuffer(buf) || buf.byteLength < 4) return null;
  const arr = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
  return Array.from(arr);
}

function cosine(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na <= 0 || nb <= 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

@Injectable()
export class RagService implements OnModuleInit {
  private readonly logger = new Logger(RagService.name);
  private vecAvailable: boolean | null = null;

  onModuleInit() {
    this.ensureSchema();
  }

  ensureSchema(): void {
    const sqlite = getSqlite();
    try {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS ${TABLE} (
          rowid INTEGER PRIMARY KEY AUTOINCREMENT,
          text TEXT,
          metadata BLOB,
          text_embedding BLOB
        );
      `);
      // 历史版本曾用触发器自动把 text_embedding 写入 vec0 表（列名 text_embedding），
      // 现改为 upsertChunk 手动写 embedding 列；旧库残留的触发器会导致 INSERT 时报
      // "table kb_embeddings_vec has no column named text_embedding"，启动时清理。
      sqlite.exec('DROP TRIGGER IF EXISTS kb_embeddings_embed_text');
      sqlite.exec(
        `CREATE VIRTUAL TABLE IF NOT EXISTS ${FTS_TABLE} USING fts5(content, tokenize='trigram');`,
      );
    } catch (err) {
      this.logger.warn(`RAG schema ensure failed: ${String(err)}`);
    }

    try {
      let ext = (process.env.SQLITE_VEC_EXTENSION || process.env.SQLITE_VEC_PATH || '').trim();
      if (!ext || !existsSync(ext)) ext = getSqliteVecExt();
      if (existsSync(ext)) {
        sqlite.loadExtension(ext);
        sqlite.exec(
          `CREATE VIRTUAL TABLE IF NOT EXISTS ${VEC_TABLE} USING vec0(embedding float[${EMBEDDING_DIMS}]);`,
        );
        this.vecAvailable = true;
        this.logger.log('sqlite-vec loaded');
      }
    } catch (err) {
      this.vecAvailable = false;
      this.logger.debug(`sqlite-vec unavailable: ${String(err)}`);
    }
  }

  private checkVec(): boolean {
    if (this.vecAvailable != null) return this.vecAvailable;
    try {
      const row = getSqlite()
        .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`)
        .get(VEC_TABLE) as { name?: string } | undefined;
      this.vecAvailable = Boolean(row?.name);
    } catch {
      this.vecAvailable = false;
    }
    return this.vecAvailable;
  }

  /** FTS + embedding hybrid (RRF). Vector via sqlite-vec when loaded, else in-process cosine. */
  async search(query: string, limit = 10): Promise<RagHit[]> {
    const q = query.trim();
    if (!q) return [];

    const ftsHits = this.searchFts(q, limit);
    let vecHits: RagHit[] = [];
    try {
      vecHits = await this.searchVec(q, Math.max(limit, 10));
    } catch (err) {
      this.logger.warn(`向量检索不可用，已降级为关键词检索: ${String(err)}`);
    }
    if (!vecHits.length) return ftsHits;
    if (!ftsHits.length) return vecHits.slice(0, limit);
    return this.rrfMerge(ftsHits, vecHits, limit);
  }

  async retrieveContext(query: string, limit = 8): Promise<string> {
    const hits = await this.search(query, limit);
    if (!hits.length) return '';
    return hits
      .map((h, i) => `Source: ${JSON.stringify(h.metadata)}\nContent: ${h.text.slice(0, 1200)}`)
      .map((line, i) => `[${i + 1}] ${line}`)
      .join('\n\n');
  }

  deleteByDocumentId(documentId: string): void {
    const sqlite = getSqlite();
    try {
      const rows = sqlite
        .prepare(`SELECT rowid, metadata FROM ${TABLE} WHERE metadata LIKE ?`)
        .all(`%"document_id":"${documentId}"%`) as { rowid: number; metadata: Buffer | string }[];
      for (const row of rows) {
        sqlite.prepare(`DELETE FROM ${TABLE} WHERE rowid = ?`).run(row.rowid);
        try {
          sqlite.prepare(`DELETE FROM ${FTS_TABLE} WHERE rowid = ?`).run(row.rowid);
        } catch {
          /* fts optional */
        }
        if (this.checkVec()) {
          try {
            sqlite.prepare(`DELETE FROM ${VEC_TABLE} WHERE rowid = ?`).run(BigInt(row.rowid));
          } catch {
            /* ignore */
          }
        }
      }
    } catch (err) {
      this.logger.warn(`清理向量索引失败: ${String(err)}`);
    }
  }

  async upsertChunk(rowid: number | null, text: string, metadata: Record<string, unknown>): Promise<number> {
    const sqlite = getSqlite();
    const metaBlob = Buffer.from(toJson(metadata), 'utf8');
    let id = rowid ?? 0;
    if (rowid == null) {
      const info = sqlite.prepare(`INSERT INTO ${TABLE} (text, metadata) VALUES (?, ?)`).run(text, metaBlob);
      id = Number(info.lastInsertRowid);
    } else {
      sqlite.prepare(`UPDATE ${TABLE} SET text = ?, metadata = ? WHERE rowid = ?`).run(text, metaBlob, rowid);
      id = rowid;
    }
    this.syncFts(id, text);

    try {
      const [vec] = await embedTexts([text]);
      if (vec?.length) {
        const blob = float32ToBuffer(vec);
        sqlite.prepare(`UPDATE ${TABLE} SET text_embedding = ? WHERE rowid = ?`).run(blob, id);
        if (this.checkVec()) {
          try {
            sqlite.prepare(`DELETE FROM ${VEC_TABLE} WHERE rowid = ?`).run(BigInt(id));
          } catch {
            /* ignore */
          }
          try {
            // sqlite-vec typically accepts float32 blob via MATCH insert APIs; keep best-effort.
            sqlite
              .prepare(`INSERT INTO ${VEC_TABLE}(rowid, embedding) VALUES (?, ?)`)
              .run(BigInt(id), blob);
          } catch (err) {
            this.logger.debug(`vec insert skipped: ${String(err)}`);
          }
        }
      }
    } catch (err) {
      this.logger.warn(`embedding upsert failed rowid=${id}: ${String(err)}`);
    }
    return id;
  }

  private syncFts(rowid: number, text: string): void {
    try {
      const sqlite = getSqlite();
      sqlite
        .prepare(
          `INSERT INTO ${FTS_TABLE}(rowid, content) VALUES(?, ?) ON CONFLICT(rowid) DO UPDATE SET content=excluded.content`,
        )
        .run(rowid, text);
    } catch {
      try {
        getSqlite().prepare(`INSERT INTO ${FTS_TABLE}(rowid, content) VALUES(?, ?)`).run(rowid, text);
      } catch {
        /* ignore */
      }
    }
  }

  private searchFts(query: string, limit: number): RagHit[] {
    if (query.replace(/\s/g, '').length < 3) {
      try {
        const rows = getSqlite()
          .prepare(
            `SELECT rowid, text, metadata FROM ${TABLE} WHERE text LIKE ? ORDER BY rowid DESC LIMIT ?`,
          )
          .all(`%${query}%`, limit) as { rowid: number; text: string; metadata: Buffer | string }[];
        return rows.map((r, i) => ({
          rowid: r.rowid,
          text: r.text,
          score: 1 / (i + 1),
          metadata: this.readMeta(r.metadata),
        }));
      } catch {
        return [];
      }
    }
    try {
      const sqlite = getSqlite();
      const rows = sqlite
        .prepare(
          `SELECT e.rowid, e.text, e.metadata, bm25(${FTS_TABLE}) AS rank
           FROM ${FTS_TABLE} f
           JOIN ${TABLE} e ON e.rowid = f.rowid
           WHERE ${FTS_TABLE} MATCH ?
           ORDER BY rank
           LIMIT ?`,
        )
        .all(query, limit) as { rowid: number; text: string; metadata: Buffer | string; rank: number }[];
      return rows.map((r, i) => ({
        rowid: r.rowid,
        text: r.text,
        score: 1 / (i + 1),
        metadata: this.readMeta(r.metadata),
      }));
    } catch {
      return [];
    }
  }

  private async searchVec(query: string, limit: number): Promise<RagHit[]> {
    const qvec = await embedQuery(query);
    if (!qvec.length) return [];

    if (this.checkVec()) {
      try {
        const blob = float32ToBuffer(qvec);
        const rows = getSqlite()
          .prepare(
            `SELECT e.rowid, e.text, e.metadata, v.distance AS distance
             FROM ${VEC_TABLE} v
             JOIN ${TABLE} e ON e.rowid = v.rowid
             WHERE v.embedding MATCH ?
             ORDER BY distance
             LIMIT ?`,
          )
          .all(blob, limit) as {
          rowid: number;
          text: string;
          metadata: Buffer | string;
          distance: number;
        }[];
        if (rows.length) {
          return rows.map((r, i) => ({
            rowid: r.rowid,
            text: r.text,
            score: 1 / (i + 1 + (Number(r.distance) || 0)),
            metadata: this.readMeta(r.metadata),
          }));
        }
      } catch (err) {
        this.logger.debug(`sqlite-vec query failed, fallback cosine: ${String(err)}`);
      }
    }

    // In-process cosine over stored Float32 blobs (desktop-scale DB).
    const rows = getSqlite()
      .prepare(
        `SELECT rowid, text, metadata, text_embedding FROM ${TABLE}
         WHERE text_embedding IS NOT NULL
         ORDER BY rowid DESC LIMIT 400`,
      )
      .all() as {
      rowid: number;
      text: string;
      metadata: Buffer | string;
      text_embedding: Buffer;
    }[];

    return rows
      .map((r) => {
        const vec = bufferToFloat32(r.text_embedding);
        const score = vec ? cosine(qvec, vec) : 0;
        return {
          rowid: r.rowid,
          text: r.text,
          score,
          metadata: this.readMeta(r.metadata),
        };
      })
      .filter((h) => h.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  private rrfMerge(a: RagHit[], b: RagHit[], limit: number, k = RRF_K): RagHit[] {
    const scores = new Map<number, { hit: RagHit; score: number }>();
    for (const list of [a, b]) {
      list.forEach((hit, rank) => {
        const add = 1 / (k + rank + 1);
        const prev = scores.get(hit.rowid);
        if (prev) prev.score += add;
        else scores.set(hit.rowid, { hit, score: add });
      });
    }
    return [...scores.values()]
      .sort((x, y) => y.score - x.score)
      .slice(0, limit)
      .map((x) => ({ ...x.hit, score: x.score }));
  }

  private readMeta(raw: Buffer | string): Record<string, unknown> {
    if (Buffer.isBuffer(raw)) return parseJson(raw.toString('utf8'), {});
    return parseJson(raw, {});
  }
}
