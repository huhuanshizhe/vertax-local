/**
 * Assemble runtime next to Tauri's default release output:
 *
 * src-tauri/target/release/
 *   vertax.exe                 ← from `tauri build`
 *   resources/                 ← VERTAX_APP_ROOT（data/logs/workspace 均相对此根）
 *     data/                    ← VERTAX_DATA_DIR（vertax.db、upload/…）运行时创建
 *     logs/                    ← VERTAX_LOG_DIR
 *     portable/                ← Redis (queue broker)
 *     workspace/
 *     app/                     ← Nest API + SPA
 *       node-service/dist + drizzle + public/ (web-dist)
 *       web-dist/              ← legacy path reference
 *     resources/               ← splash/shutdown
 *
 * Prereq: `pnpm run build:web`, `pnpm run build:node` (copies web-dist → node-service/public).
 * Env vars are embedded into vertax.exe at build time — do not ship .env.local.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

function mustExist(p, label) {
  if (!fs.existsSync(p)) {
    throw new Error(`[assemble] missing ${label}: ${p}`);
  }
}

function robocopy(src, dest, extraArgs = []) {
  fs.mkdirSync(dest, { recursive: true });
  const result = spawnSync(
    "robocopy",
    [src, dest, "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/nc", "/ns", "/np", ...extraArgs],
    { stdio: "inherit", shell: true },
  );
  const code = result.status ?? 1;
  if (code >= 8) {
    throw new Error(`[assemble] robocopy failed (${code}): ${src} -> ${dest}`);
  }
}

const tauriReleaseCandidates = [
  process.env.CARGO_TARGET_DIR
    ? path.join(process.env.CARGO_TARGET_DIR, "release")
    : null,
  path.join(root, "src-tauri", "target", "release"),
].filter(Boolean);

function findTauriReleaseDir() {
  for (const dir of tauriReleaseCandidates) {
    if (fs.existsSync(path.join(dir, "vertax.exe"))) {
      return dir;
    }
  }
  return tauriReleaseCandidates[tauriReleaseCandidates.length - 1];
}

const outDir = findTauriReleaseDir();
const exeSrc = path.join(outDir, "vertax.exe");
const webDist = path.join(root, "web-dist");
const nodeService = path.join(root, "node-service");
const resourcesDir = path.join(outDir, "resources");
const appDir = path.join(resourcesDir, "app");

console.log(`[assemble] output (Tauri default): ${outDir}`);
mustExist(exeSrc, "vertax.exe (run tauri build first)");
mustExist(path.join(nodeService, "dist", "main.js"), "node-service/dist/main.js (run pnpm build:node)");
mustExist(path.join(nodeService, "dist", "worker.js"), "node-service/dist/worker.js");
mustExist(path.join(webDist, "index.html"), "web-dist/index.html (run build:web)");
mustExist(path.join(root, "portable"), "portable/");
mustExist(path.join(root, "portable", "node", "node.exe"), "portable/node/node.exe");
mustExist(path.join(root, "portable", "redis", "redis-server.exe"), "portable/redis/redis-server.exe");
mustExist(
  path.join(root, "portable", "ffmpeg", "bin", "ffmpeg.exe"),
  "portable/ffmpeg/bin/ffmpeg.exe",
);

// Refresh runtime folders only (keep vertax.exe / build artifacts)
for (const name of ["portable", "workspace", "app", "resources"]) {
  const p = path.join(resourcesDir, name);
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}
fs.mkdirSync(appDir, { recursive: true });

console.log("[assemble] resources/portable");
robocopy(path.join(root, "portable"), path.join(resourcesDir, "portable"));

if (fs.existsSync(path.join(root, "workspace"))) {
  console.log("[assemble] resources/workspace");
  robocopy(path.join(root, "workspace"), path.join(resourcesDir, "workspace"));
} else {
  console.warn("[assemble] WARNING: workspace/ missing, skipped");
}

console.log("[assemble] resources/app/node-service");
const nodeApp = path.join(appDir, "node-service");
robocopy(path.join(nodeService, "dist"), path.join(nodeApp, "dist"));
robocopy(path.join(nodeService, "drizzle"), path.join(nodeApp, "drizzle"));
if (fs.existsSync(path.join(nodeService, "package.json"))) {
  fs.mkdirSync(nodeApp, { recursive: true });
  fs.copyFileSync(path.join(nodeService, "package.json"), path.join(nodeApp, "package.json"));
}
// SPA for Nest ServeStatic
console.log("[assemble] resources/app/node-service/public (web-dist)");
robocopy(webDist, path.join(nodeApp, "public"));

console.log("[assemble] resources/app/web-dist (legacy path)");
robocopy(webDist, path.join(appDir, "web-dist"));

const splashSrc = path.join(root, "src-tauri", "resources");
if (fs.existsSync(splashSrc)) {
  console.log("[assemble] resources/resources (splash/shutdown)");
  robocopy(splashSrc, path.join(resourcesDir, "resources"));
}

const checks = [
  ["vertax.exe", path.join(outDir, "vertax.exe")],
  ["resources/portable/redis/redis-server.exe", path.join(resourcesDir, "portable", "redis", "redis-server.exe")],
  ["resources/portable/node/node.exe", path.join(resourcesDir, "portable", "node", "node.exe")],
  ["resources/app/node-service/dist/main.js", path.join(appDir, "node-service", "dist", "main.js")],
  ["resources/app/node-service/dist/worker.js", path.join(appDir, "node-service", "dist", "worker.js")],
  ["resources/app/node-service/public/index.html", path.join(appDir, "node-service", "public", "index.html")],
];

for (const [label, p] of checks) {
  if (!fs.existsSync(p)) {
    throw new Error(`[assemble] incomplete package, missing ${label}`);
  }
}

console.log("");
console.log("[assemble] Package layout:");
console.log(`  ${outDir}\\vertax.exe`);
console.log(`  ${outDir}\\resources\\portable\\`);
console.log(`  ${outDir}\\resources\\workspace\\`);
console.log(`  ${outDir}\\resources\\app\\node-service\\`);
console.log("Env is embedded in vertax.exe at build time — no .env.local needed in the green pack.");
