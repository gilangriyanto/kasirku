import { execFileSync } from "node:child_process";

// Pastikan database tes ada (nama WAJIB berakhiran _test). Isinya dibuat ulang oleh resetDb() di tiap tes.
export default function globalSetup() {
  execFileSync(
    "mysql",
    [
      "-u",
      "root",
      "-e",
      "CREATE DATABASE IF NOT EXISTS kasirku_e2e_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;",
    ],
    { stdio: "inherit" },
  );
}
