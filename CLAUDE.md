# CLAUDE.md — vertax-local-new

> 对照 `AGENTS.md` 与代码；细节以源码为准。

## 变更记录 (Changelog)

- 2026-10-04：`python-service` 已移除；业务仅 Nest；删除 Rust StaticServer；文档对齐 Nest + BullMQ。
- 2026-10-03：桌面默认后端切 Nest（`node-service`）+ BullMQ；生产 UI/API 同源 `:3375` ServeStatic。
- 2026-09-28：启动成功后轮转 `vertax.db` 文件备份。
- 2026-09-27：业务库切 SQLite（WAL）；RAG 走 sqlite-vec + FTS5。
- 2026-08-24：首次架构扫描。

## 项目愿景

Windows 桌面端 B2B 获客产品（中文 UI）。本地跑 React SPA + Nest API + SQLite + Redis/BullMQ。主线：知识沉淀 → 雷达发现线索 → 外联跟进 → 内容/社媒触达；首页「决策中心」聚合状态。付费模块门控：雷达 / 社媒 / 内容增长。

## 架构总览

三层进程，**业务数据只走本地 Nest HTTP，前端不直连数据库**。

| 层 | 路径 | 职责 |
|----|------|------|
| 桌面壳 | `src-tauri/` | Tauri 2：生命周期、启停 Redis/Nest/worker、Deep Link、IPC |
| 前端 | `src/` → Vite `web-dist/` | React 19 + React Router `BrowserRouter` + Ant Design / Tailwind |
| 后端 | `node-service/` | Nest `:18900`（开发）/ `:3375` 同源（生产）、BullMQ worker、Drizzle |

生产绿包：`scripts/assemble-release.mjs` → `exe` + `resources/`（`VERTAX_APP_ROOT`），其中 **`resources/app/node-service/`**（`dist` + `public`）为后端；`resources/workspace/skills/` 为 agent skills；`portable/python` 仅给 skills。

```
开发：Vite :3375 + Nest API :18900 + BullMQ worker
生产：Nest :3375 ServeStatic + /api（非 file://）
协议：vertax://account/login 与 vertax://{platform}/authorization
```

## 模块索引

| 模块 | 路径 | 一句话 |
|------|------|--------|
| 桌面壳 | `src-tauri/` | 启停本地栈、Deep Link、验签与 OAuth URL |
| 前端 | `src/` | 客户工作台路由、许可证门控、各模块 HTTP 客户端 |
| Nest 服务 | `node-service/` | 业务 API + BullMQ + Drizzle |
| Skills | `workspace/skills/` | Agent 技能（打包仅拷贝此目录） |

产品路由见 `src/routes.tsx`；API 前缀见 `node-service` 各 `*.controller.ts`。

## 用户角色与门控

1. **桌面登录用户**：`client_login_user` 单例 `id=1`。未登录时 `ClientAuthGate` 挡非 `/admin/*` 路由。
2. **本地超管**：`/admin/settings` 跳过登录门；设置页另需 `TASK_SETTINGS_ACCESS_CODE`。
3. **DEV bypass**：`VERTAX_ENFORCE_AUTH_LICENSE=false` → Nest mock 登录/授权。
4. **付费模块**（UI `PaidModule`）：`radar` | `social` | `growth`。

## 运行时拓扑

```
vertax.exe (Tauri)
 ├─ BackendManager.start_all
 │ ├─ SQLite file (VERTAX_DATA_DIR/vertax.db)
 │ ├─ redis (:6380, BullMQ broker)
 │ ├─ node dist/main.js → Nest API + @nestjs/schedule
 │ └─ node dist/worker.js → BullMQ
 └─ 生产 WebView → http://127.0.0.1:3375（Nest 托管 SPA + API 同源）
```

## 运行与开发

```
npm install
npm run db:migrate
start-dev.bat          # Vite + tauri:dev
npm run dev           # 仅 Vite
start-service-node.bat # Nest API
start-service-worker.bat
build.bat              # 生产包
```

包管理：**npm**（workspaces 双包：根 + `node-service`，锁文件 `package-lock.json`）。

## 编码规范

见 `AGENTS.md`：最小 diff、中文文案、schema 走 Drizzle、新 IPC 同步 capability。

## AI 使用指引

1. 改业务先改 `node-service` + 对应 `src/lib/*/python-client.ts`（命名历史遗留，实际打 Nest）。
2. 前端 API 基址用 `src/lib/api-base.ts` 的 `getApiBaseUrl()`（生产空串同源，勿回退 `:18900`）。
3. 不要把 `portable/python` 或根 `requirements.txt` 当成业务后端依赖（skills 专用）。
