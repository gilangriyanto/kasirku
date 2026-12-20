import path from "node:path";
import { expect, test } from "@playwright/test";
import { PEMILIK, login, resetDb, sql } from "./helpers";

// Template untuk client (docs/template-data) harus benar-benar bisa diimpor apa adanya.
const tpl = (f: string) => path.resolve(import.meta.dirname, "..", "docs", "template-data", f);

test.beforeEach(() => resetDb());

test("Template data client: produk (stok awal), pelanggan (bon awal), supplier (hutang awal) bisa diimpor lewat layar", async ({
  page,
}) => {
  await login(page, PEMILIK);
  const sales0 = sql("SELECT COUNT(*) FROM sales WHERE is_opening = 0");
  const cash0 = sql("SELECT COUNT(*) FROM cash_entries");

  // produk
  await page.goto("/produk");
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("File CSV produk").setInputFiles(tpl("produk.csv"));
  await expect(page.getByRole("button", { name: "Simpan 3 produk" })).toBeEnabled();
  await page.getByRole("button", { name: "Simpan 3 produk" }).click();
  await expect(page.getByText("3 produk baru")).toBeVisible();
  expect(
    sql(
      "SELECT COUNT(*) FROM stock_movements WHERE type='initial' AND note='Stok awal' AND product_id IN (SELECT id FROM products WHERE code IN ('KBL-NYM-2X15','MCB-16A-1P','PKU-BTN-2'))",
    ),
  ).toBe("3");
  expect(sql("SELECT stock FROM products WHERE code='PKU-BTN-2'")).toBe("12.500");

  // pelanggan dengan bon awal
  await page.goto("/pelanggan");
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("File CSV pelanggan").setInputFiles(tpl("pelanggan.csv"));
  await expect(page.getByRole("button", { name: "Simpan 3 baris" })).toBeEnabled();
  await expect(page.getByText("Rp 1.850.000").first()).toBeVisible();
  await page.getByRole("button", { name: "Simpan 3 baris" }).click();
  await expect(page.getByText("Saldo awal 2 faktur")).toBeVisible();
  expect(sql("SELECT SUM(total) FROM sales WHERE is_opening = 1 AND method='bon'")).toBe("1850000");

  // supplier dengan hutang awal
  await page.goto("/supplier");
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("File CSV supplier").setInputFiles(tpl("supplier.csv"));
  await expect(page.getByRole("button", { name: "Simpan 3 baris" })).toBeEnabled();
  await page.getByRole("button", { name: "Simpan 3 baris" }).click();
  await expect(page.getByText("Saldo awal 2 faktur")).toBeVisible();
  expect(sql("SELECT SUM(total) FROM purchases WHERE is_opening = 1 AND status='tempo'")).toBe(
    "14300000",
  );

  // tidak ada efek ke penjualan dan kas
  expect(sql("SELECT COUNT(*) FROM sales WHERE is_opening = 0")).toBe(sales0);
  expect(sql("SELECT COUNT(*) FROM cash_entries")).toBe(cash0);

  // saldo tampil di daftar dan dibayar lewat layar normal
  await page.goto("/pelanggan");
  await page.getByLabel("Cari pelanggan").fill("Pak Budi Teknik");
  await expect(page.getByRole("row", { name: /Pak Budi Teknik/ })).toContainText("1.500.000");

  // impor kedua ditolak (tidak menggandakan saldo)
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("File CSV pelanggan").setInputFiles(tpl("pelanggan.csv"));
  await expect(page.getByText("sudah punya saldo awal").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Simpan/ })).toBeDisabled();
  expect(sql("SELECT SUM(total) FROM sales WHERE is_opening = 1 AND method='bon'")).toBe("1850000");
});
