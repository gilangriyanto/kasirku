// @lovable.dev/vite-tanstack-config already includes the following â€” do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Pengembangan: panggilan /api diteruskan ke backend PHP (lihat README "Menjalankan di komputer").
// KASIRKU_API_TARGET = alamat backend; bawaan server PHP bawaan di port 8088 (npm run dev:api).
// Bila memakai Apache XAMPP: KASIRKU_API_TARGET=http://localhost/kasirku/backend (folder backend di-alias ke /kasirku/backend).
const apiTarget = process.env["KASIRKU_API_TARGET"] ?? "http://127.0.0.1:8088";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    server: {
      proxy: {
        "/api": { target: apiTarget, changeOrigin: false },
      },
    },
  },
});
