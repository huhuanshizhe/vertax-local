import path from "node:path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { APP_HOST, resolveAppPort } from "./scripts/app-env.mjs";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const appPort = resolveAppPort({ ...process.env, ...env });

  return {
    plugins: [react()],
    envPrefix: ["VITE_", "NEXT_PUBLIC_"],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
      },
    },
    server: {
      host: APP_HOST,
      port: appPort,
      strictPort: true,
      // Avoid EBUSY: Vite must not watch DLLs while `tauri:dev` / cargo rewrites them.
      watch: {
        ignored: ["**/src-tauri/target/**"],
      },
    },
    build: {
      outDir: "web-dist",
      emptyOutDir: true,
    },
  };
});
