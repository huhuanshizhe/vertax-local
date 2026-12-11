import { config } from 'dotenv';
import { defineConfig } from 'drizzle-kit';
import { join } from 'node:path';

config({ path: '../.env.local' });
config({ path: '../.env' });
config({ path: '.env' });

const dataDir = (process.env.VERTAX_DATA_DIR || '').trim() || join('..', 'data');

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: {
    url: join(dataDir, 'vertax.db'),
  },
});
