import { expect, test } from "@playwright/test";
import {
  KASIR,
  addProduct,
  loginAndOpenShift,
  login,
  fillLogin,
  payButton,
  resetDb,
  setQty,
  settledTotal,
  sql,
} from "./helpers";

test.beforeEach(() => resetDb());

test("login salah ditolak dengan pesan Indonesia; tanpa akun demo di layar login", async ({
  page,
}) => {
  await page.goto("/login");
  await expect(page.getByText("Pemilik / Pemilik123")).toHaveCount(0);
  await expect(page.getByText("Toko Listrik Contoh")).toBeVisible(); // nama toko dari server, bukan hardcode
  await fillLogin(page, { username: "kasir", password: "salah-salah" });
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("password sementara wajib diganti pada login pertama", async ({ page }) => {
  sql("UPDATE users SET must_change_password=1 WHERE username='kasir'");
  await page.goto("/login");
  await fillLogin(page, KASIR);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByRole("heading", { name: "Ganti password" })).toBeVisible();
  await page.goto("/kasir"); // tidak bisa menghindari layar ganti password
  await expect(page.getByRole("heading", { name: "Ganti password" })).toBeVisible();
  await page.getByLabel("Password saat ini").fill(KASIR.password);
  await page.getByLabel("Password baru", { exact: true }).fill("KasirBaru-2026");
  await page.getByLabel("Ulangi password baru").fill("KasirBaru-2026");
  await page.getByRole("button", { name: "Simpan Password Baru" }).click();
  await expect(page.getByLabel("Modal awal laci")).toBeVisible();
  expect(sql("SELECT must_change_password FROM users WHERE username='kasir'")).toBe("0");
});

test("logout mengembalikan ke login; halaman Kasir tidak bisa dibuka tanpa login", async ({
  page,
}) => {
  await login(page, KASIR);
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/kasir");
  await expect(page).toHaveURL(/\/login/);
});

test("refresh dengan keranjang terisi: isi keranjang tetap ada", async ({ page }) => {
  const kabel = "Kabel NYM 2x1,5 mm (Eterna)";
  await loginAndOpenShift(page);
  await addProduct(page, kabel);
  await setQty(page, kabel, "2,5");
  await addProduct(page, "Lampu LED 9 Watt Putih");
  const before = await settledTotal(page);

  await page.reload();
  await expect(page.locator(".cart-item")).toHaveCount(2);
  await expect(page.getByLabel("Jumlah " + kabel)).toHaveValue("2,5");
  expect(await settledTotal(page)).toBe(before);
});

test("sesi habis di tengah transaksi: kembali ke login, keranjang tetap ada setelah masuk lagi", async ({
  page,
}) => {
  const kabel = "Kabel NYM 2x1,5 mm (Eterna)";
  await loginAndOpenShift(page);
  await addProduct(page, kabel);
  await setQty(page, kabel, "3");
  await settledTotal(page);

  sql("DELETE FROM sessions"); // sesi di server hilang/kedaluwarsa
  await payButton(page).click();

  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText("Sesi Anda berakhir")).toBeVisible();

  await fillLogin(page, KASIR);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/kasir/);
  await expect(page.locator(".cart-item")).toHaveCount(1);
  await expect(page.getByLabel("Jumlah " + kabel)).toHaveValue("3");
  await settledTotal(page);
  expect(sql("SELECT COUNT(*) FROM sales")).toBe("0");
});

test("keranjang kasir tidak bocor ke pengguna lain di perangkat yang sama", async ({ page }) => {
  await loginAndOpenShift(page);
  await addProduct(page, "Lakban Isolasi");
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/login/);
  await login(page, { username: "pemilik", password: "Pemilik-Dev1" });
  await expect(page.locator(".cart-item")).toHaveCount(0);
});
