[根目录](../CLAUDE.md) > **src-tauri**

# 模块：桌面壳（Tauri 2）

## 变更记录 (Changelog)

- 2026-10-03：默认启 Nest API + queue worker；生产 UI 由 Nest ServeStatic（`static_server.rs` 退役）。
- 2026-09-28：清理壳层 Postgres 启停残留（仅 Redis/Python/Celery）。
- 2026-09-27：启动不再拉起便携 Postgres；注入 SQLite `DATABASE_URL`。
- 2026-08-24：首次扫描。

## 模块职责

Windows 桌面进程：加载环境、起本地 Redis + Nest + queue worker（业务库为 SQLite 文件）、生产由 Nest `:3375` 托管 SPA+API、处理 `vertax://` Deep Link、向 WebView 暴露 IPC。不承载业务 CRUD。

## 入口与启动

- 二进制入口：`src/main.rs` → `vertax_lib`
- 应用逻辑：`src/lib.rs`（setup、splash/shutdown、深链 flush）
- 服务编排：`src/backend_manager.rs` → `start_all`
- 配置：`tauri.conf.json`（`devUrl`/`frontendDist` `../web-dist`，deep-link scheme `vertax`，bundle NSIS）
- 生产 UI：`node-service/dist/main.js`，`NODE_ENV=production`、`PORT=3375`（ServeStatic `public/`）。`static_server.rs` 仅遗留参考。

根目录解析（`resolve_root_dir`）：

- 开发：仓库根（`CARGO_MANIFEST_DIR` 的父目录）
- 生产优先：`<exe>/resources/app`（含 `node-service/dist/main.js`）
- 回退：exe 同级扁平布局

`VERTAX_APP_ROOT` / 数据与日志目录由壳注入；Nest/worker 用 `get_node_path()`：`NODE_EXECUTABLE`/`NODE_BINARY` → `portable/node/node.exe`（经 `get_portable_dir()`，生产在 `resources/portable`）→ PATH `node`。手测 bat：`scripts/vertax-node-runtime-env.bat`。

可跳过：`DESKTOP_DISABLE_{REDIS,BACKEND,WORKER}`；legacy `DESKTOP_DISABLE_{PYTHON_SERVICE,CELERY}`。

## 对外接口

IPC（`commands.rs` + `permissions/desktop-bridge.toml` + capability）：

`open_path`、`show_item_in_folder`、`open_external`、`fetch_url_binary`、`copy_file_to_clipboard`、`get_*_oauth_url`（facebook/linkedin/tiktok/twitter/youtube）、`get_client_login_url`、`verify_license`、`get_path_for_file`。

Deep Link（`deep_link.rs`）事件名：

- `deep-link:account-login`（query：`user_id`,`name`,`email`,`phone`,`company`,`issued_at`,`error`…）
- `deep-link:{facebook|linkedin|tiktok|twitter|youtube}-oauth`（`access_token` 等）

许可证验签：`license.rs` + `license_key.rs`，环境变量 `LICENCE_PUBLIC_KEY`、`LICENCE_SALT`（拼写是 LICENCE）。

OAuth URL：各平台 `*_OAUTH_RELAY_URL` + 凭证 query。登录 URL：原样返回 `NEXT_PUBLIC_CLIENT_LOGIN_RELAY_URL`。

## 关键依赖与配置

- Tauri 2、tokio、tiny_http、ed25519-dalek、reqwest、dotenvy
- `capabilities/default.json`：remote `:3375` + `allow-desktop-bridge`（生产相对 frontendDist 算 remote）
- Release env 可由 `build.rs` 嵌入（AGENTS 所述；`build.rs` 本次未逐行核对细节）

## 数据模型

无业务库。拖放路径缓存在 `drop_paths.rs`。

## 测试与质量

未见 `src-tauri` 测试目录。

## 常见问题 (FAQ)

- 生产 IPC 失败：检查 capability，不要只在 `tauri:dev`（local origin）上验证。
- 启动卡在 Nest：看 `:3375` 或 `:18900` `/health` 超时与 `logs/`。
- HF 路径：正文解析已迁线上 parser，壳层不再注入 `HF_*` / `MODELSCOPE_CACHE`。

## 相关文件清单

`src/lib.rs`、`backend_manager.rs`、`commands.rs`、`deep_link.rs`、`static_server.rs`、`license.rs`、`tauri.conf.json`、`permissions/desktop-bridge.toml`、`capabilities/default.json`、`resources/shutdown.html`
