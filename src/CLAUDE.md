[根目录](../CLAUDE.md) > **src**

# 模块：前端 SPA

## 变更记录 (Changelog)

- 2026-10-04：统一 `getApiBaseUrl()`；删除 Next/Electron 遗留死代码与雷达占位页。
- 2026-08-24：首次扫描。

## 模块职责

客户工作台 UI。经 `getApiBaseUrl()`（`lib/api-base.ts`）访问 Nest：开发默认 `:18900`，生产空串同源 `:3375`。桌面能力经 `window.vertaxDesktop`（`lib/desktop-bridge.ts`）。

## 入口与启动

- `main.tsx`：`installVertaxDesktopBridge()` + `BrowserRouter`
- `App.tsx`：`useRoutes(appRoutes)`
- `routes.tsx`：全部路由
- `layouts/RootLayout.tsx`：Providers
- `layouts/CustomerLayout.tsx`：侧栏 + `LicenseModuleGuard`
- `config/nav.ts`：导航文案与分组（总览 / 核心业务 / 企业资产）

开发：`pnpm run dev` → Vite `:3375`。构建：`vite build` → `web-dist/`。

## 对外接口（页面路由）

| 路径 | 页面 |
|------|------|
| `/customer/home` | 决策中心 |
| `/customer/radar` | 雷达工作台 |
| `/customer/radar/candidates` | 候选池 |
| `/customer/radar/prospects` | 外联库 |
| `/customer/radar/{opportunities,profiles,targeting,search,tasks}` | 重定向工作台 |
| `/customer/knowledge/{assets,evidence,company}` | 资料 / 证据 / 档案 |
| `/customer/growth/{topics,plans,contents}` | 增长 |
| `/customer/social/{strategies,campaigns,calendar,integrations}` | 社媒 |
| `/customer/license` | 授权 |
| `/admin/settings` | 任务设置（`/customer/settings` 重定向至此） |

HTTP 客户端（按域拆分，文件名历史遗留为 `python-client.ts`）：`lib/radar`、`outreach`、`knowledge`、`growth`、`social`、`license`、`task-settings`、`decision-center`、`assistant`、`customer`。

## 关键依赖与配置

React 19、react-router-dom 7、antd 6、Tailwind 4、Vite 8、`@tauri-apps/api` 2。环境变量沿用 `NEXT_PUBLIC_*` 命名。

登录：`ClientAuthGate` 调 `get_client_login_url` + `openExternal`，监听 `onAccountLogin` 后 `POST /api/auth/client-user/complete`。

许可证：壳 `verify_license` → 前端校验 `ext` → `redeemLicenseOnSite` → `PUT /api/check-license`。UI 门控模块仅 radar/social/growth。

## 数据模型

无本地 DB。类型在 `lib/license/types.ts`、`lib/decision-center/types.ts` 等。

## 常见问题 (FAQ)

- 纯浏览器无 `vertaxDesktop`：登录/OAuth/验签不可用。
- 决策中心助手走 `/api/chat/openai/v1/chat/completions`（`openai-agent-chat-transport.ts`）。
- 生产 SPA 切勿把 API 回退到 `:18900`。

## 相关文件清单

`routes.tsx`、`config/nav.ts`、`lib/api-base.ts`、`components/auth/client-auth-gate.tsx`、`components/license/license-module-guard.tsx`、`lib/desktop-bridge.ts`、`pages/customer/*`
