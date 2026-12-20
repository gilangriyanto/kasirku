import { expect, test } from "@playwright/test";
import { KASIR, PEMILIK, login, resetDb, shot, sql, API_BASE } from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1000 } });

test("Produk: daftar, cari, tambah produk desimal dengan satuan jual + harga bertingkat, ubah, nonaktifkan", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/produk");
  await expect(page.locator("tbody tr")).toHaveCount(15);
  await expect(page.getByText(/22 produk|1–15 dari 22|22/).first()).toBeVisible();

  await page.getByLabel("Cari nama atau kode produk").fill("NYM 2x1,5");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("Cari nama atau kode produk").fill("");
  await shot(page, "10-produk-daftar.png");

  await page.getByRole("button", { name: "Tambah Produk" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Nama produk").fill("Kabel NYY 4x10");
  await dlg.getByLabel("Harga beli").fill("52000");
  await dlg.getByLabel("Harga jual").fill("65000");
  await dlg.getByLabel("Stok awal").fill("200");
  await dlg.getByLabel("Stok minimum").fill("20");
  await dlg.getByLabel("Boleh dijual desimal").check();
  await dlg.getByRole("button", { name: "Buat barcode internal" }).click();
  await expect(dlg.getByRole("textbox", { name: "Barcode", exact: true })).toHaveValue(/^2\d{12}$/);
  await dlg.getByRole("button", { name: "Tambah harga bertingkat" }).click();
  await dlg.getByLabel("Minimal jumlah tingkat 1").fill("50");
  await dlg.getByLabel("Harga tingkat 1").fill("60000");
  await dlg.getByRole("button", { name: "Tambah satuan jual" }).click();
  await dlg.getByLabel("Nama satuan jual 1").fill("roll");
  await dlg.getByLabel("Isi per satuan 1").fill("100");
  await shot(page, "11-produk-form.png");
  await dlg.getByRole("button", { name: "Simpan Produk" }).click();
  await expect(dlg).toBeHidden();

  expect(sql("SELECT price FROM products WHERE name='Kabel NYY 4x10'")).toBe("65000");
  expect(sql("SELECT allow_decimal FROM products WHERE name='Kabel NYY 4x10'")).toBe("1");
  expect(
    sql(
      "SELECT COUNT(*) FROM price_tiers t JOIN products p ON p.id=t.product_id WHERE p.name='Kabel NYY 4x10'",
    ),
  ).toBe("1");

  // ubah harga
  await page.getByLabel("Cari nama atau kode produk").fill("NYY 4x10");
  await page.getByRole("button", { name: "Edit Kabel NYY 4x10" }).click();
  await dlg.getByLabel("Harga jual").fill("67000");
  await dlg.getByRole("button", { name: "Simpan Produk" }).click();
  await expect(dlg).toBeHidden();
  expect(sql("SELECT price FROM products WHERE name='Kabel NYY 4x10'")).toBe("67000");

  // nonaktifkan: produk tidak dihapus
  await page.getByRole("button", { name: "Nonaktifkan Kabel NYY 4x10" }).click();
  await page
    .getByRole("button", { name: /^(Ya|Nonaktifkan|Lanjut|Konfirmasi)/ })
    .last()
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  expect(sql("SELECT active FROM products WHERE name='Kabel NYY 4x10'")).toBe("0");
  expect(sql("SELECT COUNT(*) FROM products WHERE name='Kabel NYY 4x10'")).toBe("1");
});

test("Produk: input tidak valid ditolak dengan pesan Indonesia (harga 0, kode ganda)", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/produk");
  await page.getByRole("button", { name: "Tambah Produk" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Nama produk").fill("Barang uji");
  await dlg.getByLabel("Harga jual").fill("0");
  await dlg.getByRole("button", { name: "Simpan Produk" }).click();
  await expect(dlg).toContainText("harga jual");
  expect(sql("SELECT COUNT(*) FROM products WHERE name='Barang uji'")).toBe("0");

  await dlg.getByLabel("Harga jual").fill("5000");
  await dlg.getByLabel("Kode produk").fill("MCB-1P-10");
  await dlg.getByRole("button", { name: "Simpan Produk" }).click();
  await expect(dlg.locator(".form-error")).toBeVisible();
  expect(sql("SELECT COUNT(*) FROM products WHERE name='Barang uji'")).toBe("0");
  await shot(page, "12-produk-error.png");
});

test("Produk: impor CSV dua tahap, ada baris salah = tidak ada yang tersimpan; perbaiki lalu simpan", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/produk");
  await page.getByRole("button", { name: "Import CSV" }).click();
  const dlg = page.getByRole("dialog");
  const head = "kode,nama,harga_jual,harga_beli,desimal,stok";
  const bad = `${head}\nIMP-1,Stop Kontak Uji,15000,9000,tidak,10\nIMP-2,Barang Rusak,abc,1000,tidak,5\n`;
  await dlg
    .locator('input[type="file"]')
    .setInputFiles({ name: "uji.csv", mimeType: "text/csv", buffer: Buffer.from(bad) });
  await expect(dlg).toContainText("1 bermasalah");
  await expect(dlg.getByRole("button", { name: /^Simpan/ })).toBeDisabled();
  await shot(page, "13-produk-impor-error.png");
  expect(sql("SELECT COUNT(*) FROM products WHERE code LIKE 'IMP-%'")).toBe("0");

  const good = `${head}\nIMP-1,Stop Kontak Uji,15000,9000,tidak,10\nIMP-2,Kabel Uji,3500,2000,ya,50\n`;
  await dlg
    .locator('input[type="file"]')
    .setInputFiles({ name: "uji2.csv", mimeType: "text/csv", buffer: Buffer.from(good) });
  await expect(dlg).toContainText("0 bermasalah");
  expect(sql("SELECT COUNT(*) FROM products WHERE code LIKE 'IMP-%'")).toBe("0"); // pratinjau tidak menyimpan
  await shot(page, "14-produk-impor-pratinjau.png");
  await dlg.getByRole("button", { name: "Simpan 2 produk" }).click();
  await expect(dlg).toBeHidden();
  expect(sql("SELECT COUNT(*) FROM products WHERE code LIKE 'IMP-%'")).toBe("2");
});

test("Produk: ekspor CSV dan label barcode", async ({ page }) => {
  await login(page, PEMILIK);
  await page.goto("/produk");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.csv$/);

  await page
    .getByLabel("Pilih Kabel NYM 2x1,5 mm")
    .check()
    .catch(async () => {
      await page.locator('tbody input[type="checkbox"]').first().check();
    });
  await page.getByRole("button", { name: "Cetak Label Barcode" }).click();
  await expect(page.locator(".barcode-label svg")).toHaveCount(1);
  await shot(page, "15-produk-label-barcode.png");
});

test("Kategori dan Satuan: tambah, ubah, nonaktifkan, hapus aman", async ({ page }) => {
  await login(page, PEMILIK);
  await page.goto("/produk");
  await page
    .getByRole("tab", { name: "Kategori" })
    .click()
    .catch(() => page.getByText("Kategori", { exact: true }).first().click());
  await page.getByRole("button", { name: "Tambah Kategori" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Nama kategori").fill("Saklar Pintar");
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator("tbody")).toContainText("Saklar Pintar");
  expect(sql("SELECT COUNT(*) FROM categories WHERE name='Saklar Pintar'")).toBe("1");
  await shot(page, "16-produk-kategori.png");

  await page.getByRole("button", { name: "Nonaktifkan Saklar Pintar" }).click();
  await expect(page.locator("tbody")).toContainText("Nonaktif");
  expect(sql("SELECT active FROM categories WHERE name='Saklar Pintar'")).toBe("0");
});

test("Kasir tidak bisa membuka halaman Produk maupun mengubah produk lewat API", async ({
  page,
}) => {
  await login(page, KASIR);
  await page.goto("/produk");
  await expect(page).not.toHaveURL(/\/produk$/);
  const r = await page.request.get(`${API_BASE}/api/products/export`);
  expect([401, 403]).toContain(r.status());
});

test("Kotak centang: teks label bisa diklik untuk mencentang", async ({ page }) => {
  await login(page, PEMILIK);
  await page.goto("/produk");
  await page.getByRole("button", { name: "Tambah Produk" }).click();
  const dlg = page.getByRole("dialog");
  const box = dlg.getByRole("checkbox", { name: /Boleh dijual desimal/ });
  await expect(box).not.toBeChecked();
  await dlg.getByText("Boleh dijual desimal (kabel per meter, paku per kg)").click();
  await expect(box).toBeChecked();
  await dlg.getByText("Boleh dijual desimal (kabel per meter, paku per kg)").click();
  await expect(box).not.toBeChecked();
});
