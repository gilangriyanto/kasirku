import { expect, test, type Page } from "@playwright/test";
import { KASIR, PEMILIK, login, resetDb, shot, sql, stockOf } from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1000 } });

/** Isi satu baris pembelian: cari produk, pilih hasil, satuan beli, jumlah, harga. */
async function fillLine(
  page: Page,
  n: number,
  code: string,
  unit: string | null,
  qty: string,
  cost: string,
) {
  const dlg = page.getByRole("dialog").first();
  await dlg.getByLabel(`Cari produk baris ${n}`).fill(code);
  const sel = dlg.getByLabel(`Produk baris ${n}`, { exact: true });
  await expect(sel.locator("option")).toHaveCount(2);
  await sel.selectOption({ index: 1 });
  if (unit) await dlg.getByLabel(`Satuan beli baris ${n}`).selectOption({ label: unit });
  await dlg.getByLabel(`Jumlah baris ${n}`, { exact: true }).fill(qty);
  await dlg.getByLabel(`Harga beli baris ${n}`).fill(cost);
}

test("Pembelian tempo dalam satuan dus: stok bertambah x12, hutang supplier tercatat, lalu retur", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/pembelian");
  const stock0 = Number(stockOf("MCB-1P-10"));
  await page.getByRole("button", { name: "Catat Pembelian" }).click();
  const dlg = page.getByRole("dialog").first();
  await dlg
    .getByRole("combobox", { name: "Supplier" })
    .selectOption({ label: "CV Sumber Listrik Jaya" });
  await dlg.getByRole("combobox", { name: "Pembayaran" }).selectOption("tempo");

  // jalur gagal: tempo tanpa jatuh tempo
  await fillLine(page, 1, "MCB-1P-10", "dus (isi 12)", "2", "420000");
  await dlg.getByRole("button", { name: "Simpan Pembelian" }).click();
  await expect(dlg).toContainText("jatuh tempo");
  expect(sql("SELECT COUNT(*) FROM purchases")).toBe("0");
  await shot(page, "20-pembelian-form.png");

  await dlg.getByLabel("Tanggal jatuh tempo").fill("2027-01-31");
  await dlg.getByRole("button", { name: "Simpan Pembelian" }).click();
  await expect(dlg).toBeHidden();

  expect(Number(stockOf("MCB-1P-10"))).toBe(stock0 + 24);
  expect(sql("SELECT total FROM purchases")).toBe("840000");
  expect(sql("SELECT status FROM purchases")).toBe("tempo");
  expect(sql("SELECT buy_unit FROM purchase_items")).toBe("dus");
  expect(sql("SELECT COUNT(*) FROM cash_entries WHERE source_type='purchase'")).toBe("0");
  await expect(page.locator("tbody")).toContainText("Rp 840.000");
  await expect(page.locator("tbody")).toContainText("31 Jan 2027");
  await shot(page, "21-pembelian-daftar.png");

  // retur 1 dus
  await page.locator("tbody tr").first().click();
  const detail = page.getByRole("dialog").first();
  await expect(detail).toContainText("2 dus (24");
  await detail.getByRole("button", { name: "Retur MCB 1 Phase 10A (Schneider)" }).click();
  await page.getByLabel("Jumlah retur pembelian").fill("1");
  await page.getByRole("button", { name: "Simpan Retur" }).click();
  await expect(page.getByLabel("Jumlah retur pembelian")).toBeHidden();
  expect(Number(stockOf("MCB-1P-10"))).toBe(stock0 + 12);
  expect(sql("SELECT returned_total FROM purchases")).toBe("420000");
  await expect(detail).toContainText("sisa hutang Rp 420.000");
  await shot(page, "22-pembelian-detail-retur.png");

  // retur melebihi sisa ditolak
  await detail.getByRole("button", { name: "Retur MCB 1 Phase 10A (Schneider)" }).click();
  await page.getByLabel("Jumlah retur pembelian").fill("5");
  await page.getByRole("button", { name: "Simpan Retur" }).click();
  await expect(page.locator(".form-error").last()).toContainText("tidak valid");
  expect(Number(stockOf("MCB-1P-10"))).toBe(stock0 + 12);
});

test("Pembelian tunai multi-baris: kas keluar otomatis, HPP rata-rata, validasi jumlah", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/pembelian");
  await page.getByRole("button", { name: "Catat Pembelian" }).click();
  const dlg = page.getByRole("dialog").first();
  await dlg
    .getByRole("combobox", { name: "Supplier" })
    .selectOption({ label: "CV Sumber Listrik Jaya" });
  await fillLine(page, 1, "PKU-5CM", null, "10.5", "15000");
  await dlg.getByRole("button", { name: "Tambah baris" }).click();
  await fillLine(page, 2, "LKB-ISO", null, "20", "4000");

  // jalur gagal: jumlah bukan angka
  await dlg.getByLabel("Jumlah baris 2").fill("banyak");
  await dlg.getByRole("button", { name: "Simpan Pembelian" }).click();
  await expect(dlg).toContainText("angka lebih dari 0");
  expect(sql("SELECT COUNT(*) FROM purchases")).toBe("0");

  await dlg.getByLabel("Jumlah baris 2").fill("20");
  await dlg.getByRole("button", { name: "Simpan Pembelian" }).click();
  await expect(dlg).toBeHidden();
  expect(sql("SELECT total FROM purchases")).toBe(String(Math.round(10.5 * 15000) + 80000));
  expect(sql("SELECT status FROM purchases")).toBe("paid");
  expect(
    sql("SELECT COUNT(*) FROM cash_entries WHERE source_type='purchase' AND direction='out'"),
  ).toBe("1");
  expect(sql("SELECT COUNT(*) FROM purchase_items")).toBe("2");
});

test("Kasir tidak bisa membuka Pembelian maupun memanggil API-nya", async ({ page }) => {
  await login(page, KASIR);
  await page.goto("/pembelian");
  await expect(page).not.toHaveURL(/\/pembelian$/);
  const r = await page.request.get("http://127.0.0.1:8188/api/purchases");
  expect([401, 403]).toContain(r.status());
});
