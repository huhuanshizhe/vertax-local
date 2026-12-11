/**
 * Copy ../web-dist → node-service/public for Nest ServeStatic (dev smoke + assemble).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nodeRoot = path.resolve(__dirname, "..");
const webDist = path.resolve(nodeRoot, "..", "web-dist");
const publicDir = path.join(nodeRoot, "public");

const indexHtml = path.join(webDist, "index.html");
if (!fs.existsSync(indexHtml)) {
  console.error("[copy-web-public] missing web-dist/index.html — run pnpm run build:web first");
  process.exit(1);
}

fs.rmSync(publicDir, { recursive: true, force: true });
fs.cpSync(webDist, publicDir, { recursive: true });
console.log(`[copy-web-public] ${webDist} → ${publicDir}`);
