# CLAUDE.md — vertax-local-new

> 扫描时间：2026-08-24T22:11:00+08:00。对照 `AGENTS.md` 与代码；未读全的大文件已标未知/缺口。

## 变更记录 (Changelog)

- 2026-10-03：桌面默认后端切 Nest（`node-service`）+ BullMQ；生产 UI/API 同源 `:3375` ServeStatic；`python-service` 降为 legacy。
- 2026-09-28：启动成功后轮转 `vertax.db` 文件备份；清理 PG→SQLite 迁移脚本与旧 Alembic 链。
- 2026-09-27：业务库切 SQLite（WAL）；RAG 走 sqlite-vec + FTS5。
- 2026-08-24：首次架构扫描。根级简明 + 模块级 CLAUDE.md；产出 `.claude/index.json`。

## 项目愿景

Windows 桌面端 B2B 获客产品（中文 UI）。本地跑 React SPA + Nest API + SQLite + Redis/BullMQ。主线：知识沉淀 → 雷达发现线索 → 外联跟进 → 内容/社媒触达；首页「决策中心」聚合状态。付费模块门控：雷达 / 社媒 / 内容增长。

## 架构总览

三层进程，**业务数据只走本地 Nest HTTP，前端不直连数据库**。

| 层 | 路径 | 职责 |
|----|------|------|
| 桌面壳 | `src-tauri/` | Tauri 2：生命周期、启停 Redis/Nest/worker、Deep Link、IPC |
| 前端 | `src/` → Vite `web-dist/` | React 19 + React Router `BrowserRouter` + Ant Design / Tailwind |
| 后端 | `node-service/` | Nest `:18900`（开发）/ `:3375` 同源（生产）、BullMQ worker、Drizzle |

**与 AGENTS.md 的代码差异（以代码为准）：**

- 生产绿包：`scripts/assemble-release.mjs` 与 `lib.rs` 为 `exe` + `resources/`（`VERTAX_APP_ROOT`），其中 **`resources/app/node-service/`**（`dist` + `public`/`web-dist`）为默认后端；可选 `python-service/`（`VERTAX_BUILD_PYTHON=true`）。
- 默认 `DATABASE_URL` 为 SQLite（`VERTAX_DATA_DIR/vertax.db`）；`REDIS_URL` 示例多为便携 **6380**。
- 根 `pyproject.toml` 是 uv 脚手架（且被 `.gitignore`），**不是** FastAPI 依赖清单；依赖在 `python-service/requirements.txt`。
- FastAPI `title` 仍写 “Electron 内置…”，属历史文案。
- `/api/auth/session` 仍 JOIN Prisma 风格表 `"User"` / `"Role"`；桌面登录主路径是单例 `client_login_user`。两套并存。
- 侧栏「外联」是雷达子页「外联库」，不是独立顶级导航。
- 许可证 `ext.user_id` 等绑定校验在**前端** `src/lib/license/validate.ts`；Python `PUT /api/check-license` **未见**同等校验。

```
开发：Vite :3375 + Nest API :18900 + BullMQ worker
生产：Nest :3375 ServeStatic + /api（非 file://；Rust StaticServer 已退役）
协议：vertax://account/login 与 vertax://{platform}/authorization
```

## 模块结构图

```mermaid
graph TD
    ROOT["(根) vertax-local-new"] --> SHELL["src-tauri 桌面壳"]
    ROOT --> WEB["src 前端 SPA"]
    ROOT --> PY["python-service"]
    PY --> RADAR["radar 获客雷达"]
    PY --> OUT["outreach 外联"]
    PY --> KB["kb 知识库"]
    PY --> CP["company_profile 企业档案"]
    PY --> GROW["growth 内容增长"]
    PY --> SOC["social 社媒"]
    PY --> DC["decision_center 决策中心"]
    PY --> AUTH["auth 登录"]
    PY --> LIC["client_license 许可证"]
    PY --> TS["task_settings 任务开关"]
    PY --> AG["agent 对话代理"]
    PY --> ASST["assistant 会话存储"]

    click SHELL "./src-tauri/CLAUDE.md" "桌面壳"
    click WEB "./src/CLAUDE.md" "前端"
    click PY "./python-service/CLAUDE.md" "Python 服务"
    click RADAR "./python-service/src/modules/radar/CLAUDE.md" "雷达"
    click OUT "./python-service/src/modules/outreach/CLAUDE.md" "外联"
    click KB "./python-service/src/modules/kb/CLAUDE.md" "知识库"
    click CP "./python-service/src/modules/company_profile/CLAUDE.md" "企业档案"
    click GROW "./python-service/src/modules/growth/CLAUDE.md" "内容增长"
    click SOC "./python-service/src/modules/social/CLAUDE.md" "社媒"
    click DC "./python-service/src/modules/decision_center/CLAUDE.md" "决策中心"
    click AUTH "./python-service/src/modules/auth/CLAUDE.md" "登录"
    click LIC "./python-service/src/modules/client_license/CLAUDE.md" "许可证"
    click TS "./python-service/src/modules/task_settings/CLAUDE.md" "任务设置"
    click AG "./python-service/src/modules/agent/CLAUDE.md" "Agent"
    click ASST "./python-service/src/modules/assistant/CLAUDE.md" "Assistant"
```

## 模块索引

| 模块 | 路径 | 一句话 |
|------|------|--------|
| 桌面壳 | `src-tauri/` | 启停本地栈、静态 UI、Deep Link、验签与 OAuth URL |
| 前端 | `src/` | 客户工作台路由、许可证门控、各模块 HTTP 客户端 |
| Python 服务 | `python-service/` | FastAPI + 调度 + Celery |
| 获客雷达 | `python-service/src/modules/radar/` | 发现候选、补全情报、配额 |
| 外联 | `python-service/src/modules/outreach/` | Prospect 导入、联系人、简报、外联包 |
| 知识库 | `python-service/src/modules/kb/` | 文档解析、向量、证据库 |
| 企业档案 | `python-service/src/modules/company_profile/` | ICP/档案版本，供雷达/增长使用 |
| 内容增长 | `python-service/src/modules/growth/` | 主题集群、规划、SEO/GEO 内容 |
| 社媒 | `python-service/src/modules/social/` | 策略/活动/日历、平台 OAuth 与发布 |
| 决策中心 | `python-service/src/modules/decision_center/` | 聚合统计 + LLM briefing（无独立表） |
| 登录 | `python-service/src/modules/auth/` | 桌面单例用户 + 遗留 User/Role session |
| 许可证 | `python-service/src/modules/client_license/` | 单例授权、定时评估、联动获客开关 |
| 任务设置 | `python-service/src/modules/task_settings/` | 四组开关、暂停调度/队列 |
| Agent | `python-service/src/modules/agent/` | OpenAI 兼容 chat + deepagents |
| Assistant | `python-service/src/modules/assistant/` | 决策中心会话消息落库 |

## 用户角色与门控

1. **桌面登录用户**：`client_login_user` 单例 `id=1`。未登录时 `ClientAuthGate` 挡非 `/admin/*` 路由。
2. **本地超管**：`/admin/settings` 跳过登录门；设置页另需 `TASK_SETTINGS_ACCESS_CODE`。
3. **遗留 RBAC**：`GET /api/auth/session` 查 `"User"`+`"Role"`（默认邮箱 `AUTO_LOGIN_EMAIL`）。表是否有数据、是否仍驱动权限：**部分未知**（失败时返回空 session）。
4. **付费模块**（UI `PaidModule`）：`radar` | `social` | `growth`。知识库/决策中心/许可证页**不在** `LicenseModuleGuard` 路径映射中。

## 产品模块地图（业务）

| 产品名 | UI | 后端 | 许可证 |
|--------|-----|------|--------|
| 决策中心 | `/customer/home` | `/api/decision-center/*` + `/api/assistant/*` + `/api/chat/openai/*` | 无模块 slug |
| 获客雷达 | `/customer/radar`、`/candidates`、`/prospects` | `/api/radar/*` + `/api/outreach/*` | `radar` |
| 企业知识 | `/customer/knowledge/{assets,evidence,company}` | `/api/kb/*` + `/api/company-profile/*` | 无 |
| 内容增长 | `/customer/growth/{topics,plans,contents}` | `/api/growth/*` | `growth` |
| 社媒营销 | `/customer/social/{calendar,campaigns,strategies,integrations}` | `/api/social/*` | `social` |
| 授权 | `/customer/license` | `/api/check-license` + Tauri `verify_license` + 站点 redeem | — |
| 任务设置 | `/admin/settings` | `/api/task-settings/*` | 访问码 |

雷达额外路由仍注册：`opportunities`（占位页）、`profiles`/`targeting`/`search`（重定向工作台）。

## 运行时拓扑

```
vertax.exe (Tauri)
 ├─ BackendManager.start_all
 │   ├─ SQLite file (VERTAX_DATA_DIR/vertax.db)
 │   ├─ redis (:6380, BullMQ broker)
 │   ├─ node dist/main.js → Nest API + @nestjs/schedule
 │   └─ node dist/worker.js → BullMQ（队列 default）
 └─ 生产 WebView → http://127.0.0.1:3375（Nest 托管 SPA + API 同源）
```

启动顺序（`backend_manager.rs`）：ensure data dir → Redis → Nest `main.js`（生产 `PORT=3375`）→ `/health` → BullMQ worker（除非 `DESKTOP_DISABLE_BULLMQ_WORKER`）。Schema：`node-service` Drizzle migrate + 启动时 `runMigrations()`。

## 关键数据模型 / 表

**本仓 SQLAlchemy 明确建模：**  
`py_radar_*`、`ProspectCompany`/`ProspectContact`/`prospect_dossiers`/`outreach_packs`/`outreach_records`、`kb_*`、`company_profile*`、`growth_*`、`MediaResource`/`CampaignResource`/`SocialAccount`/`SocialCampaign`/`MarketingStrategy`/`Asset`/`SeoContent`/`ContentPrompt`/`GeneratedContent`、`assistant_*`、`client_license`、`client_login_user`、`task_settings`。

**无 ORM、原始 SQL：** `"Evidence"`（Prisma 风格，证据库）；`"User"` / `"Role"`（session）。列以 `kb/routes.py` / `auth/service.py` 为准。

**决策中心：无自己的表。**

## API 路由前缀

| 前缀 | 模块 |
|------|------|
| `/health` `/paths` | system |
| `/api/demo` | demo |
| `/api/auth/*` | auth |
| `/api/check-license` | client_license |
| `/api/task-settings` | task_settings |
| `/api/radar` | radar |
| `/api/outreach` | outreach |
| `/api/kb` | kb |
| `/api/company-profile` | company_profile |
| `/api/growth` | growth |
| `/api/social` | social |
| `/api/decision-center` | decision_center |
| `/api/assistant` | assistant |
| `/api/chat/openai` | agent（OpenAI 兼容） |

## 前端路由

见 `src/routes.tsx`。默认 `/` → `/customer/home`。未知路径回首页。

## 调度与异步管线

APScheduler（FastAPI 进程，时区 Asia/Shanghai）：

| Scanner | 间隔 | Job |
|---------|------|-----|
| Radar | 60s | 发现 + 补全扫描 |
| Outreach | 60s | 联系人搜索 + 背调简报 |
| KB | 30s / 60s | 待解析文档 / 待抽证据 |
| License | 3min + 启动延迟 5s | 评估授权并关获客开关 |

Celery 队列（代码 `apply_async`）：

| 队列 | 任务名 |
|------|--------|
| `discovery` | `radar.discover_candidates` |
| `default` | `radar.enrich_candidate`、outreach 联系人/简报、social 生成 |
| `kb` | `kb.parse_document`、`kb.extract_document_evidences` |
| `high` | `company_profile.update_profile`、`growth.sync_topic_cluster_from_knowledge` |

Worker：`default,kb` 并发 6；`discovery` 并发 1；`high` 并发 2（均 `-P threads`）。

**雷达流水线（已用 routes/tasks/models 验证）：** 调度/手动发现 → `py_radar_candidates`（默认 `pending_enrichment`）→ enrich → 用户 review 为 `candidate` 等 → 导入 `ProspectCompany` → 外联联系人/dossier。开关：`discovery_enabled` / `discovery_info_enabled`。Provider：`local`（Exa/Tavily/LLM）| `online`（`LEADGEN_SERVICE_*` → aihuokeagent）。手动发现在 `discovery_enabled=false` 时仍允许（task 注释）。

## 与 sibling repos 的契约

| 对方 | 本仓用法 | 已验证 |
|------|----------|--------|
| `../vertax.work` | `NEXT_PUBLIC_CLIENT_LOGIN_RELAY_URL`（默认 `…/desktop-login`）→ `vertax://account/login?user_id&name&email…` → `POST /api/auth/client-user/complete` | Deep Link 字段 + complete API |
| `../vertax.work` | `NEXT_PUBLIC_LICENSE_REDEEM_URL` POST `{ licenseType, licenseId, code }` | `src/lib/license/redeem.ts` |
| `../vertax.work` | 许可证 payload `ext.user_id` / `license_type` / `license_id` | 前端 `validateLicensePayload`；签发端细节在 sibling，本仓未打开 |
| `../aihuokeagent` | `LEADGEN_SERVICE_API_URL` + key；online 发现带 client context | `discovery_providers/online.py` |
| `../vertax-local` | 遗留 Electron，本仓无 `electron/` | 目录扫描 |

社媒 OAuth：壳拼 `*_OAUTH_RELAY_URL` + app id/secret → 系统浏览器 → `vertax://{facebook\|linkedin\|tiktok\|twitter\|youtube}/authorization` → 前端 complete API。Relay 实现在 sibling，本仓只组 URL。

## 运行与开发

```
pnpm install
pnpm run db:migrate
start-dev.bat          # Vite + tauri:dev
pnpm run dev           # 仅 Vite
start-service-main.bat # 仅 FastAPI
build.bat              # 生产包
```

包管理：**pnpm@11.2.2**。

## 测试策略

- 前端：`package.json` 有 `@playwright/test`；仓库内 **未发现** `*.spec.ts`（可能被 ignore 或未落地）。
- Python：仅见 `python-service/tests/test_social_api_publish.py`。
- 无统一 CI 配置被本次扫描覆盖（`.github` 常忽略）。

## 编码规范

见 `AGENTS.md`：最小 diff、中文文案、schema 走 Alembic、新 IPC 同步 capability。根 `CLAUDE.md` 不重复全文。

## AI 使用指引

1. 改业务先改 `python-service` + 对应 `src/lib/*/python-client.ts`。
2. 改启动/env：同时改 `python_child_env` 与 `start-service-main.bat`。
3. 大文件 `radar/service.py`、`outreach/service.py`、`social/service.py`、`kb/routes.py` 本次未逐行读完，细节以源码为准。
4. 不要把根 `pyproject.toml` 当成后端依赖。
