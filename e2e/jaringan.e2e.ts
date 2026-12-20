import { expect, test } from "@playwright/test";
import { PEMILIK, login, resetDb } from "./helpers";

test.beforeEach(() => resetDb());

// Bukti bahwa aplikasi hanya menghubungi domainnya sendiri: tidak ada font/CDN/analitik/pelaporan error ke luar.
test("Jaringan: semua permintaan browser hanya ke domain aplikasi sendiri", async ({
  page,
  baseURL,
}) => {
  const own = new URL(baseURL!).origin;
  const seen: string[] = [];
  page.on("request", (r) => {
    const u = r.url();
    if (u.startsWith("data:") || u.startsWith("blob:")) return;
    seen.push(u);
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await login(page, PEMILIK);
  for (const path of [
    "/",
    "/kasir",
    "/riwayat",
    "/produk",
    "/stok",
    "/pembelian",
    "/supplier",
    "/pelanggan",
    "/kas",
    "/shift",
    "/laporan",
    "/pengguna",
    "/pengaturan",
    "/audit",
    "/pembaruan",
  ]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(seen.length).toBeGreaterThan(30);
  const foreign = seen.filter((u) => new URL(u).origin !== own);
  expect(foreign, "permintaan ke luar domain: " + foreign.join(", ")).toEqual([]);
  // dan tidak ada kesalahan skrip yang tak tertangani di halaman mana pun
  expect(errors).toEqual([]);
});
