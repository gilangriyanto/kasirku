import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

// SPA statis murni: `npm run build` menghasilkan folder dist/ (HTML, JS, CSS) tanpa server Node.
// Pengembangan: panggilan /api diteruskan ke backend PHP (lihat README "Menjalankan di komputer").
// KASIRKU_API_TARGET = alamat backend; bawaan server PHP bawaan di port 8088 (npm run dev:api).
// Bila memakai Apache XAMPP: KASIRKU_API_TARGET=http://localhost/kasirku/backend (folder backend di-alias ke /kasirku/backend).
const apiTarget = process.env["KASIRKU_API_TARGET"] ?? "http://127.0.0.1:8088";

export default defineConfig({
  plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true }), react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  server: {
    proxy: {
      "/api": { target: apiTarget, changeOrigin: false },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
