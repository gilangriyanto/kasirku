import { expect, test } from "@playwright/test";
import {
  KASIR,
  PEMILIK,
  addProduct,
  card,
  loginAndOpenShift,
  payButton,
  payCash,
  resetDb,
  rp,
  salesCount,
  settledTotal,
  setQty,
  sql,
  stockOf,
} from "./helpers";

// Skenario docs/UJI-TOKO.md lewat layar Kasir sungguhan, backend PHP asli, database kasirku_e2e_test.
test.beforeEach(() => resetDb());

async function finishSale(page: import("@playwright/test").Page, received?: string) {
  const dialog = await payCash(page, received);
  await dialog.getByRole("button", { name: "Selesaikan Pembayaran" }).click();
  await expect(page.getByRole("dialog", { name: "Pembayaran Berhasil" })).toBeVisible();
  await page.getByRole("button", { name: "Transaksi Baru" }).click();
}

test("UJI-TOKO 1: kabel 2,5 meter lalu 1 roll; stok benar dalam satuan dasar", async ({ page }) => {
  const name = "Kabel NYA 1x1,5 mm (Supreme)";
  await loginAndOpenShift(page);
  expect(stockOf("KBL-NYA-15")).toBe(600);

  // 2,5 meter (qty desimal diizinkan untuk kabel)
  await addProduct(page, name);
  await setQty(page, name, "2,5");
  expect(rp(await settledTotal(page))).toBe(10000); // 2,5 m x Rp4.000
  await finishSale(page);
  expect(stockOf("KBL-NYA-15")).toBe(597.5);

  // 1 roll (= 100 m): satuan jual diganti, stok berkurang 100 m
  await addProduct(page, name);
  await page.getByLabel("Satuan " + name).selectOption({ label: "roll (=100 m)" });
  const total = rp(await settledTotal(page));
  expect(total).toBe(360000); // 100 m x harga grosir Rp3.600 (dihitung server)
  await finishSale(page);
  expect(stockOf("KBL-NYA-15")).toBe(497.5);
  expect(sql("SELECT COUNT(*) FROM sale_items")).toBe("2");
});

test("UJI-TOKO 1b: produk tanpa desimal menolak 1,5 dengan pesan jelas", async ({ page }) => {
  const name = "MCB 1 Phase 10A (Schneider)";
  await loginAndOpenShift(page);
  await addProduct(page, name);
  await setQty(page, name, "1,5");
  await expect(
    page.getByRole("alert").filter({ hasText: "hanya dapat dijual dalam jumlah bulat" }),
  ).toBeVisible();
  expect(salesCount()).toBe(0);
});

test("UJI-TOKO 2: paku 0,75 kg; total dan pembulatan dari server", async ({ page }) => {
  const name = "Paku 5 cm (curah)";
  await loginAndOpenShift(page);
  await addProduct(page, name);
  await setQty(page, name, "0,75");
  expect(rp(await settledTotal(page))).toBe(16500); // 0,75 x 22.000 = 16.500 (kelipatan Rp500)
  await finishSale(page);
  expect(stockOf("PKU-5CM")).toBe(44.25);
  expect(sql("SELECT total FROM sales")).toBe("16500");
});

test("UJI-TOKO 3: beli 12 pcs, harga grosir tingkat terpakai otomatis", async ({ page }) => {
  const name = "MCB 1 Phase 10A (Schneider)";
  await loginAndOpenShift(page);
  await addProduct(page, name);
  expect(rp(await settledTotal(page))).toBe(52000); // 1 pcs harga biasa
  await setQty(page, name, "12");
  await expect(page.locator(".cart-item", { hasText: "harga grosir" })).toBeVisible();
  expect(rp(await settledTotal(page))).toBe(564000); // 12 x 47.000
  await finishSale(page);
  expect(sql("SELECT unit_price FROM sale_items")).toBe("47000");
});

test("UJI-TOKO 5: tombol bayar ditekan dua kali tercatat sekali", async ({ page }) => {
  await loginAndOpenShift(page);
  await addProduct(page, "Lakban Isolasi");
  await settledTotal(page);
  const dialog = await payCash(page);
  await dialog.getByRole("button", { name: "Selesaikan Pembayaran" }).dblclick();
  await expect(page.getByRole("dialog", { name: "Pembayaran Berhasil" })).toBeVisible();
  expect(salesCount()).toBe(1);
  expect(stockOf("LKB-ISO")).toBe(69);
});

test("UJI-TOKO 5b: koneksi putus SETELAH server mencatat; 'Coba lagi' memakai kunci sama, tercatat sekali", async ({
  page,
}) => {
  await loginAndOpenShift(page);
  await addProduct(page, "Lakban Isolasi");
  await settledTotal(page);

  const keys: string[] = [];
  await page.route("**/api/sales", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    keys.push(route.request().headers()["idempotency-key"] ?? "");
    if (keys.length === 1) {
      await route.fetch(); // server memproses dan mencatat...
      return route.abort("connectionreset"); // ...tetapi jawabannya tidak sampai ke kasir
    }
    return route.continue();
  });

  const dialog = await payCash(page);
  await dialog.getByRole("button", { name: "Selesaikan Pembayaran" }).click();
  const retry = dialog.getByRole("button", { name: /Coba lagi/ });
  await expect(retry).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("Tidak dapat terhubung");
  expect(salesCount()).toBe(1); // sudah tercatat di server walau kasir belum tahu

  await retry.click();
  await expect(page.getByRole("dialog", { name: "Pembayaran Berhasil" })).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  expect(salesCount()).toBe(1);
  expect(stockOf("LKB-ISO")).toBe(69);
});

test("UJI-TOKO 5c: API gagal sebelum sampai server; 'Coba lagi' berhasil, tercatat sekali", async ({
  page,
}) => {
  await loginAndOpenShift(page);
  await addProduct(page, "Lakban Isolasi");
  await settledTotal(page);

  let n = 0;
  const keys: string[] = [];
  await page.route("**/api/sales", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    keys.push(route.request().headers()["idempotency-key"] ?? "");
    if (++n === 1) return route.abort("internetdisconnected");
    return route.continue();
  });

  const dialog = await payCash(page);
  await dialog.getByRole("button", { name: "Selesaikan Pembayaran" }).click();
  await expect(dialog.getByRole("button", { name: /Coba lagi/ })).toBeVisible();
  expect(salesCount()).toBe(0);
  await dialog.getByRole("button", { name: /Coba lagi/ }).click();
  await expect(page.getByRole("dialog", { name: "Pembayaran Berhasil" })).toBeVisible();
  expect(keys[1]).toBe(keys[0]);
  expect(salesCount()).toBe(1);
});

test("UJI-TOKO 9: diskon di atas batas kasir butuh PIN Pemilik; PIN salah ditolak server", async ({
  page,
}) => {
  const name = "MCB 1 Phase 10A (Schneider)";
  await loginAndOpenShift(page);
  await addProduct(page, name);
  await page.getByLabel("Jenis diskon").selectOption("%");
  await page.getByLabel("Diskon transaksi").fill("20");
  await expect(page.getByText(/PIN Pemilik/).first()).toBeVisible();

  await payButton(page).click();
  const dialog = page.getByRole("dialog", { name: "Pembayaran" });
  await dialog.getByRole("button", { name: "Uang Pas" }).click();
  const submit = dialog.getByRole("button", { name: "Selesaikan Pembayaran" });
  await expect(submit).toBeDisabled(); // tanpa PIN tidak bisa

  await dialog.getByLabel("PIN Pemilik").fill("111222");
  await submit.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(salesCount()).toBe(0);

  await dialog.getByLabel("PIN Pemilik").fill(PEMILIK.pin);
  await submit.click();
  await expect(page.getByRole("dialog", { name: "Pembayaran Berhasil" })).toBeVisible();
  expect(salesCount()).toBe(1);
  expect(
    sql("SELECT COUNT(*) FROM audit_log WHERE action LIKE '%pin%' OR action LIKE '%discount%'"),
  ).not.toBe("");
});

test("UJI-TOKO 9b: kasir membuka halaman Pemilik lewat URL ditolak", async ({ page }) => {
  await loginAndOpenShift(page);
  for (const url of ["/pembaruan", "/pengguna", "/pengaturan", "/laporan", "/produk", "/kas"]) {
    await page.goto(url);
    await expect(page).toHaveURL(/\/kasir/);
    await expect(page.getByRole("heading", { name: "Pembaruan Database" })).toHaveCount(0);
  }
  // menu kasir tidak memuat menu Pemilik
  await expect(page.getByRole("link", { name: /Pengguna/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Pembaruan Database/ })).toHaveCount(0);
});

test("UJI-TOKO 9c: kasir memanggil API Pemilik langsung ditolak server (403)", async ({ page }) => {
  await loginAndOpenShift(page);
  const me = await (await page.request.get("/api/auth/me")).json();
  const headers = {
    "X-CSRF-Token": me.data.user.csrf as string,
    "Idempotency-Key": "uji-toko-9c-" + Date.now(),
    "Content-Type": "application/json",
  };
  for (const [url, data] of [
    ["/api/products", { code: "X1", name: "Barang gelap", price: 1000 }],
    ["/api/users", { name: "Kasir Baru", username: "kasirbaru", role: "owner" }],
    ["/api/settings", { store_name: "Dibajak" }],
  ] as const) {
    const res = await page.request.post(url, { headers, data });
    expect(res.status(), url).toBe(403);
  }
  expect(sql("SELECT v FROM settings WHERE k='store_name'")).toBe("Toko Listrik Contoh");
});
