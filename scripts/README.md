# scripts/

仓库根级辅助脚本（开发启动、打包组装、数据清理、手测运行时、独立小工具）。

业务 API / 队列逻辑在 `node-service/`；清理脚本通过 `node-service` 的依赖访问 SQLite / Redis / BullMQ。

## 开发 / 打包

| 文件 | 作用 | 常见调用 |
|------|------|----------|
| `app-env.mjs` | UI 主机/端口（默认 `:3375` / `APP_PORT`）；`launchTauriDev()` | `vite.config.ts`、`wait-and-start.mjs` |
| `wait-and-start.mjs` | 等 Vite 就绪后拉起 `tauri dev` | `start-dev.bat` |
| `assemble-release.mjs` | 生产绿包组装 → `resources/`（Nest：`tsc` + `pnpm deploy --prod` 完整 `node_modules`） | `build.bat`、`pnpm tauri:build` |
| `vertax-node-runtime-env.bat` | 手测 Nest / worker 注入 `VERTAX_*` + portable node | `start-service-node.bat` 等 |

## 数据 / 队列清理（Nest + SQLite + BullMQ）

依赖：`data/vertax.db`（或 `VERTAX_DATA_DIR`）、Redis（`REDIS_URL`，默认 `6380`）。  
共用逻辑：`_lib/runtime.mjs`（从 `node-service/node_modules` 加载 better-sqlite3 / ioredis / bullmq）。

| 文件 | 作用 |
|------|------|
| `purge_queue.mjs` | 清空 BullMQ `default` 队列与相关 Redis key（原 `purge_celery`） |
| `reset_radar.mjs` | 清空雷达发现/候选/外联库 + Redis 状态 + 队列 |
| `reset_growth.mjs` | 清空增长内容/规划、重置主题集群内容 + Redis + 队列 |
| `reset_social.mjs` | 清空 `GeneratedContent` / `ContentPrompt`（及遗留 SocialPost 表） |

```bat
node scripts/purge_queue.mjs
node scripts/reset_radar.mjs
node scripts/reset_growth.mjs
node scripts/reset_social.mjs
```

清库或清队列后请**重启 queue worker**，否则内存里 prefetch 的旧任务仍可能执行。

## 其它

| 文件 | 作用 |
|------|------|
| `_lib/runtime.mjs` | 清理脚本共享：env / sqlite / redis / purgeBullmq |

## 约定

1. 新增维护脚本优先 `.mjs`，与 Nest 栈一致。
2. 改磁盘/数据库的脚本写清前置条件与影响范围。
3. 密钥只读环境变量，勿写进仓库默认值。
