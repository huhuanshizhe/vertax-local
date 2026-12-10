import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

function repoRoot(): string {
  const cwd = process.cwd();
  if (existsSync(join(cwd, "portable")) || existsSync(join(cwd, "package-lock.json"))) return cwd;
  return resolve(cwd, "..");
}

export const KB_FIXTURE_DIR = join(repoRoot(), "node-service/test/fixtures/kb");

export function kbFixtureFiles(): string[] {
  if (!existsSync(KB_FIXTURE_DIR)) return [];
  return readdirSync(KB_FIXTURE_DIR)
    .filter((n) => n.startsWith("vertax-demo."))
    .map((n) => join(KB_FIXTURE_DIR, n));
}
