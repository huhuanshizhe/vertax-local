import Database from 'better-sqlite3';
import { resolve } from 'node:path';

const dbPath = resolve(process.cwd(), '../data/vertax.db');
const db = new Database(dbPath, { readonly: true });
console.log(
  'Asset cols',
  db
    .prepare(`PRAGMA table_info('Asset')`)
    .all()
    .map((c) => c.name)
    .join(','),
);

const cols = db.prepare(`PRAGMA table_info('GeneratedContent')`).all().map((c) => c.name);
console.log('GeneratedContent cols', cols);
const rows = db
  .prepare(
    `SELECT id, substr(imageUrl,1,200) AS img, substr(videoUrl,1,120) AS vid
     FROM GeneratedContent
     ORDER BY updatedAt DESC LIMIT 8`,
  )
  .all();
console.log('GeneratedContent', JSON.stringify(rows, null, 2));

const assets = db
  .prepare(
    `SELECT id, storageKey, substr(originalName,1,60) AS name, mimeType
     FROM Asset LIMIT 8`,
  )
  .all();
console.log('Asset', JSON.stringify(assets, null, 2));

try {
  const media = db
    .prepare(
      `SELECT id, storageKey, substr(originalName,1,60) AS name, mimeType
       FROM MediaResource LIMIT 8`,
    )
    .all();
  console.log('MediaResource', JSON.stringify(media, null, 2));
} catch (e) {
  console.log('MediaResource err', e.message);
}

import { existsSync } from 'node:fs';
const id = '21127849830e4686949f453037aa8c83';
const a = db.prepare('SELECT id, storageKey, originalName, mimeType, deletedAt FROM Asset WHERE id=?').get(id);
console.log('target asset', a);
if (a?.storageKey) {
  const p = resolve(process.cwd(), '../data', a.storageKey);
  console.log('resolved', p, 'exists', existsSync(p));
}
const uploads = db
  .prepare(`SELECT id, storageKey FROM Asset WHERE storageKey LIKE 'upload/%' LIMIT 5`)
  .all();
console.log('upload assets', uploads);
for (const u of uploads) {
  const p = resolve(process.cwd(), '../data', u.storageKey);
  console.log(u.id, existsSync(p) ? 'OK' : 'MISSING', p);
}
