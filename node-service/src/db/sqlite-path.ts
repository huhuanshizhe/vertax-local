import { join } from 'node:path';
import { getDataDir } from '../common/paths.js';

/** SQLite 文件：固定 `<VERTAX_DATA_DIR|/app_root/data>/vertax.db`，不再另开 SQLITE_* 变量。 */
export function resolveSqlitePath(): string {
  return join(getDataDir(), 'vertax.db');
}
