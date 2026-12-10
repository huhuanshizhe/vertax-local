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
 * Nest: tsc → dist/，再把后端 prod 依赖在目标目录直接 `npm install --omit=dev`
 * 装成扁平实体 node_modules（npm workspaces，无符号链接，可随绿色包压缩分发）。
 *
 * Prereq: `npm run build:web`, `npm run build:node` (tsc + copy public).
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
mustExist(path.join(nodeService, "dist", "main.js"), "node-service/dist/main.js (run build:node)");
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
mustExist(
  path.join(root, "portable", "lib", "sqlite-vec", "vec0.dll"),
  "portable/lib/sqlite-vec/vec0.dll",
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

// ── Deploy Nest prod package: flat entity node_modules in the target dir ──
const nodeApp = path.join(appDir, "node-service");
fs.mkdirSync(nodeApp, { recursive: true });

console.log("[assemble] copy node-service runtime artifacts → app/node-service");
for (const dir of ["dist", "drizzle"]) {
  copyTree(path.join(nodeService, dir), path.join(nodeApp, dir));
}
fs.copyFileSync(
  path.join(nodeService, "package.json"),
  path.join(nodeApp, "package.json"),
);

console.log("[assemble] npm install --omit=dev → app/node-service/node_modules");
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const install = spawnSync(
  npmCmd,
  ["install", "--omit=dev", "--no-audit", "--no-fund", "--no-package-lock"],
  { cwd: nodeApp, stdio: "inherit", shell: true },
);
if ((install.status ?? 1) !== 0) {
  throw new Error(`[assemble] prod npm install failed (${install.status})`);
}

// 关键 prod 实体必须就位（漏声明会导致生产 ERR_MODULE_NOT_FOUND）
mustExist(path.join(nodeApp, "node_modules", "reflect-metadata"), "prod reflect-metadata");
mustExist(path.join(nodeApp, "node_modules", "ioredis"), "prod ioredis");
mustExist(path.join(nodeApp, "node_modules", "zod"), "prod zod");
mustExist(path.join(nodeApp, "node_modules", "drizzle-orm"), "prod drizzle-orm");
mustExist(path.join(nodeApp, "node_modules", "better-sqlite3"), "prod better-sqlite3");
mustExist(path.join(nodeApp, "node_modules", "sharp"), "prod sharp");
mustExist(path.join(nodeApp, "node_modules", "bullmq"), "prod bullmq");
mustExist(path.join(nodeApp, "node_modules", "@nestjs/bullmq"), "prod @nestjs/bullmq");
mustExist(path.join(nodeApp, "node_modules", "@woosau/opencli"), "prod @woosau/opencli");
mustExist(path.join(nodeApp, "dist", "main.js"), "prod dist/main.js");
mustExist(path.join(nodeApp, "dist", "worker.js"), "prod dist/worker.js");
mustExist(path.join(nodeApp, "drizzle", "meta", "_journal.json"), "prod drizzle");

// Strip non-runtime dirs from the deploy output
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
    "resources/app/node-service/node_modules/drizzle-orm",
    path.join(appDir, "node-service", "node_modules", "drizzle-orm"),
  ],
  [
    "resources/app/node-service/node_modules/better-sqlite3",
    path.join(appDir, "node-service", "node_modules", "better-sqlite3"),
  ],
  [
    "resources/app/node-service/node_modules/sharp",
    path.join(appDir, "node-service", "node_modules", "sharp"),
  ],
  [
    "resources/app/node-service/node_modules/@nestjs/bullmq",
    path.join(appDir, "node-service", "node_modules", "@nestjs/bullmq"),
  ],
  [
    "resources/app/node-service/node_modules/@woosau/opencli",
    path.join(appDir, "node-service", "node_modules", "@woosau/opencli"),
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

console.log("");
console.log("[assemble] Package layout:");
console.log(`  ${outDir}\\vertax.exe`);
console.log(`  ${outDir}\\resources\\portable\\`);
console.log(`  ${outDir}\\resources\\workspace\\skills\\`);
console.log(`  ${outDir}\\resources\\app\\node-service\\  (tsc dist + prod flat node_modules)`);
console.log("Env is embedded in vertax.exe at build time — no .env.local needed in the green pack.");
