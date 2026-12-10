# vertax-node-service

NestJS 本地业务 API + queue worker +（生产）ServeStatic SPA。

属于仓库根 **npm workspaces** 成员：只在仓库根执行一次 `npm install`，不要在本目录单独 install。

运行时 Node：优先 `portable/node/node.exe`（与 `portable/python` 同级）；手测脚本经 `scripts/vertax-node-runtime-env.bat` 注入。

## 开发

```bat
REM 仓库根
npm install
start-service-node.bat      REM API :18900
start-service-worker.bat    REM queue worker（队列 default）
```

或：

```bash
npm --prefix node-service run dev
npm --prefix node-service run dev:worker
```

## 生产

壳层启动 `node dist/main.js`（`NODE_ENV=production`、`PORT=3375`，同源托管 `public/`）与 `node dist/worker.js`。

打包前：

```bash
npm run build:web
# copy web-dist → node-service/public（assemble 脚本应包含）
npm run build:node
```

## Schema

Drizzle + drizzle-kit。迁移在 `drizzle/`（由 Alembic e1 + z3 逐条翻译）。

```bash
npm --prefix node-service run db:migrate
```

启动时 `runMigrations()` 自动 upgrade；**勿**对生产库 `drizzle-kit push`。

## 环境

见根 `.env.example`：

| 变量 | 说明 |
|------|------|
| `BACKEND_URL` / `BACKEND_PORT` / `NEXT_PUBLIC_BACKEND_URL` | 业务 API 地址（开发默认 `:18900`） |
| `REDIS_URL` | queue broker（默认 `redis://127.0.0.1:6380/0`） |
| `WORKER_CONCURRENCY` | worker 并发（默认 `16`，队列 **`default`**） |
| `VERTAX_DISABLE_QUEUE` | API 进程内不连 BullMQ（测试用） |
| `DESKTOP_DISABLE_BACKEND` / `DESKTOP_DISABLE_WORKER` | 壳层跳过 Nest / queue worker |
| `VERTAX_APP_ROOT` / `VERTAX_DATA_DIR` / `VERTAX_LOG_DIR` | 路径树；SQLite 固定为 `<VERTAX_DATA_DIR>/vertax.db` |
