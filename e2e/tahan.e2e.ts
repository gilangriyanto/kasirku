import { expect, test } from "@playwright/test";
import {
  addProduct,
  loginAndOpenShift,
  resetDb,
  settledTotal,
  shot,
  sql,
  stockOf,
} from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 900 } });

test("Tahan transaksi: stok tidak berkurang, bisa dilanjutkan lalu dibayar; pintasan F2 dan F9", async ({
  page,
}) => {
  await loginAndOpenShift(page);
  await page.goto("/kasir");
  const name = "Kabel NYM 2x1,5 mm";

  // F2 memfokuskan pencarian (tunggu halaman siap dulu)
  await expect(page.locator(".product-card").first()).toBeVisible();
  await page.keyboard.press("F2");
  await expect(page.getByLabel("Cari produk atau barcode")).toBeFocused();

  await addProduct(page, name);
  const stokAwal = stockOf("KBL-NYM-215");
  await page.getByRole("button", { name: "Tahan Transaksi" }).click();
  await expect(page.locator(".cart-item")).toHaveCount(0);
  expect(sql("SELECT COUNT(*) FROM held_carts")).toBe("1");
  expect(stockOf("KBL-NYM-215")).toBe(stokAwal);

  // lanjutkan dari daftar tahanan
  await page.getByRole("button", { name: /Transaksi Ditahan \(1\)/ }).click();
  const dlg = page.getByRole("dialog", { name: "Transaksi Ditahan" });
  await shot(page, "41-tahan.png");
  await dlg.getByRole("button", { name: "Lanjutkan" }).click();
  await expect(page.locator(".cart-item", { hasText: name })).toBeVisible();

  // F9 membuka pembayaran
  await settledTotal(page);
  await page.keyboard.press("F9");
  const pay = page.getByRole("dialog", { name: "Pembayaran" });
  await expect(pay).toBeVisible();
  await pay.getByRole("button", { name: "Uang Pas" }).click();
  await pay
    .getByRole("button", { name: /Bayar|Selesaikan|Proses/ })
    .last()
    .click();
  await expect(page.getByText(/Struk|Transaksi berhasil|Selesai/).first()).toBeVisible();
  expect(sql("SELECT COUNT(*) FROM held_carts")).toBe("0");
  expect(sql("SELECT COUNT(*) FROM sales")).toBe("1");
});
