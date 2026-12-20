import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "@playwright/test";

// Tes e2e memakai backend PHP ASLI dan database MySQL khusus tes (kasirku_e2e_test, berakhiran _test).
// Database dibuat ulang + diisi data contoh (backend/tools/seed-dev.php --reset) sebelum setiap tes.
export const E2E_DB = "kasirku_e2e_test";
export const API_PORT = 8188;
export const WEB_PORT = 5188;

const tmp = path.resolve(import.meta.dirname, "e2e", ".tmp");
fs.mkdirSync(tmp, { recursive: true });
const configPath = path.join(tmp, "config.php");
fs.writeFileSync(
  configPath,
  `<?php return ['db'=>['host'=>'127.0.0.1','port'=>3306,'name'=>'${E2E_DB}','user'=>'root','pass'=>''],'debug'=>false];
`,
);
process.env["KASIRKU_CONFIG"] = configPath;

// Mode paket (E2E_BASE_URL diisi): tes dijalankan ke hasil build yang disajikan Apache, tanpa Vite/PHP bawaan.
const PAKET = process.env["E2E_BASE_URL"];

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  // Semua tes memakai satu database: berjalan berurutan.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  outputDir: "e2e/.tmp/results",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: PAKET ?? `http://localhost:${WEB_PORT}`,
    viewport: { width: 1366, height: 800 },
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    trace: "off",
  },
  webServer: PAKET
    ? []
    : [
        {
          command: `php -S 127.0.0.1:${API_PORT} -t backend`,
          url: `http://127.0.0.1:${API_PORT}/api/system/status`,
          env: { KASIRKU_CONFIG: configPath },
          reuseExistingServer: false,
          timeout: 30_000,
        },
        {
          command: `npx vite dev --port ${WEB_PORT} --strictPort`,
          url: `http://localhost:${WEB_PORT}/login`,
          env: { KASIRKU_API_TARGET: `http://127.0.0.1:${API_PORT}` },
          reuseExistingServer: false,
          timeout: 120_000,
        },
      ],
});
