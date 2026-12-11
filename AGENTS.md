# AGENTS.md — vertax-local-new

AI coding agent guide for the **Tauri 2** Windows desktop client（由 Electron 迁来）.

Sibling repos in the monorepo parent:

- `../vertax.work` — SaaS site, desktop login relay, license issue/redeem
- `../aihuokeagent` — optional online discovery API (`LEADGEN_SERVICE_*`)
- `../vertax-local` — legacy Electron shell（参考用，勿在本仓再写 `electron/`）

---

## Product

Windows desktop app for B2B lead acquisition（获客）. Embeds a React SPA and a local **NestJS** API (`node-service/`) with SQLite + BullMQ. Modules: 获客雷达、知识库、外联、内容增长、社媒、决策中心. UI copy is **Chinese-first**. Business data lives in local SQLite (`vertax.db`). `python-service/` is legacy/reference (agent skills).

---

## Tech stack

| Layer | Stack |
|-------|--------|
| Shell | Tauri 2 / Rust（`src-tauri/`） |
| Frontend | React + Vite → `web-dist/`; React Router `BrowserRouter`; Tailwind / Ant Design / shadcn |
| Desktop bridge | `src/lib/desktop-bridge.ts` → `window.vertaxDesktop` → Rust `commands.rs` |
| Backend | NestJS + Drizzle（`node-service/`）；`python-service/` 仅 legacy |
| Data / queue | SQLite (`VERTAX_DATA_DIR/vertax.db`), Redis (`:6380`), BullMQ worker |
| Schedulers | `@nestjs/schedule` in Nest API + queue jobs |
| Package | `build.bat` → Vite + `build:node` + `tauri build` + assemble |

Package manager: **pnpm**（`packageManager` 已锁定）.

---

## Architecture (runtime)

```
Dev UI:  Vite http://127.0.0.1:3375
Dev API: Nest http://127.0.0.1:18900
Prod:    Nest http://127.0.0.1:3375 — ServeStatic `node-service/public` + `/api/*`（同源）
Worker:  node dist/worker.js（BullMQ，Redis :6380）
Deep:    vertax://account/login … (OAuth / desktop login)
```

**Prod is not `file://`.** 生产 UI 由 Nest 托管 SPA（非 Rust StaticServer）。开发仍用 Vite；API 始终经 HTTP（桌面模式 `getApiBaseUrl()` 生产可为空串 → 相对 `/api`）。

`BackendManager::start_all`（`src-tauri/src/backend_manager.rs`）顺序：

ensure data dir → Redis（除非 `DESKTOP_DISABLE_REDIS`）→ **Nest `node dist/main.js`**（生产 `PORT=3375`）→ wait `/health` → **BullMQ worker**（除非 `DESKTOP_DISABLE_BULLMQ_WORKER`）.

Schema：`pnpm run db:migrate`（drizzle-kit / `node-service`）；启动时 Nest `runMigrations()`。SQLite 备份轮转仍可在 Nest 启动路径执行。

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
| `src/components/auth/client-auth-gate.tsx` | Login overlay |
| `python-service/src/logging_setup.py` | 主进程 loguru → 当天 `main.log` 等 |
| `python-service/src/utils.py` | 含 `write_main_log`（主动打点进 main.log） |
| `python-service/src/modules/` | radar, outreach, kb, auth, client_license, social, … |
| `python-service/alembic/versions/` | DB migrations only |
| `portable/` | Bundled Python / PG / Redis / Chrome |
| `.env.local` | Secrets（from `.env.example`）；release 可由 `build.rs` embed |

---

## Python child env（启动前注入）

桌面壳 spawn Python / Celery **之前** 由 `BackendManager::python_child_env` 写入（进程环境，非改注册表「系统环境变量」）。

手测 API：`start-service-node.bat`；worker：`start-service-worker.bat`。`start-service-main.bat` / `start-service-celery.bat` 已弃用并重定向。

---

## Logging

主进程（FastAPI）：`logging_setup.setup_logging()`

```
logs/backend/YYYY-MM-DD/
  main.log       # 业务（filter：logger 名 src.* 等）
  db.log
  error.log
  scheduler.log
  browser.log    # browser-use 单独 FileHandler
```

目录：开发 → 项目根 `logs/backend`；生产 → `VERTAX_LOG_DIR/backend`（壳层默认 exe 旁 `logs/`）.

主动打点：`from src.utils import write_main_log`（直接追加当天 `main.log`，不依赖 filter）.

Celery：`celery_logging.py` → 同日目录下的 `celery.log`（不是 main.log）.

---

## Auth & admin

- **Client login:** Open `NEXT_PUBLIC_CLIENT_LOGIN_RELAY_URL`（vertax.work `/desktop-login`）→ deep link `vertax://account/login` → `POST /api/auth/client-user/complete` → singleton `client_login_user`（`id=1`）.
- **`/admin/*`:** Skips `ClientAuthGate`（local super-admin）. Still protect destructive ops.
- **`/admin/settings`:** Task settings; unlock with `TASK_SETTINGS_ACCESS_CODE` → `X-Task-Settings-Token` in `sessionStorage`（`vertax.task_settings.unlock`）.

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
3. Rust `deep_link` emit → 前端 `onXxxOAuth` → Python complete API

**生产注意：** UI 跑在 `http://127.0.0.1:3375`，相对 `frontendDist` 算 **remote** origin。自定义 IPC 必须在 capability 里显式放行（`allow-desktop-bridge`）。开发时相对 `devUrl` 算 local，容易误以为「不用 ACL」。缺权限时 toast 常显示笼统的「启动 OAuth 失败」。

---

## Radar async pipeline

Scheduler polls ~every 60s; work is Celery tasks.

| Step | What | Where |
|------|------|--------|
| 1 Auto discovery | Search → candidates | `RadarCandidate` (`pending_enrichment`) |
| 2 Intelligence | Funding/news/competitors/opportunities + emails/phones | Still candidates |
| 3 Follow-up | User sets status `candidate` | Import → `ProspectCompany` |
| 4 Contact scan | Find contacts | Outreach only |
| 5 Dossier | Background brief | After contact job **finished** |

Flags: `discovery_enabled`；`discovery_info_enabled`（enrich + contacts + dossier）.

Providers: `local`（Exa + Tavily + LLM）| `online`（`LEADGEN_SERVICE_*` → aihuokeagent）.

---

## Packaging notes

- `build.bat` → clean → Cython optional → `build:web` → `tauri build` → assemble
- `VERTAX_BUILD_ENCRYPT_SOURCE=false` skips Cython
- Cython on Windows: short path（`F:\vxps` + `subst`）avoid `LNK1104` / MAX_PATH
- Embedded Python `._pth`：`BackendManager::patch_python_pth` 注入当前 `python-service` 路径
- Release env：`src-tauri/build.rs` 可把 `.env.example` + `.env.local` bake 进二进制

---

## Env patterns

| Pattern | Notes |
|---------|--------|
| `NEXT_PUBLIC_*` | Vite-exposed（legacy Next naming） |
| `DATABASE_URL` | 默认 SQLite：`sqlite+pysqlite:///<VERTAX_DATA_DIR>/vertax.db`；壳层会注入 |
| `REDIS_URL` | Celery broker（仍为 Redis） |
| `APP_TIMEZONE` / `NEXT_PUBLIC_APP_TIMEZONE` | 业务统一时区，默认 `Asia/Shanghai`（调度/落库比较/配额账期/前端展示） |
| `PYTHON_SERVICE_URL` / `PORT` | Default `:18900` |
| `APP_PORT` | UI `:3375` |
| `VERTAX_APP_ROOT` / `DATA_DIR` / `LOG_DIR` | 壳层注入给 Python |
| `LICENCE_*` | Verify only；never commit private keys |
| `TASK_SETTINGS_ACCESS_CODE` | Server-only |
| `LEADGEN_SERVICE_*` | Online discovery |
| `EXA_API_KEY`, `TAVILY_API_KEY` | Local discovery |
| `DESKTOP_DISABLE_{REDIS,PYTHON_SERVICE,CELERY}` | 调试跳过服务 |

Do not commit `.env.local` or secrets.

---

## Agent conventions

1. Minimal diffs; match surrounding style.
2. User-facing strings in Chinese.
3. Frontend → Nest HTTP only（`getApiBaseUrl()` / `apiUrl()`），no direct DB from UI.
4. Schema changes → Drizzle migrations under `node-service/drizzle/`.
5. Singletons: `client_login_user` / `client_license` use `id=1`.
6. Respect task_settings / license gates in Celery and UI.
7. Cython builds: avoid relying on deleted `.py` when encryption is on.
8. Changing desktop↔vertax.work contracts（login query params, redeem JSON, license `ext`）requires updating both repos.
9. 新增 Rust IPC 命令：同步更新 `permissions/desktop-bridge.toml` + capability，否则生产 remote 页 invoke 会被 ACL 拒绝.
10. Prefer `pnpm`；勿再引入 npm lockfile。依赖只在仓库根 `pnpm install`（workspace 含 `node-service`）。

---

## Commands

```bash
pnpm install               # workspace：根 + node-service，只需一次
# copy .env.example → .env.local
pnpm run db:migrate

start-dev.bat              # Vite + tauri:dev（等端口）
pnpm run dev               # Vite only
start-service-node.bat     # Nest API（开发 :18900）
start-service-worker.bat   # BullMQ worker

build.bat                  # full production package
pnpm run build             # web-dist + node-service + copy public
pnpm run test:all          # node unit + node e2e + Playwright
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

