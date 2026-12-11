import Database from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

const id = process.argv[2] || '21127849830e4686949f453037aa8c83';
const db = new Database(resolve('../data/vertax.db'), { readonly: true });
const row = db.prepare('SELECT id, storageKey, deletedAt FROM Asset WHERE id=?').get(id);
console.log('row', row);
console.log('env VERTAX_DATA_DIR', JSON.stringify(process.env.VERTAX_DATA_DIR || ''));
console.log('cwd', process.cwd());

function dataRootDir() {
  const configured = (process.env.VERTAX_DATA_DIR || '').trim();
  if (configured) return resolve(configured);
  return resolve(process.cwd(), '..', 'data');
}

const root = dataRootDir();
const filePath = resolve(root, row.storageKey);
const rel = relative(root, filePath);
console.log({ root, filePath, rel, exists: existsSync(filePath), bad: !rel || rel.startsWith('..') || isAbsolute(rel) });
