import { fileURLToPath } from "node:url";
import { defineConfig, type ProxyOptions } from "vite";
import { codexMarketplace } from "./plugin-bundle.ts";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/postcss";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const webRoot = fileURLToPath(new URL("./", import.meta.url));

const base = process.env.STAFF_BASE_PATH || "/";
const prefix = base.replace(/\/$/, "");
const dashboardPort = 3307;
const localDashboardOrigins = new Set(["127.0.0.1", "localhost"].map((host) => `http://${host}:${dashboardPort}`));
function apiProxy(remoteBackend: string | undefined): string | ProxyOptions {
  if (!remoteBackend) return "http://127.0.0.1:3302";
  const backend = new URL(remoteBackend);
  if (backend.protocol !== "https:" || backend.href !== backend.origin + "/") {
    throw new Error("VITE_STAFF_API_ORIGIN must be an HTTPS origin");
  }
  return {
    target: backend.origin,
    changeOrigin: true,
    configure(proxy) {
      proxy.on("proxyReq", (proxyRequest, request) => {
        const origin = request.headers.origin;
        if (origin && localDashboardOrigins.has(origin) && origin === `http://${request.headers.host}`) {
          proxyRequest.setHeader("Origin", backend.origin);
        }
      });
    },
  };
}

export default defineConfig(({ command }) => {
  // Development JSX includes absolute source paths in the embedded dashboard.
  if (command === "build") process.env.NODE_ENV = "production";
  const backendProxy = apiProxy(process.env.VITE_STAFF_API_ORIGIN);
  return {
    root: webRoot,
    envDir: projectRoot,
    // The embedded server resolves relative URLs against its configured mount path.
    base: command === "build" ? "./" : base,
    plugins: [react(), codexMarketplace(projectRoot, prefix)],
    css: { postcss: { plugins: [tailwindcss()] } },
    resolve: { alias: [{ find: /^@\//, replacement: webRoot }] },
    server: {
      host: "127.0.0.1",
      port: dashboardPort,
      strictPort: true,
      proxy: {
        // Vite also serves the source modules under web/api/ at /api/*.ts.
        ["^" + prefix + "/api/(?![^?]*\\.tsx?(?:\\?|$))"]: backendProxy,
        ["^" + prefix + "/projects/[^/]+/mcp/?(?:\\?.*)?$"]: backendProxy,
      },
    },
    build: { outDir: projectRoot + "dist", emptyOutDir: true, cssCodeSplit: false },
  };
});
