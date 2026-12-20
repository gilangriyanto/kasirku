import { expect, test } from "@playwright/test";
import { KASIR, PEMILIK, login, openShiftApi, productId, resetDb, shot, sql } from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1100 } });

test("Dashboard: semua angka dari server (hari ini WIB), void tidak dihitung, top 5 berlabel periode, stok menipis", async ({
  page,
}) => {
  const k = await openShiftApi(KASIR);
  const mcb = productId("MCB-1P-10");
  const a = await k.post("sales", {
    method: "cash",
    received: 500000,
    items: [{ product_id: mcb, qty: "3" }],
  }); // 3 x 52.000 = 156.000
  const b = await k.post("sales", {
    method: "cash",
    received: 500000,
    items: [{ product_id: mcb, qty: "1" }],
  }); // akan di-void
  const o = await openShiftApi(PEMILIK, 0);
  await o.post(`sales/${b.id}/void`, { reason: "Salah input" });
  // buat stok menipis: kabel minimum > stok
  await o.post("stock/adjust", {
    product_id: productId("LKB-ISO"),
    qty: "-69",
    reason: "uji stok menipis",
  });

  await login(page, PEMILIK);
  await page.goto("/");
  const total = Number(sql("SELECT SUM(total) FROM sales WHERE status='completed'"));
  expect(total).toBe(a.total);
  await expect(page.locator(".stat-card", { hasText: "Penjualan Bersih Hari Ini" })).toContainText(
    "Rp " + a.total.toLocaleString("id-ID"),
  );
  await expect(page.locator(".stat-card", { hasText: "Transaksi Hari Ini" })).toContainText("1");
  await expect(page.locator(".stat-card", { hasText: "Transaksi Hari Ini" })).toContainText(
    "1 transaksi dibatalkan",
  );
  await expect(page.locator(".stat-card", { hasText: "Stok Menipis" })).not.toContainText(
    /^Stok Menipis\s*0/,
  );
  await expect(page.locator(".best-products")).toContainText("7 hari terakhir (");
  await expect(page.locator(".best-products")).toContainText("MCB 1 Phase 10A");
  await expect(page.locator(".recent-sales")).toContainText(a.invoice_no);
  // tanggal tampil WIB
  const wib = new Date().toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });
  await expect(page.locator(".date-pill")).toContainText(wib);
  await shot(page, "30-dasbor.png");

  await page.getByLabel("Periode grafik").selectOption("30");
  await expect(page.locator(".best-products")).toContainText("30 hari terakhir (");
});

test("Dashboard: Kasir tidak bisa membuka dan API menolak; server mati menampilkan pesan dan Coba lagi", async ({
  page,
}) => {
  await login(page, KASIR);
  await page.goto("/");
  await expect.poll(() => new URL(page.url()).pathname).not.toBe("/");
  await page.context().clearCookies();
  await login(page, PEMILIK);
  await page.route("**/api/dashboard**", (r) => r.abort());
  await page.goto("/");
  // Ada dua pesan sah: spanduk global "Koneksi ke server terputus" dan pesan di halaman. Cek pesan halaman.
  await expect(page.locator(".form-error[role='alert']")).toBeVisible();
  await expect(page.getByRole("button", { name: "Coba lagi" })).toBeVisible();
});
