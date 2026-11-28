import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Proving takes ~2 minutes, so don't let the proxy time out.
    proxy: {
      "/api": { target: "http://localhost:8787", timeout: 0, proxyTimeout: 0 },
      "/files": { target: "http://localhost:8787" },
    },
  },
});
