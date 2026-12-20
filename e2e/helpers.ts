import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";

export const DB = "kasirku_e2e_test";
export const KASIR = { username: "kasir", password: "Kasir-Dev1" };
export const PEMILIK = { username: "pemilik", password: "Pemilik-Dev1", pin: "482915" };

const root = path.resolve(import.meta.dirname, "..");

/** Database tes dibuat ulang dari schema.sql + data contoh (seed-dev.php menolak database selain _dev/_test). */
export function resetDb() {
  execFileSync("php", [path.join(root, "backend", "tools", "seed-dev.php"), "--reset"], {
    stdio: "pipe",
    env: process.env,
  });
}

/** Jalankan SQL pada database tes; kembalikan hasil (tanpa judul kolom). */
export function sql(query: string): string {
  return execFileSync("mysql", ["-u", "root", "-N", "-B", "-e", query, DB], {
    encoding: "utf8",
  }).trim();
}

export const stockOf = (code: string) =>
  Number(sql(`SELECT stock FROM products WHERE code='${code}'`));
export const salesCount = () => Number(sql("SELECT COUNT(*) FROM sales"));

export async function login(page: Page, who: { username: string; password: string }) {
  await page.goto("/login");
  await fillLogin(page, who);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/kasir/);
}

/** Halaman dirender server lalu "hidup" di browser: isian sebelum itu terhapus, jadi isi ulang sampai tombol aktif. */
export async function fillLogin(page: Page, who: { username: string; password: string }) {
  await expect(async () => {
    await page.getByLabel("Username login").fill(who.username);
    await page.getByLabel("Password login").fill(who.password);
    await expect(page.getByRole("button", { name: "Masuk" })).toBeEnabled({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
}

export async function openShift(page: Page, cash = "100000") {
  await page.getByLabel("Modal awal laci").fill(cash);
  await page.getByRole("button", { name: "Buka Shift" }).click();
  await expect(page.getByLabel("Cari produk atau barcode")).toBeVisible();
}

export async function loginAndOpenShift(page: Page, who = KASIR) {
  await login(page, who);
  await openShift(page);
}

export const card = (page: Page, name: string): Locator =>
  page.locator(".product-card", { hasText: name });

export async function addProduct(page: Page, name: string) {
  await card(page, name).click();
  await expect(page.locator(".cart-item", { hasText: name })).toBeVisible();
}

export async function setQty(page: Page, productName: string, qty: string) {
  const box = page.getByLabel("Jumlah " + productName);
  await box.fill(qty);
  await box.press("Enter");
}

export const payButton = (page: Page) => page.locator(".cart-panel .pay-button");

/** Tunggu angka dari server selesai dihitung ulang (tombol bayar aktif), lalu kembalikan teks total. */
export async function settledTotal(page: Page): Promise<string> {
  await expect(payButton(page)).toBeEnabled();
  return (await page.locator(".total-pay strong").innerText()).trim();
}

export async function payCash(page: Page, received?: string) {
  await payButton(page).click();
  const dialog = page.getByRole("dialog", { name: "Pembayaran" });
  await expect(dialog).toBeVisible();
  if (received) await dialog.getByLabel("Uang diterima").fill(received);
  else await dialog.getByRole("button", { name: "Uang Pas" }).click();
  return dialog;
}

/** "Rp 10.000" -> 10000 */
export const rp = (s: string) => Number(s.replace(/[^\d]/g, ""));
