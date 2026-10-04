# Vertax Local (Tauri)

Windows 本地获客客户端。壳层为 **Tauri 2（Rust）**，UI 为 React/Vite，业务后端为内嵌 NestJS + SQLite + Redis + BullMQ。

## 架构

```
Tauri (Rust)
  ├─ BackendManager → Redis :6380 / Nest :18900(dev) 或 :3375(prod) / BullMQ worker
  ├─ 生产 UI+API 同源 → Nest ServeStatic @ :3375
  ├─ Deep Link vertax:// + IPC commands
  └─ window.vertaxDesktop（前端兼容桥）
         ↓
Dev:  Vite (:3375) ──HTTP──→ Nest (:18900)
Prod: Nest (:3375) SPA + /api 同源
```

## 开发

前置：Node 20+、pnpm 9+、Rust（rustc/cargo）、Windows。

```bat
:: 可选：从旧 Electron 项目复制 .env.local
copy ..\vertax-local\.env.local .env.local

pnpm install
start-dev.bat
```

- `start-dev.bat`：检查 `node_modules` → `stop.bat --no-pause` → 后台 `scripts/wait-and-start.mjs`（等 Vite 后 `tauri dev`）→ 前台 `vite`
- 等价于原 Electron 版 `start-dev.bat`，仅桌面壳从 Electron 换成 Tauri

- Vite 开发服：`http://127.0.0.1:3375`
- Nest API：`http://127.0.0.1:18900/health`（生产同源 `:3375`）

可用环境变量跳过部分服务（调试用）：

- `DESKTOP_DISABLE_REDIS=true`
- `DESKTOP_DISABLE_BACKEND=true`
- `DESKTOP_DISABLE_WORKER=true`

便携 Python（仅 `workspace/skills`）：

```bat
portable\python-init-requirements.bat
```

依赖清单：根目录 `requirements.txt`。

## 打包

```bat
build.bat
```

流程：

0. `build-clean.bat` 清理 `release/`、`web-dist/`、`node-service/dist`
1. 必要时 `pnpm install`
2. 检查 `portable/`
3. `pnpm run build:web`
4. `pnpm run build:node`
5. `pnpm exec tauri build --no-bundle` + `scripts/assemble-release.mjs`

产物（Tauri 默认目录）：

```
src-tauri/target/release/
  vertax.exe
  resources/                 ← VERTAX_APP_ROOT
    portable/                ← redis / node / python / ffmpeg
    workspace/               ← agent skills
    app/node-service/        ← Nest dist + public(web-dist)
```

运行时路径：

- `VERTAX_APP_ROOT` → `resources/`
- `VERTAX_DATA_DIR` / `VERTAX_LOG_DIR` → exe 旁 `data/`、`logs/`
- portable → `resources/portable`

清理脚本：

- `build-clean.bat`：清理 web-dist / node-service dist / tauri release
- `build-dev-clean.bat`：删除 `src-tauri\target\debug`

生产环境变量在打包时从项目根 `.env.local` **编译进 `vertax.exe`**，绿色包不必再带 `.env` 文件。开发模式仍读磁盘 `.env.local`。

注意：客户端二进制仍可被逆向提取字符串，不要把真正的服务端机密只放在客户端。

## 桌面 API

前端通过 `src/lib/desktop-bridge.ts` 安装 `window.vertaxDesktop`，签名与旧 Electron preload 对齐（登录、OAuth、授权验签、打开路径等）。

## 与 Electron 版差异

| 项 | Electron (`vertax-local`) | Tauri (`vertax-local-new`) |
|----|---------------------------|----------------------------|
| 壳 | `electron/main.cjs` | `src-tauri/src/` |
| 进程编排 | `backend-manager.cjs` | `backend_manager.rs` |
| 预加载 | `preload.cjs` | `desktop-bridge.ts` + Rust commands |
| 打包 | electron-builder → `release/win-unpacked` | tauri build → `src-tauri/target/release` |
| 业务后端 | FastAPI + Celery | NestJS + BullMQ |
