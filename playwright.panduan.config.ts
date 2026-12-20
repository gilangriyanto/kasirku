import fs from "node:fs";
import path from "node:path";
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import base from "./playwright.config";

// Foto layar khusus panduan (npm run panduan:foto): database tes + data toko contoh "Toko Margo".
// Hasil: docs/panduan/gambar/*.png (ukuran dan resolusi seragam 1280x960, skala 1,5).
// Folder data (cadangan) dibuat baru supaya daftar cadangan di foto bersih.
const dataDir = path.resolve(import.meta.dirname, "e2e", ".tmp", "panduan-data");
fs.rmSync(dataDir, { recursive: true, force: true });
fs.mkdirSync(dataDir, { recursive: true });

type Server = NonNullable<Extract<PlaywrightTestConfig["webServer"], unknown[]>[number]>;
const servers = ([] as Server[])
  .concat(base.webServer ?? [])
  .map((s) => ({ ...s, env: { ...s.env, KASIRKU_DATA_DIR: dataDir } }));

export default defineConfig({
  ...base,
  testMatch: "**/*.panduan.ts",
  timeout: 180_000,
  webServer: servers,
  use: {
    ...base.use,
    viewport: { width: 1280, height: 960 },
    deviceScaleFactor: 1.5,
    launchOptions: { args: ["--lang=id-ID"] },
  },
});
