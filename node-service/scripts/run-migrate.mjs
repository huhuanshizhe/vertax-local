import { config } from 'dotenv';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../.env.local') });
config({ path: resolve(__dirname, '../../.env') });
config({ path: resolve(__dirname, '../.env') });

// Compile-free migrate via tsx
const require = createRequire(import.meta.url);
// Use dynamic import of compiled or ts path
const { runMigrations } = await import('../src/db/migrate.ts');
const { resolveSqlitePath } = await import('../src/db/sqlite-path.ts');
runMigrations(resolveSqlitePath());
console.log('migrate ok', resolveSqlitePath());
