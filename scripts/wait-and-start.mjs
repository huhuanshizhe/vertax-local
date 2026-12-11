import http from "node:http";
import { APP_HOST, launchTauriDev, resolveAppPort } from "./app-env.mjs";

const MAX_RETRIES = 90;
const RETRY_INTERVAL_MS = 1000;
const appPort = resolveAppPort();

function checkServer(host, port) {
  return new Promise((resolve) => {
    const request = http.request(
      {
        hostname: host,
        port,
        path: "/",
        method: "GET",
        timeout: 2000,
      },
      (response) => {
        resolve([200, 302, 307, 404].includes(response.statusCode || 0));
      },
    );

    request.on("error", () => resolve(false));
    request.on("timeout", () => {
      request.destroy();
      resolve(false);
    });

    request.end();
  });
}

async function waitForDevServer() {
  console.log(`[tauri:dev] waiting for dev server on http://${APP_HOST}:${appPort}`);

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    const ready = await checkServer(APP_HOST, appPort);
    if (ready) {
      console.log(`[tauri:dev] dev server ready on attempt ${attempt}`);
      return;
    }

    if (attempt % 5 === 0) {
      console.log(`[tauri:dev] still waiting... (${attempt}/${MAX_RETRIES})`);
    }

    await new Promise((resolve) => setTimeout(resolve, RETRY_INTERVAL_MS));
  }

  throw new Error(`Dev server did not become ready on ${APP_HOST}:${appPort}`);
}

async function main() {
  await waitForDevServer();
  await launchTauriDev();
}

main().catch((error) => {
  console.error(`[tauri:dev] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
