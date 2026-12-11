/**
 * Desktop UI host/port for Node dev tooling (Vite + start-dev.bat Tauri launcher).
 * Mirrors Rust `app_env.rs` and Python `app_ui.py`.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/** Loopback host for the embedded SPA (not read from environment). */
export const APP_HOST = "127.0.0.1";

/** Default UI port when APP_PORT_ENV is unset or invalid. */
export const DEFAULT_APP_PORT = 3375;

/** Environment variable name for the UI port (change only here). */
export const APP_PORT_ENV = "APP_PORT";

/**
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [env]
 */
export function resolveAppPort(env = process.env) {
  const raw = env[APP_PORT_ENV];
  if (raw === undefined || raw === "") {
    return DEFAULT_APP_PORT;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_APP_PORT;
}

export function appOrigin(port = resolveAppPort()) {
  return `http://${APP_HOST}:${port}`;
}

function resolveTauriCliEntry() {
  const require = createRequire(import.meta.url);
  const pkgJson = require.resolve("@tauri-apps/cli/package.json");
  return path.join(path.dirname(pkgJson), "tauri.js");
}

/** Launch `tauri dev` with devUrl aligned to APP_PORT (used by start-dev.bat). */
export async function launchTauriDev() {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const appPort = resolveAppPort();
  const devUrl = appOrigin(appPort);

  const configOverride = {
    build: {
      beforeDevCommand: "",
      devUrl,
    },
  };
  const configPath = path.join(
    os.tmpdir(),
    `vertax-tauri-dev-config-${process.pid}.json`,
  );
  fs.writeFileSync(configPath, `${JSON.stringify(configOverride, null, 2)}\n`, "utf8");

  const cleanup = () => {
    try {
      fs.unlinkSync(configPath);
    } catch {
      // ignore
    }
  };

  const tauriCli = resolveTauriCliEntry();
  console.log(`[tauri:dev] launching: node ${path.relative(projectRoot, tauriCli)}`);
  console.log(`[tauri:dev] devUrl ${devUrl}`);

  const child = spawn(
    process.execPath,
    [tauriCli, "dev", "--no-dev-server-wait", "--config", configPath],
    {
      cwd: projectRoot,
      stdio: "inherit",
      shell: false,
      env: {
        ...process.env,
        [APP_PORT_ENV]: String(appPort),
      },
    },
  );

  await new Promise((resolve, reject) => {
    child.on("exit", (code) => {
      cleanup();
      if (code === 0 || code === null) {
        resolve();
      } else {
        reject(new Error(`tauri dev exited with code ${code}`));
      }
    });
    child.on("error", (error) => {
      cleanup();
      reject(error);
    });
  });
}
