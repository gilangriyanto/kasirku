/* eslint-disable @typescript-eslint/no-explicit-any -- jawaban API dipakai longgar di tes */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, request as pwRequest, type Locator, type Page } from "@playwright/test";

export const DB = "kasirku_e2e_test";
export const KASIR = { username: "kasir", password: "Kasir-Dev1" };
export const PEMILIK = { username: "pemilik", password: "Pemilik-Dev1", pin: "482915" };

const root = path.resolve(import.meta.dirname, "..");

/** Mode paket: E2E_BASE_URL menunjuk ke hasil build yang disajikan Apache (SPA + API satu alamat). */
export const API_BASE = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:8188";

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

/** Foto layar yang rapi: toast sudah hilang, halaman di posisi paling atas. Disimpan ke docs/screenshots. */
export async function shot(page: Page, file: string) {
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(root, "docs", "screenshots", file) });
}

export const idOf = (table: string, col: string, val: string) =>
  Number(sql(`SELECT id FROM ${table} WHERE ${col}='${val}'`));
export const productId = (code: string) => idOf("products", "code", code);
export const customerId = (name: string) =>
  Number(sql(`SELECT id FROM customers WHERE name LIKE '${name}%' LIMIT 1`));

/** Klien API langsung (tanpa browser) untuk menyiapkan data uji lewat backend asli. */
export async function apiAs(who: { username: string; password: string }) {
  const ctx = await pwRequest.newContext({ baseURL: API_BASE });
  const login = await ctx.post("/api/auth/login", { data: who });
  const csrf = (await login.json()).data.user.csrf as string;
  let n = 0;
  const call = async <T = any>(method: "GET" | "POST", url: string, data?: unknown): Promise<T> => {
    const res =
      method === "GET"
        ? await ctx.get("/api/" + url)
        : await ctx.post("/api/" + url, {
            data: data ?? {},
            headers: {
              "X-CSRF-Token": csrf,
              "Idempotency-Key": `e2e-${Date.now()}-${++n}-${Math.random().toString(36).slice(2, 8)}`,
            },
          });
    const body = await res.json();
    if (!res.ok()) throw new Error(`${method} ${url} -> ${res.status()}: ${body.error}`);
    return body.data as T;
  };
  return {
    get: <T = any>(u: string) => call<T>("GET", u),
    post: <T = any>(u: string, d?: unknown) => call<T>("POST", u, d),
    dispose: () => ctx.dispose(),
  };
}

/** Pemilik/kasir membuka shift lewat API (diperlukan untuk transaksi, kas tunai, dll.). */
export async function openShiftApi(who: { username: string; password: string }, cash = 100000) {
  const a = await apiAs(who);
  await a.post("shifts/open", { opening_cash: cash });
  return a;
}
