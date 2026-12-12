import { defineConfig } from "vite";
import { cpSync, mkdirSync } from "node:fs";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), { name: 'omnidock-website', closeBundle() {
    mkdirSync('dist/client/site', { recursive: true });
    cpSync('website/public', 'dist/client/site', { recursive: true });
  } }],
  build: {
    outDir: "dist/client",
    emptyOutDir: true
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8787"
    }
  }
});
