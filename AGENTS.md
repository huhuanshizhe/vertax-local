# AGENTS.md — vertax-local-new

AI coding agent guide for the **Tauri 2** Windows desktop client（由 Electron 迁来）.

Sibling repos in the monorepo parent:

- `../vertax.work` — SaaS site, desktop login relay, license issue/redeem
- `../aihuokeagent` — optional online discovery API (`LEADGEN_SERVICE_*`)
- `../vertax-local` — legacy Electron shell（参考用，勿在本仓再写 `electron/`）

---

## Product

Windows desktop app for B2B lead acquisition（获客）. Embeds a React SPA and a local **NestJS** API (`node-service/`) with SQLite + BullMQ. Modules: 获客雷达、知识库、外联、内容增长、社媒、决策中心. UI copy is **Chinese-first**. Business data lives in local SQLite (`vertax.db`). Portable Python under `portable/python/` is only for `workspace/skills`（agent shell），不是业务后端。

---

## Tech stack

| Layer | Stack |
|-------|--------|
| Shell | Tauri 2 / Rust（`src-tauri/`） |
| Frontend | React + Vite → `web-dist/`; React Router `BrowserRouter`; Tailwind / Ant Design / shadcn |
| Desktop bridge | `src/lib/desktop-bridge.ts` → `window.vertaxDesktop` → Rust `commands.rs` |
| Backend | NestJS + Drizzle（`node-service/`） |
| Data / queue | SQLite (`VERTAX_DATA_DIR/vertax.db`), Redis (`:6380`), BullMQ worker |
| Schedulers | `@nestjs/schedule` in Nest API + queue jobs |
| Package | `build.bat` → Vite + `build:node` + `tauri build` + assemble |

Package manager: **npm**（workspaces 双包：根 + `node-service`，锁文件 `package-lock.json`）.

---

## Architecture (runtime)

```
Dev UI:  Vite http://127.0.0.1:3375
Dev API: Nest http://127.0.0.1:18900
Prod:    Nest http://127.0.0.1:3375 — ServeStatic `node-service/public` + `/api/*`（同源）
Worker:  node dist/worker.js（BullMQ，Redis :6380）
Deep:    vertax://account/login … (OAuth / desktop login)
```

**Prod is not `file://`.** 生产 UI 由 Nest 托管 SPA。开发仍用 Vite；API 始终经 HTTP（桌面模式 `getApiBaseUrl()` 生产为空串 → 相对 `/api`）。

`BackendManager::start_all`（`src-tauri/src/backend_manager.rs`）顺序：

ensure data dir → Redis（除非 `DESKTOP_DISABLE_REDIS`）→ **Nest `node dist/main.js`**（生产 `PORT=3375`）→ wait `/health` → **BullMQ worker**（除非 `DESKTOP_DISABLE_WORKER`）.

Schema：`npm run db:migrate`（drizzle-kit / `node-service`）；启动时 Nest `runMigrations()`。

生产绿包根：`src-tauri/target/release/vertax.exe` + `resources/`（`VERTAX_APP_ROOT`）.

---

## Key paths

| Path | Role |
|------|------|
| `src-tauri/src/lib.rs` | Tauri setup, env load, splash/shutdown, deep-link flush |
| `src-tauri/src/backend_manager.rs` | Local services lifecycle（Redis / Nest / BullMQ worker） |
| `node-service/` | Nest API + worker + Drizzle migrations |
| `src-tauri/src/commands.rs` | IPC：OAuth URL、openExternal、license verify… |
| `src-tauri/src/deep_link.rs` | `vertax://` 路由（login + 社媒 authorization） |
| `src-tauri/capabilities/default.json` | ACL；含 `remote`（`:3375`）+ `allow-desktop-bridge` |
| `src-tauri/permissions/desktop-bridge.toml` | 放行自定义 IPC 命令 |
| `src-tauri/resources/shutdown.html` | 安全退出窗 |
| `src/main.tsx` / `src/routes.tsx` | React entry & routes |
| `src/lib/desktop-bridge.ts` | `window.vertaxDesktop` |
| `src/lib/api-base.ts` | Nest API 基址（生产空串同源） |
| `src/components/auth/client-auth-gate.tsx` | Login overlay |
| `workspace/skills/` | Agent skills（打包只拷贝此目录） |
| `portable/` | Bundled Redis / Node / Python(skills) / ffmpeg |
| `.env.local` | Secrets（from `.env.example`）；release 可由 `build.rs` embed |

手测 API：`start-service-node.bat`；worker：`start-service-worker.bat`；Redis：`start-service-redis.bat`。

---

## Logging

Nest / worker 日志目录：开发 → 项目根 `logs/`；生产 → `VERTAX_LOG_DIR`（壳层默认 exe 旁 `logs/`）。

---

## Auth & admin

- **Client login:** Open `NEXT_PUBLIC_CLIENT_LOGIN_RELAY_URL`（vertax.work `/desktop-login`）→ deep link `vertax://account/login` → `POST /api/auth/client-user/complete` → singleton `client_login_user`（`id=1`）.
- **`/admin/*`:** Skips `ClientAuthGate`（local super-admin）. Still protect destructive ops.
- **`/admin/settings`:** Task settings; unlock with `TASK_SETTINGS_ACCESS_CODE` → `X-Task-Settings-Token` in `sessionStorage`（`vertax.task_settings.unlock`）.
- **DEV bypass:** `VERTAX_ENFORCE_AUTH_LICENSE=false` → Nest mock 登录 + mock 授权。

---

## License

1. Desktop verify: Tauri IPC `verify_license` + `LICENCE_PUBLIC_KEY` / `LICENCE_SALT`
2. Redeem on site: `NEXT_PUBLIC_LICENSE_REDEEM_URL` → vertax.work `POST /api/licenses/redeem`
3. Persist: `PUT /api/check-license` → singleton `client_license`
4. Clear (admin): `DELETE /api/check-license`
5. Payload `ext` must include `user_id`, `license_type`, `license_id` matching logged-in user

---

## Social OAuth（桌面）

1. UI「去连接」→ `vertaxDesktop.getXxxOAuthUrl` + `openExternal`
2. 系统浏览器完成授权 → `vertax://{facebook|linkedin|tiktok|twitter|youtube}/authorization?...`
3. Rust `deep_link` emit → 前端 `onXxxOAuth` → Nest complete API

**生产注意：** UI 跑在 `http://127.0.0.1:3375`，相对 `frontendDist` 算 **remote** origin。自定义 IPC 必须在 capability 里显式放行（`allow-desktop-bridge`）。

---

## Radar async pipeline

Scheduler / queue jobs（BullMQ）：

| Step | What | Where |
|------|------|--------|
| 1 Auto discovery | Search → candidates | pending enrichment |
| 2 Intelligence | Funding/news/competitors/opportunities + emails/phones | Still candidates |
| 3 Follow-up | User sets status `candidate` | Import → ProspectCompany |
| 4 Contact scan | Find contacts | Outreach |
| 5 Dossier | Background brief | After contact job finished |

Flags: `discovery_enabled`；`discovery_info_enabled`（enrich + contacts + dossier）.

Providers: `local`（Exa + Tavily + LLM）| `online`（`LEADGEN_SERVICE_*` → aihuokeagent）.

---

## Packaging notes

- `build.bat` → clean → `build:web` → `build:node` → `tauri build` → assemble
- Release env：`src-tauri/build.rs` 可把 `.env.example` + `.env.local` bake 进二进制
- 绿包 `workspace/` 仅含 `skills/`；portable Python 仅给 skills 用

---

## Env patterns

| Pattern | Notes |
|---------|--------|
| `NEXT_PUBLIC_*` | Vite-exposed（legacy Next naming） |
| `NEXT_PUBLIC_BACKEND_URL` | 开发 Nest API（默认 `:18900`）；生产前端忽略，走同源 |
| `DATABASE_URL` | SQLite：`VERTAX_DATA_DIR/vertax.db`；壳层会注入 |
| `REDIS_URL` | BullMQ broker |
| `APP_TIMEZONE` / `NEXT_PUBLIC_APP_TIMEZONE` | 默认 `Asia/Shanghai` |
| `PORT` / `BACKEND_PORT` | Nest 监听端口（开发 18900，生产 3375） |
| `APP_PORT` | UI `:3375` |
| `VERTAX_APP_ROOT` / `DATA_DIR` / `LOG_DIR` | 壳层注入 |
| `VERTAX_ENFORCE_AUTH_LICENSE` | `false` 时 mock 登录/授权 |
| `LICENCE_*` | Verify only；never commit private keys |
| `TASK_SETTINGS_ACCESS_CODE` | Server-only |
| `LEADGEN_SERVICE_*` | Online discovery |
| `EXA_API_KEY`, `TAVILY_API_KEY` | Local discovery |
| `DESKTOP_DISABLE_{REDIS,BACKEND,WORKER}` | 调试跳过服务 |

Do not commit `.env.local` or secrets.

---

## Agent conventions

1. Minimal diffs; match surrounding style.
2. User-facing strings in Chinese.
3. Frontend → Nest HTTP only（`getApiBaseUrl()` / `apiUrl()`），no direct DB from UI.
4. Schema changes → Drizzle migrations under `node-service/drizzle/`.
5. Singletons: `client_login_user` / `client_license` use `id=1`.
6. Respect task_settings / license gates in Nest jobs and UI.
7. Changing desktop↔vertax.work contracts（login query params, redeem JSON, license `ext`）requires updating both repos.
8. 新增 Rust IPC 命令：同步更新 `permissions/desktop-bridge.toml` + capability，否则生产 remote 页 invoke 会被 ACL 拒绝.
9. 包管理用 **npm**（workspaces 双包）；依赖只在仓库根 `npm install`，生成 `package-lock.json`，勿再切回 pnpm。

---

## Testing（后端 node-service）

框架：单测/集成 **Vitest**；浏览器 e2e 用 **Playwright**（独立、本轮不补不跑）。详见 `TEST_MATRIX.md`。

- **邻接 tests**：测试放 `src/<module>/tests/`，`*.spec.ts`（单/集成）、`*.api.spec.ts`（supertest HTTP）。新增模块/入口必须同步建邻接 `tests/` 并登记矩阵，至少 1 个真实入口测试。
- **改行为同变更改测**；缺陷修复先补失败用例。少 mock、测真入口：仅 mock 真实 LLM / 外网 API / 浏览器 / 最终发帖；DB 用 `src/common/testing` 的临时隔离 SQLite。
- **HTTP 集成**：`createTestApp()` 进程内 supertest 打 `createApp()`，不监听端口；`app.ts` 装配、`main.ts` 只 listen。
- **本地最小证据**：宣称完成/推送前只跑与改动相关的 focused 用例（`npx vitest run src/<module>/tests/xxx.spec.ts`），**禁止默认全仓测试**；全量矩阵交 CI。
- 覆盖率目标 90%+（分模块分层，见矩阵），`npx vitest run --coverage` 仅自查/CI。
- hook 只做 lint/typecheck，不跑全量测试。

**推送前最小检查清单**：
1. `npm --prefix node-service run build`（tsc 类型通过）
2. 跑本次改动对应的 focused spec（`npx vitest run <相关文件>`）
3. 新增模块/入口已建邻接 tests 并登记 TEST_MATRIX.md
4. 不跑全仓、不触发真实对外发帖

---

## Commands

```bash
npm install               # workspace：根 + node-service，只需一次
# copy .env.example → .env.local
npm run db:migrate

start-dev.bat              # Vite + tauri:dev（等端口）
npm run dev                # Vite only
start-service-node.bat     # Nest API（开发 :18900）
start-service-worker.bat   # BullMQ worker

build.bat                  # full production package
npm run build              # web-dist + node-service + copy public
npm run test:all           # node unit + node e2e + Playwright
```

Health: 开发 UI `:3375`、API `:18900/health`；生产 UI+API 同源 `:3375/health`.

---

## Important routes

| Route | Notes |
|-------|--------|
| `/customer/home` | Default entry |
| `/customer/radar/*` | Radar |
| `/customer/social/*` | 社媒；发布配置 OAuth |
| `/customer/license` | License UI |
| `/admin/settings` | Task settings + clear license |
