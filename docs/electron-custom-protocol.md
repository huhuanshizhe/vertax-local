# Electron 自定义协议（Deep Link）指南

本文档说明 Vertax 桌面端如何通过自定义协议（如 `vertax://`）接收系统回调，并完成 OAuth 等场景下的参数解析与分流处理。

> **当前状态**：`electron/main.cjs` 尚未实现自定义协议监听；本文档为设计与接入参考。

---

## 1. 能力概述

Electron 可以注册自定义 URI Scheme，使操作系统在打开类似下面的链接时，唤起本应用：

```text
vertax://oauth/callback?code=abc123&state=xyz
vertax://facebook?access_token=xxx
```

典型用途：

- 桌面端 OAuth 授权回调
- 从浏览器 / 邮件 / 其他应用跳回 Vertax
- 带参数的深链打开指定功能页

---

## 2. URI 格式约定

自定义协议仍遵循标准 URI 结构，**不是任意字符串**：

```text
vertax://[host][/path][?query][#hash]
```

| 示例 | 解析 |
|------|------|
| `vertax://facebook?access_token=xxx` | host=`facebook`，query 含 token |
| `vertax://oauth/callback?code=abc` | host=`oauth`，path=`/callback`，query 含 code |
| `vertax://callback#access_token=xxx` | token 在 **hash** 中，不在 query |

### 解析示例

```javascript
const parsed = new URL('vertax://oauth/callback?code=abc123&state=xyz');

parsed.protocol;                        // 'vertax:'
parsed.hostname;                        // 'oauth'
parsed.pathname;                        // '/callback'
parsed.searchParams.get('code');        // 'abc123'
parsed.searchParams.get('state');       // 'xyz'
```

### Hash（fragment）中的参数

部分 OAuth 流程把 token 放在 `#` 后面，`searchParams` **读不到**，需单独解析：

```javascript
function getHashParams(parsed) {
  const raw = parsed.hash.replace(/^#/, '');
  return raw ? new URLSearchParams(raw) : new URLSearchParams();
}

const hashParams = getHashParams(parsed);
const accessToken = hashParams.get('access_token');
```

---

## 3. 注册协议

### 3.1 主进程注册

在 `electron/main.cjs` 中，于 `app.whenReady()` 之前或之初调用：

```javascript
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient('vertax', process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient('vertax');
}
```

- 开发模式（`electron .`）与打包后路径不同，需区分 `process.defaultApp`
- Scheme 名称建议全小写：`vertax`

### 3.2 打包配置（electron-builder）

在 `package.json` 的 `build` 段增加：

```json
"protocols": [
  {
    "name": "Vertax",
    "schemes": ["vertax"]
  }
]
```

否则安装后系统可能无法将 `vertax://` 关联到 Vertax 可执行文件。

---

## 4. 各平台如何收到 URL

### 4.1 macOS：`open-url`

应用已运行时，系统通过 `open-url` 事件传递完整 URL：

```javascript
app.on('open-url', (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});
```

注意：

- 监听器应**尽早注册**（建议在 `app.whenReady()` 之前）
- 通常需要 `event.preventDefault()`

### 4.2 Windows：单实例 + `second-instance`

Windows 上再次打开 `vertax://` 链接时，往往会启动第二个进程实例。应使用单实例锁，把 URL 转给已运行实例：

```javascript
const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const url = commandLine.find((arg) => arg.startsWith('vertax://'));
    if (url) {
      handleDeepLink(url);
    }
  });
}
```

`commandLine` 示例：

```text
["VertaX.exe", "vertax://oauth/callback?code=abc123"]
```

### 4.3 Windows / Linux：冷启动

应用**未运行**时，用户第一次点击深链，URL 可能在 `process.argv` 中，**不能仅依赖 `second-instance`**：

```javascript
app.whenReady().then(() => {
  const url = process.argv.find((arg) => arg.startsWith('vertax://'));
  if (url) {
    handleDeepLink(url);
  }
});
```

### 4.4 平台对照

| 场景 | macOS | Windows |
|------|-------|---------|
| 应用已运行 | `open-url` | `second-instance` + 解析 `commandLine` |
| 冷启动 | `open-url` 或 `process.argv` | `process.argv` |
| 单实例 | 可选 | **建议必须** `requestSingleInstanceLock()` |

---

## 5. 统一入口与分流

收到 URL 后，建议集中到 `handleDeepLink(rawUrl)`，再按路由表分流，避免逻辑散落。

### 5.1 按 hostname 分流（简单）

适合平台少、语义单一的场景：

```text
vertax://facebook?code=...
vertax://linkedin?code=...
```

```javascript
function resolveDeepLinkRoute(parsed) {
  return parsed.hostname; // 'facebook' | 'linkedin'
}
```

### 5.2 按 pathname 分流（可扩展）

适合统一 OAuth 入口、后续扩展更多动作：

```text
vertax://oauth/facebook?code=...
vertax://oauth/linkedin?code=...
vertax://invite/abc123
```

```javascript
function resolveDeepLinkRoute(parsed) {
  const path = parsed.pathname.replace(/\/$/, '') || '/';
  return path; // '/oauth/facebook'
}
```

### 5.3 host + path 组合

```javascript
function resolveDeepLinkRoute(parsed) {
  const host = parsed.hostname || 'app';
  const path = parsed.pathname.replace(/\/$/, '') || '/';
  return `${host}${path}`; // 'oauth/callback'
}
```

### 5.4 路由表示例

```javascript
const DEEP_LINK_HANDLERS = {
  '/oauth/callback': handleOAuthCallback,
  '/oauth/facebook': handleOAuth('facebook'),
  facebook: handleOAuth('facebook'),
  linkedin: handleOAuth('linkedin'),
};

function handleDeepLink(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    console.warn('[deep-link] invalid url:', rawUrl);
    return;
  }

  if (parsed.protocol !== 'vertax:') {
    return;
  }

  const route = resolveDeepLinkRoute(parsed);
  const handler = DEEP_LINK_HANDLERS[route];

  if (!handler) {
    console.warn('[deep-link] unknown route:', route, rawUrl);
    return;
  }

  handler(parsed);

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
  }
}
```

---

## 6. OAuth 回调处理

### 6.1 常见回调形态

| 流程 | 回调参数位置 | 示例 |
|------|-------------|------|
| Authorization Code | query `code` | `vertax://oauth/callback?code=abc&state=xyz` |
| Implicit（较少用） | hash `access_token` | `vertax://callback#access_token=xxx` |
| 错误 | query 或 hash `error` | `vertax://oauth/callback?error=access_denied` |

收到 `code` 后，应在**服务端**用 `code` 换取 `access_token`，不要把 client secret 放在 Electron 渲染进程。

### 6.2 Handler 示例

```javascript
function handleOAuthCallback(parsed) {
  const code = parsed.searchParams.get('code');
  const state = parsed.searchParams.get('state');
  const error = parsed.searchParams.get('error');

  const hashParams = getHashParams(parsed);
  const accessToken = hashParams.get('access_token');
  const hashError = hashParams.get('error');

  if (error || hashError) {
    mainWindow?.webContents.send('oauth-error', {
      error: error || hashError,
      state,
    });
    return;
  }

  mainWindow?.webContents.send('oauth-success', {
    code,
    accessToken,
    state,
  });
}
```

### 6.3 与 Vertax 后端衔接

主进程解析后，通常通过 IPC 通知渲染进程，再由前端调用现有 API，例如：

```text
POST /api/social/accounts/{platform}/connect
```

不要把 token 长期留在 URL 或普通日志中；换取并持久化后尽快清理内存中的敏感字段。

---

## 7. 推荐主进程模板（可直接参考）

```javascript
const path = require('path');
const { app, BrowserWindow } = require('electron');

let mainWindow = null;

function getHashParams(parsed) {
  const raw = parsed.hash.replace(/^#/, '');
  return raw ? new URLSearchParams(raw) : new URLSearchParams();
}

function handleDeepLink(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (err) {
    console.warn('[deep-link] invalid url:', rawUrl, err);
    return;
  }

  if (parsed.protocol !== 'vertax:') {
    return;
  }

  console.log('[deep-link] received:', rawUrl);

  const code = parsed.searchParams.get('code');
  const state = parsed.searchParams.get('state');
  const hashParams = getHashParams(parsed);
  const accessToken = parsed.searchParams.get('access_token') || hashParams.get('access_token');

  mainWindow?.webContents.send('deep-link', {
    host: parsed.hostname,
    path: parsed.pathname,
    code,
    state,
    accessToken,
  });

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
  }
}

// 注册协议
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient('vertax', process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient('vertax');
}

// macOS
app.on('open-url', (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

// Windows / Linux 单实例
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const url = commandLine.find((arg) => arg.startsWith('vertax://'));
    if (url) {
      handleDeepLink(url);
    }
  });
}

app.whenReady().then(() => {
  // 冷启动深链
  const startupUrl = process.argv.find((arg) => arg.startsWith('vertax://'));
  if (startupUrl) {
    handleDeepLink(startupUrl);
  }

  // createMainWindow() ...
});
```

---

## 8. 安全与注意事项

1. **校验 `state`**：OAuth 发起时生成随机 `state`，回调时比对，防 CSRF。
2. **避免日志泄露**：不要把完整回调 URL（含 token/code）写入普通 info 日志。
3. **Token 存放**：优先服务端换 token 并加密存储；桌面端仅作短暂中转。
4. **redirect_uri 配置**：Facebook / LinkedIn 等平台需在开发者后台登记 `vertax://...`，部分平台对自定义 scheme 有限制。
5. **开发模式差异**：`electron:dev` 下协议注册行为可能与打包 exe 不一致，OAuth 联调建议在打包产物上验证。
6. **Hash 路由**：若 token 在 `#` 后，必须用 hash 解析，不能只用 `searchParams`。

---

## 9. Vertax 项目相关文件

| 文件 | 说明 |
|------|------|
| `electron/main.cjs` | 主进程，应在此注册协议与监听事件 |
| `electron/preload.cjs` | 可向渲染进程暴露 `onDeepLink` 等安全 API |
| `package.json` → `build.protocols` | electron-builder 安装时注册系统协议 |
| `src/pages/customer/social.tsx` | 社媒连接 UI，可接收 OAuth 结果并调后端 |

当前社媒连接走 skill 脚本与后端 API，**尚未**使用 `vertax://` 回调；接入 OAuth 深链时需同步改主进程、preload、前端与第三方 redirect 配置。

---

## 10. 方案选型建议

| 方案 | redirect_uri 示例 | 分流方式 | 适用 |
|------|---------------------|----------|------|
| 简短 | `vertax://facebook?code=...` | `hostname` | 平台少、快速接入 |
| 统一 | `vertax://oauth/callback?code=...&state=...` | `pathname` + query | 多平台共用同一回调 |
| 扩展 | `vertax://oauth/facebook?code=...` | `pathname` | 平台多且后续还有非 OAuth 深链 |

**推荐**：若主要做社媒 OAuth，优先 `vertax://oauth/callback?code=...&state=...`，平台信息放在 `state` 或服务端 session 中；若各平台 redirect 必须不同，再用 `vertax://oauth/{platform}?code=...`。

---

## 11. 参考链接

- [Electron `app.setAsDefaultProtocolClient`](https://www.electronjs.org/docs/latest/api/app#appsetasdefaultprotocolclientprotocol-path-args)
- [Electron `open-url`（macOS）](https://www.electronjs.org/docs/latest/api/app#event-open-url-macos)
- [Electron `second-instance`](https://www.electronjs.org/docs/latest/api/app#event-second-instance)
- [electron-builder `protocols`](https://www.electron.build/configuration/configuration#Protocol)
