/**
 * Assemble runtime next to Tauri's default release output:
 *
 * src-tauri/target/release/
 *   vertax.exe                 ← from `tauri build`
 *   resources/                 ← VERTAX_APP_ROOT（data/logs/workspace 均相对此根）
 *     data/                    ← VERTAX_DATA_DIR（vertax.db、upload/…）运行时创建
 *     logs/                    ← VERTAX_LOG_DIR
 *     portable/                ← Redis (queue broker)
 *     workspace/skills/        ← 仅 skills（不拷贝 workspace 下其它内容）
 *     app/                     ← Nest API + SPA
 *       node-service/dist + drizzle + public/ (web-dist) + prod node_modules
 *       web-dist/              ← legacy path reference
 *     resources/               ← splash/shutdown
 *
 * Nest: tsc → dist/ + `pnpm deploy --prod` 直接打到 resources/app/node-service
 *（勿再 robocopy/fs.cpSync 二次拷贝：pnpm 符号链接会被拷成指向 build/ 的绝对链接）。
 *
 * Prereq: `pnpm run build:web`, `pnpm run build:node` (tsc + copy public).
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

function copyTree(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, force: true, dereference: true });
}

function robocopy(src, dest, extraArgs = []) {
  fs.mkdirSync(dest, { recursive: true });
  const result = spawnSync(
    "robocopy",
    [src, dest, "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/nc", "/ns", "/np", "/R:1", "/W:1", ...extraArgs],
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
mustExist(path.join(nodeService, "drizzle", "meta", "_journal.json"), "node-service/drizzle");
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

const workspaceSkillsSrc = path.join(root, "workspace", "skills");
if (fs.existsSync(workspaceSkillsSrc)) {
  console.log("[assemble] resources/workspace/skills (only)");
  robocopy(workspaceSkillsSrc, path.join(resourcesDir, "workspace", "skills"));
} else {
  console.warn("[assemble] WARNING: workspace/skills/ missing, skipped");
}

// Deploy Nest prod package in-place (keeps pnpm links self-contained under destination).
const nodeApp = path.join(appDir, "node-service");
console.log("[assemble] pnpm deploy --prod → resources/app/node-service");
const deploy = spawnSync(
  "pnpm",
  ["--filter", "vertax-node-service", "deploy", "--prod", "--legacy", nodeApp],
  { cwd: root, stdio: "inherit", shell: true },
);
if ((deploy.status ?? 1) !== 0) {
  throw new Error(`[assemble] pnpm deploy failed (${deploy.status})`);
}
mustExist(
  path.join(nodeApp, "node_modules", "reflect-metadata"),
  "deployed reflect-metadata (prod node_modules)",
);
mustExist(path.join(nodeApp, "node_modules", "ioredis"), "deployed ioredis");
// agent/rag-subagent、tools 直接 import zod；漏声明会导致生产 ERR_MODULE_NOT_FOUND
mustExist(path.join(nodeApp, "node_modules", "zod"), "deployed zod");
mustExist(path.join(nodeApp, "dist", "main.js"), "deployed dist/main.js");
mustExist(path.join(nodeApp, "dist", "worker.js"), "deployed dist/worker.js");
mustExist(path.join(nodeApp, "drizzle", "meta", "_journal.json"), "deployed drizzle");

// Strip non-runtime dirs from deploy output
for (const name of ["src", "test", "scripts", "data", "dist-bundle"]) {
  const p = path.join(nodeApp, name);
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}

// SPA for Nest ServeStatic (always prefer fresh web-dist over deploy copy)
console.log("[assemble] resources/app/node-service/public (web-dist)");
if (fs.existsSync(path.join(nodeApp, "public"))) {
  fs.rmSync(path.join(nodeApp, "public"), { recursive: true, force: true });
}
copyTree(webDist, path.join(nodeApp, "public"));

console.log("[assemble] resources/app/web-dist (legacy path)");
copyTree(webDist, path.join(appDir, "web-dist"));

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
  [
    "resources/app/node-service/node_modules/reflect-metadata",
    path.join(appDir, "node-service", "node_modules", "reflect-metadata"),
  ],
  [
    "resources/app/node-service/node_modules/ioredis",
    path.join(appDir, "node-service", "node_modules", "ioredis"),
  ],
  [
    "resources/app/node-service/drizzle/meta/_journal.json",
    path.join(appDir, "node-service", "drizzle", "meta", "_journal.json"),
  ],
  ["resources/app/node-service/public/index.html", path.join(appDir, "node-service", "public", "index.html")],
];

for (const [label, p] of checks) {
  if (!fs.existsSync(p)) {
    throw new Error(`[assemble] incomplete package, missing ${label}`);
  }
}

// Guard: top-level deps must not be absolute symlinks escaping the package (broken green pack).
for (const name of ["bullmq", "ioredis", "better-sqlite3", "@nestjs/core"]) {
  const link = path.join(nodeApp, "node_modules", name);
  if (!fs.existsSync(link)) continue;
  const st = fs.lstatSync(link);
  if (st.isSymbolicLink()) {
    const target = fs.readlinkSync(link);
    const abs = path.isAbsolute(target) ? target : path.resolve(path.dirname(link), target);
    if (!abs.startsWith(nodeApp)) {
      throw new Error(
        `[assemble] ${name} symlink escapes package (points to ${abs}). Deploy must be in-place.`,
      );
    }
  }
}

console.log("");
console.log("[assemble] Package layout:");
console.log(`  ${outDir}\\vertax.exe`);
console.log(`  ${outDir}\\resources\\portable\\`);
console.log(`  ${outDir}\\resources\\workspace\\skills\\`);
console.log(`  ${outDir}\\resources\\app\\node-service\\  (tsc dist + pnpm deploy node_modules)`);
console.log("Env is embedded in vertax.exe at build time — no .env.local needed in the green pack.");
