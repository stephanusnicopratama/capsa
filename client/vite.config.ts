import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const exposed = process.env.HOST === "0.0.0.0";
const polling = process.env.CHOKIDAR_USEPOLLING === "true";

export default defineConfig(({ command, isPreview }) => ({
  base: command === "serve" && !isPreview ? "/" : "/capsa/",
  plugins: [react()],
  server: {
    host: exposed ? true : "127.0.0.1",
    port: 5173,
    strictPort: true,
    watch: polling ? { usePolling: true, interval: 300 } : undefined,
    proxy: {
      "/ws": { target: "http://127.0.0.1:8787", ws: true },
      "/leaderboard": "http://127.0.0.1:8787",
      "/health": "http://127.0.0.1:8787",
    },
  },
}));
