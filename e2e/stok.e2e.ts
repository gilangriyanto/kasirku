import { expect, test } from "@playwright/test";
import {
  KASIR,
  PEMILIK,
  login,
  openShiftApi,
  productId,
  resetDb,
  shot,
  sql,
  stockOf,
  API_BASE,
} from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1000 } });

test("Stok: daftar stok, filter menipis, penyesuaian manual dengan alasan, mutasi tercatat", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/stok");
  await expect(page.locator("tbody tr")).toHaveCount(15);
  await shot(page, "17-stok-saat-ini.png");

  const before = Number(stockOf("MCB-1P-10"));
  await page.getByRole("button", { name: "Penyesuaian Stok Manual" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Cari produk untuk disesuaikan").fill("MCB-1P-10");
  await expect(dlg.getByRole("combobox", { name: "Produk" }).locator("option")).toHaveCount(2);
  await dlg.getByRole("combobox", { name: "Produk" }).selectOption({ index: 1 });
  await dlg.getByLabel("Jumlah penyesuaian").fill("-2");

  // jalur gagal: alasan kosong
  await dlg.getByRole("button", { name: "Simpan Penyesuaian" }).click();
  await expect(dlg).toContainText("Alasan penyesuaian wajib diisi");
  expect(Number(stockOf("MCB-1P-10"))).toBe(before);

  await dlg.getByLabel("Alasan penyesuaian").fill("Barang rusak");
  await dlg.getByRole("button", { name: "Simpan Penyesuaian" }).click();
  await expect(dlg).toBeHidden();
  expect(Number(stockOf("MCB-1P-10"))).toBe(before - 2);

  await page
    .getByRole("tab", { name: "Mutasi Stok" })
    .click()
    .catch(() => page.getByText("Mutasi Stok", { exact: true }).first().click());
  await expect(page.locator("tbody")).toContainText("Barang rusak");
  await expect(page.locator("tbody")).toContainText("-2");
  await shot(page, "18-stok-mutasi.png");
  expect(sql("SELECT COUNT(*) FROM audit_log WHERE action='stock_adjust'")).toBe("1");
});

test("Stok: penyesuaian yang membuat stok minus ditolak dengan pesan jelas", async ({ page }) => {
  await login(page, PEMILIK);
  await page.goto("/stok");
  const before = Number(stockOf("MCB-1P-10"));
  await page.getByRole("button", { name: "Penyesuaian Stok Manual" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Cari produk untuk disesuaikan").fill("MCB-1P-10");
  await expect(dlg.getByRole("combobox", { name: "Produk" }).locator("option")).toHaveCount(2);
  await dlg.getByRole("combobox", { name: "Produk" }).selectOption({ index: 1 });
  await dlg.getByLabel("Jumlah penyesuaian").fill("-99999");
  await dlg.getByLabel("Alasan penyesuaian").fill("uji");
  await dlg.getByRole("button", { name: "Simpan Penyesuaian" }).click();
  await expect(dlg.locator(".form-error")).toContainText("minus");
  expect(Number(stockOf("MCB-1P-10"))).toBe(before);
});

test("UJI-TOKO 12: opname dengan penjualan saat menghitung, stok akhir = stok sekarang + selisih", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/stok");
  await page.getByText("Stok Opname", { exact: true }).first().click();
  await page.getByRole("button", { name: "Sesi Opname Baru" }).click();
  await page.getByRole("button", { name: "Mulai Opname" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toContainText("Opname OP-");

  const snapshot = Number(stockOf("MCB-1P-10"));
  // penjualan terjadi saat menghitung
  const k = await openShiftApi(KASIR);
  await k.post("sales", {
    method: "cash",
    received: 500000,
    items: [{ product_id: productId("MCB-1P-10"), qty: "3" }],
  });
  expect(Number(stockOf("MCB-1P-10"))).toBe(snapshot - 3);

  // hitungan fisik: 2 lebih sedikit dari acuan (hilang/rusak)
  await dlg.getByLabel("Cari produk dalam opname").fill("MCB-1P-10");
  const row = dlg.locator("tbody tr").first();
  await row.getByRole("textbox", { name: /^Fisik/ }).fill(String(snapshot - 2));
  await expect(row).toContainText(String(snapshot)); // data lama sebelum dimuat ulang
  await dlg.getByRole("button", { name: "Muat ulang" }).click();
  await expect(row.locator("td").nth(2)).toContainText(String(snapshot - 3));
  await expect(row.getByRole("textbox", { name: /^Fisik/ })).toHaveValue(String(snapshot - 2)); // isian tidak hilang
  await shot(page, "19-stok-opname.png");
  await dlg.getByRole("button", { name: "Simpan Draft" }).click();
  await expect(page.getByText("Draft opname disimpan.")).toBeVisible();
  expect(sql("SELECT status FROM stock_counts ORDER BY id DESC LIMIT 1")).toBe("draft");
  expect(Number(stockOf("MCB-1P-10"))).toBe(snapshot - 3); // draft tidak mengubah stok

  await dlg.getByRole("button", { name: "Finalisasi", exact: true }).click();
  await expect(page.getByText("1 produk berubah stoknya")).toBeVisible();
  await page.getByRole("button", { name: "Ya, Finalisasi" }).click();
  await expect(dlg).toBeHidden();
  expect(sql("SELECT status FROM stock_counts ORDER BY id DESC LIMIT 1")).toBe("final");
  expect(Number(stockOf("MCB-1P-10"))).toBe(snapshot - 3 - 2);
});

test("Opname: hitungan bukan angka ditolak; Kasir tidak boleh membuka Stok", async ({ page }) => {
  await login(page, PEMILIK);
  await page.goto("/stok");
  await page.getByText("Stok Opname", { exact: true }).first().click();
  await page.getByRole("button", { name: "Sesi Opname Baru" }).click();
  await page.getByRole("button", { name: "Mulai Opname" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Cari produk dalam opname").fill("MCB-1P-10");
  await dlg
    .locator("tbody tr")
    .first()
    .getByRole("textbox", { name: /^Fisik/ })
    .fill("abc");
  await dlg.getByRole("button", { name: "Simpan Draft" }).click();
  await expect(dlg).toContainText("harus angka");
  await page.context().clearCookies();

  await page.goto("/login");
  await login(page, KASIR);
  await page.goto("/stok");
  await expect(page).not.toHaveURL(/\/stok$/);
  const r = await page.request.get(`${API_BASE}/api/stock/counts`);
  expect([401, 403]).toContain(r.status());
});
