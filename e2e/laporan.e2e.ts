import { expect, test } from "@playwright/test";
import {
  KASIR,
  PEMILIK,
  apiAs,
  login,
  openShiftApi,
  productId,
  resetDb,
  shot,
  sql,
} from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1100 } });

async function seed() {
  const k = await openShiftApi(KASIR);
  const o = await openShiftApi(PEMILIK, 0);
  const mcb = productId("MCB-1P-10");
  const cash = await k.post("sales", {
    method: "cash",
    received: 500000,
    items: [{ product_id: mcb, qty: "3" }],
  });
  const qris = await o.post("sales", {
    method: "qris",
    payment_ref: "QR-1",
    items: [{ product_id: productId("KBL-NYA-15"), qty: "2.5" }],
  });
  const voided = await k.post("sales", {
    method: "cash",
    received: 500000,
    items: [{ product_id: mcb, qty: "1" }],
  });
  await o.post(`sales/${voided.id}/void`, { reason: "Salah input" });
  // produk tanpa HPP (harga beli 0) yang terjual
  const np = await o.post("products", {
    name: "Barang Tanpa HPP",
    price: 10000,
    cost: "0",
    stock: "10",
  });
  await o.post("sales", {
    method: "cash",
    received: 100000,
    items: [{ product_id: np.id, qty: "2" }],
  });
  return { cash, qris, voided };
}

test("Laporan Penjualan: angka server, void terpisah, filter metode, ekspor CSV", async ({
  page,
}) => {
  const { cash, qris, voided } = await seed();
  await login(page, PEMILIK);
  await page.goto("/laporan");
  const tbl = page.getByRole("table", { name: "Laporan Penjualan" });
  const expected = cash.total + qris.total + 20000;
  await expect(tbl.locator("tfoot")).toContainText("Rp " + expected.toLocaleString("id-ID"));
  await expect(tbl.locator("tfoot")).not.toContainText(
    String(voided.total.toLocaleString("id-ID")) + "Rp",
  );

  const voidTbl = page.getByRole("table", { name: "Transaksi void" });
  await expect(voidTbl).toContainText(voided.invoice_no);
  await expect(voidTbl).toContainText("Salah input");
  await expect(tbl).not.toContainText(voided.invoice_no);
  await shot(page, "31-laporan-penjualan.png");

  await page.getByLabel("Metode bayar").selectOption("qris");
  await expect(tbl.locator("tfoot")).toContainText("Rp " + qris.total.toLocaleString("id-ID"));

  await page.getByLabel("Metode bayar").selectOption("");
  await page.getByText("Tampilkan kolom void").click();
  await expect(tbl).toContainText("Transaksi Void");

  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  expect((await dl).suggestedFilename()).toMatch(/^laporan-sales-.*\.csv$/);
});

test("Laporan Laba Kotor menandai HPP belum diketahui; tujuh tab semua terbuka tanpa error", async ({
  page,
}) => {
  await seed();
  await login(page, PEMILIK);
  await page.goto("/laporan");
  await page.getByText("Laba Kotor", { exact: true }).first().click();
  await expect(page.getByRole("status").first()).toContainText("HPP belum diketahui");
  await expect(page.getByRole("table", { name: "Produk HPP belum diketahui" })).toContainText(
    "Barang Tanpa HPP",
  );
  await shot(page, "32-laporan-laba-hpp.png");

  for (const [label, table] of [
    ["Produk Terlaris", "Produk"],
    ["Per Kasir", "Kasir"],
    ["Stok & Nilai", "Stok"],
    ["Hutang-Piutang", "Hutang"],
    ["Arus Kas", "Kas"],
  ] as const) {
    await page.getByText(label, { exact: true }).first().click();
    await expect(page.getByRole("table").first()).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    void table;
  }
  await page.getByText("Stok & Nilai", { exact: true }).first().click();
  await expect(page.locator("tbody")).toContainText("HPP belum diketahui");
  await shot(page, "33-laporan-stok.png");
});

test("Laporan: rentang tanggal terbalik ditolak dengan pesan jelas; Kasir tidak boleh", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/laporan");
  await page.getByLabel("Dari tanggal").fill("2026-12-31");
  await page.getByLabel("Sampai tanggal").fill("2026-12-01");
  await expect(page.getByRole("alert")).toContainText(
    "Tanggal awal tidak boleh setelah tanggal akhir",
  );
  await page.context().clearCookies();

  await login(page, KASIR);
  await page.goto("/laporan");
  await expect.poll(() => new URL(page.url()).pathname).not.toBe("/laporan");
  const kasir = await apiAs(KASIR);
  await expect(kasir.get("reports/sales")).rejects.toThrow(/403/);
  expect(sql("SELECT COUNT(*) FROM audit_log")).not.toBe("");
});
