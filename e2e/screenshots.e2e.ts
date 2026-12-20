import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  addProduct,
  fillLogin,
  loginAndOpenShift,
  payButton,
  resetDb,
  setQty,
  settledTotal,
  sql,
} from "./helpers";

// Menghasilkan docs/screenshots/*.png dari aplikasi sungguhan (data contoh seed-dev.php).
const out = (name: string) => path.resolve(import.meta.dirname, "..", "docs", "screenshots", name);

test.use({ viewport: { width: 1366, height: 1000 } });
test.beforeEach(() => resetDb());

/** Foto layar yang rapi: toast sudah hilang, halaman di posisi paling atas. */
async function shot(page: Page, file: string) {
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: out(file) });
}

async function fillDemoCart(page: Page) {
  const kabel = "Kabel NYA 1x1,5 mm (Supreme)";
  const paku = "Paku 5 cm (curah)";
  const led = "Lampu LED 9 Watt Putih";
  await addProduct(page, kabel);
  await setQty(page, kabel, "2,5"); // desimal (meter)
  await addProduct(page, paku);
  await setQty(page, paku, "0,75"); // desimal (kg)
  await addProduct(page, led);
  await page.getByLabel("Satuan " + led).selectOption({ label: "dus (=12 pcs)" }); // satuan jual lain
  await settledTotal(page);
}

test("screenshot: login", async ({ page }) => {
  await page.goto("/login");
  await fillLogin(page, { username: "kasir", password: "" }).catch(() => undefined);
  await page.getByLabel("Username login").fill("");
  await expect(page.getByText("Selamat datang kembali")).toBeVisible();
  await shot(page, "01-login.png");
});

test("screenshot: kasir, PIN, bayar, struk 58mm dan 80mm", async ({ page }) => {
  await loginAndOpenShift(page);
  await shot(page, "00-buka-shift.png");
  await fillDemoCart(page);
  await shot(page, "02-kasir-keranjang.png");

  // modal PIN: diskon 20% melebihi batas kasir (5%)
  await page.getByLabel("Jenis diskon").selectOption("%");
  await page.getByLabel("Diskon transaksi").fill("20");
  await expect(page.getByText(/PIN Pemilik/).first()).toBeVisible();
  await expect(payButton(page)).toBeEnabled();
  await settledTotal(page);
  await payButton(page).click();
  const dialog = page.getByRole("dialog", { name: "Pembayaran" });
  await dialog.getByRole("button", { name: "Uang Pas" }).click();
  await dialog.getByLabel("PIN Pemilik").fill("482");
  await expect(dialog.getByLabel("PIN Pemilik")).toBeVisible();
  await shot(page, "03-modal-pin.png");
  await page.keyboard.press("Escape");

  // modal bayar normal (tanpa diskon)
  await page.getByLabel("Diskon transaksi").fill("");
  await settledTotal(page);
  await payButton(page).click();
  const pay = page.getByRole("dialog", { name: "Pembayaran" });
  await pay.getByLabel("Uang diterima").fill("250000");
  await expect(pay.getByText("Kembalian (pratinjau)")).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, "04-modal-bayar.png");

  // struk 58mm
  await pay.getByRole("button", { name: "Selesaikan Pembayaran" }).click();
  const done = page.getByRole("dialog", { name: "Pembayaran Berhasil" });
  await expect(done).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, "05-struk-58mm.png");
  await expect(page.locator(".thermal-receipt.paper-58mm")).toBeVisible();
  await page.getByRole("button", { name: "Transaksi Baru" }).click();

  // struk 80mm: Pemilik mengubah kertas struk di pengaturan, kasir memuat ulang
  sql("UPDATE settings SET v='80mm' WHERE k='paper'");
  await page.reload();
  await expect(page.getByLabel("Cari produk atau barcode")).toBeVisible();
  await fillDemoCart(page);
  await payButton(page).click();
  const pay2 = page.getByRole("dialog", { name: "Pembayaran" });
  await pay2.getByLabel("Uang diterima").fill("250000");
  await pay2.getByRole("button", { name: "Selesaikan Pembayaran" }).click();
  await expect(page.locator(".thermal-receipt.paper-80mm")).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, "06-struk-80mm.png");
});
