import { expect, test, type Page } from "@playwright/test";
import {
  KASIR,
  addProduct,
  payCash,
  loginAndOpenShift,
  resetDb,
  setQty,
  settledTotal,
  shot,
  sql,
} from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1000 } });

async function pickCustomer(page: Page, name: string) {
  await page.getByRole("button", { name: "Pilih pelanggan" }).click();
  const dlg = page.getByRole("dialog").first();
  await dlg.getByLabel("Cari pelanggan").fill(name);
  await expect(dlg.getByText(name)).toBeVisible();
  // Tunggu hasil pencarian tersaring (daftar lengkap masih tampil sesaat); tanpa ini bisa memilih pelanggan lain.
  await expect(dlg.getByRole("button", { name: "Pilih" })).toHaveCount(1);
  await dlg.getByRole("button", { name: "Pilih" }).first().click();
  await expect(dlg).toBeHidden();
}

// Seed: grup Teknisi 10%. NYM 2x1,5 harga 7.500; grosir >=100 = 6.700; grup 10% = 6.750.
test("Pelanggan Teknisi di layar Kasir mendapat potongan grup; harga grosir yang lebih murah menang", async ({
  page,
}) => {
  await loginAndOpenShift(page, KASIR);
  await addProduct(page, "Kabel NYM 2x1,5 mm (Eterna)");

  // tanpa pelanggan: harga normal
  await setQty(page, "Kabel NYM 2x1,5 mm (Eterna)", "5");
  expect(await settledTotal(page)).toContain("37.500");

  // Teknisi: 5 m -> 10% = 6.750 per meter = 33.750, dibulatkan server ke 34.000
  await pickCustomer(page, "Pak Budi");
  await expect(page.locator(".cart-item")).toContainText("diskon grup");
  await expect(page.locator(".cart-item")).toContainText("Rp 6.750");
  expect(await settledTotal(page)).toContain("34.000");
  await shot(page, "29-kasir-diskon-grup.png");

  // 100 m: harga grosir 6.700 lebih murah dari diskon grup 6.750 -> grosir, tidak ditumpuk
  await setQty(page, "Kabel NYM 2x1,5 mm (Eterna)", "100");
  await expect(page.locator(".cart-item")).toContainText("harga grosir");
  await expect(page.locator(".cart-item")).toContainText("Rp 6.700");
  expect(await settledTotal(page)).toContain("670.000");

  // kasir tidak butuh PIN untuk diskon grup (tidak dihitung ke batas diskon kasir) dan transaksi tersimpan dengan snapshot grup
  await setQty(page, "Kabel NYM 2x1,5 mm (Eterna)", "5");
  expect(await settledTotal(page)).toContain("34.000");
  const dlg = await payCash(page);
  await dlg.getByRole("button", { name: "Selesaikan Pembayaran" }).click();
  await expect(page.getByRole("dialog", { name: "Pembayaran Berhasil" })).toBeVisible();
  expect(sql("SELECT price_group FROM sales ORDER BY id DESC LIMIT 1")).toBe("teknisi");
  expect(sql("SELECT price_source FROM sale_items ORDER BY id DESC LIMIT 1")).toBe("group");
  expect(sql("SELECT group_discount FROM sale_items ORDER BY id DESC LIMIT 1")).toBe("3750");
  expect(sql("SELECT discount FROM sales ORDER BY id DESC LIMIT 1")).toBe("0");
});
