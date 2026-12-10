import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * The dev server proxies /api to the Express backend so the browser only ever
 * talks to one origin. That keeps the app working inside the preview iframe
 * (no localhost calls from the browser, no CORS surprises).
 */
const API_TARGET = process.env.API_TARGET || "http://127.0.0.1:4000";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: Number(process.env.PORT) || 5173,
    strictPort: false,
    // The sandbox serves the dev server through a proxied preview host, so the
    // Host header is not localhost. Accept any host in dev; production is a
    // static build behind whatever web server you deploy it with.
    allowedHosts: true,
    hmr: { clientPort: 443, protocol: "wss" },
    proxy: {
      "/api": {
        target: API_TARGET,
        changeOrigin: true
      }
    }
  },
  preview: {
    host: "0.0.0.0",
    port: Number(process.env.PORT) || 4173,
    proxy: {
      "/api": {
        target: API_TARGET,
        changeOrigin: true
      }
    }
  }
});
