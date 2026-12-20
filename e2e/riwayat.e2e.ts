import { expect, test } from "@playwright/test";
import {
  KASIR,
  PEMILIK,
  apiAs,
  login,
  openShiftApi,
  productId,
  resetDb,
  shot,
  sql,
  stockOf,
} from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 900 } });

/** Tiga transaksi: tunai (kasir), QRIS (Pemilik), bon kontraktor (kasir). */
async function seedSales() {
  const k = await openShiftApi(KASIR);
  const o = await openShiftApi(PEMILIK, 0);
  const mcb = productId("MCB-1P-10");
  const kabel = productId("KBL-NYA-15");
  const cash = await k.post("sales", {
    method: "cash",
    received: 200000,
    items: [{ product_id: mcb, qty: "3" }],
  });
  const qris = await o.post("sales", {
    method: "qris",
    items: [{ product_id: kabel, qty: "2.5" }],
  });
  const kontraktor = Number(sql("SELECT id FROM customers WHERE name LIKE 'CV Karya%'"));
  const bon = await k.post("sales", {
    method: "bon",
    customer_id: kontraktor,
    items: [{ product_id: mcb, qty: "4" }],
  });
  return { k, o, cash, qris, bon, mcb, kabel };
}

test("Riwayat (Pemilik): daftar, filter, pencarian, ringkasan server, export CSV", async ({
  page,
}) => {
  const { cash, qris, bon } = await seedSales();
  await login(page, PEMILIK);
  await page.goto("/riwayat");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(page.getByText(/3 transaksi selesai/)).toBeVisible();

  await page.getByLabel("Metode bayar").selectOption("bon");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody")).toContainText(bon.invoice_no);
  await page.getByLabel("Metode bayar").selectOption("");
  await expect(page.locator("tbody tr")).toHaveCount(3);

  await page.getByLabel("Filter kasir").selectOption({ label: "Kasir Satu" });
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.locator("tbody")).not.toContainText(qris.invoice_no);
  await page.getByLabel("Filter kasir").selectOption("");

  await page.getByLabel("Cari transaksi").fill(cash.invoice_no);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("Cari transaksi").fill("");

  // tanggal lampau: kosong
  await page.getByLabel("Sampai tanggal").fill("2020-01-01");
  await expect(page.getByText("Tidak ada data yang ditemukan.")).toBeVisible();
  await page.getByLabel("Sampai tanggal").fill("");
  await expect(page.locator("tbody tr")).toHaveCount(3);

  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export CSV/ }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^riwayat-transaksi-.*\.csv$/);
  const text = (await import("node:fs")).readFileSync(await file.path(), "utf8");
  expect(text).toContain(cash.invoice_no);
  expect(text.charCodeAt(0)).toBe(0xfeff);
  await shot(page, "07-riwayat.png");
});

test("Riwayat: detail dan cetak ulang berlabel SALINAN", async ({ page }) => {
  const { cash } = await seedSales();
  await login(page, PEMILIK);
  await page.goto("/riwayat");
  await page.locator("tbody tr", { hasText: cash.invoice_no }).click();
  const dlg = page.getByRole("dialog", { name: "Detail " + cash.invoice_no });
  await expect(dlg.getByText("*** SALINAN ***")).toBeVisible();
  await expect(dlg.getByText(cash.invoice_no, { exact: true })).toBeVisible();
  await expect(dlg.getByRole("button", { name: /Cetak Ulang/ })).toBeVisible();
  await shot(page, "08-riwayat-detail-salinan.png");
});

test("Riwayat (Kasir): hanya transaksinya sendiri, tanpa export dan filter kasir; URL tidak membuka halaman Pemilik", async ({
  page,
}) => {
  const { qris, cash } = await seedSales();
  await login(page, KASIR);
  await page.goto("/riwayat");
  await expect(page.locator("tbody")).toContainText(cash.invoice_no);
  await expect(page.locator("tbody")).not.toContainText(qris.invoice_no);
  await expect(page.getByRole("button", { name: /Export CSV/ })).toHaveCount(0);
  await expect(page.getByLabel("Filter kasir")).toHaveCount(0);
  // API langsung ke transaksi kasir lain ditolak
  const k = await apiAs(KASIR);
  await expect(k.get(`sales/${qris.id}`)).rejects.toThrow(/403/);
  await expect(k.get("sales?format=csv")).rejects.toThrow(/403/);
});

test("UJI-TOKO 7 + Retur: kasir memakai PIN; PIN salah dan jumlah berlebih ditolak; retur atas bon yang dibayar sebagian", async ({
  page,
}) => {
  const { k, bon, mcb } = await seedSales();
  const kontraktor = Number(sql("SELECT id FROM customers WHERE name LIKE 'CV Karya%'"));
  await k.post(`debts/customers/${kontraktor}/pay`, { amount: 100000, method: "cash" });
  const stockBefore = stockOf("MCB-1P-10");
  await login(page, KASIR);
  await page.goto("/riwayat");
  await page.locator("tbody tr", { hasText: bon.invoice_no }).click();
  const dlg = page.getByRole("dialog", { name: "Detail " + bon.invoice_no });
  await dlg.getByRole("button", { name: /Retur MCB/ }).click();
  const ret = page.getByRole("dialog", { name: /Retur MCB/ });

  // jalur gagal: jumlah melebihi yang dibeli, lalu PIN kosong, lalu PIN salah
  await ret.getByLabel("Jumlah retur").fill("9");
  await ret.getByRole("button", { name: "Simpan Retur" }).click();
  await expect(ret.getByRole("alert")).toContainText("paling banyak");
  await ret.getByLabel("Jumlah retur").fill("1");
  await ret.getByRole("button", { name: "Simpan Retur" }).click();
  await expect(ret.getByRole("alert")).toContainText("PIN Pemilik");
  await ret.getByLabel("PIN Pemilik").fill("111222");
  await ret.getByRole("button", { name: "Simpan Retur" }).click();
  await expect(ret.getByRole("alert")).toBeVisible();
  expect(stockOf("MCB-1P-10")).toBe(stockBefore);

  await shot(page, "09-riwayat-retur-pin.png");
  await ret.getByLabel("PIN Pemilik").fill(PEMILIK.pin);
  await ret.getByRole("button", { name: "Simpan Retur" }).click();
  await expect(page.getByText(/Bon pelanggan berkurang Rp 52\.000/)).toBeVisible();
  expect(stockOf("MCB-1P-10")).toBe(stockBefore + 1);
  // saldo bon: 208.000 - dibayar 100.000 - retur 52.000 = 56.000
  expect(
    sql(
      `SELECT SUM(GREATEST(0,total-returned_total-paid_total)) FROM sales WHERE customer_id=${kontraktor} AND method='bon'`,
    ),
  ).toBe("56000");
  expect(sql("SELECT COUNT(*) FROM sale_returns")).toBe("1");
  expect(mcb).toBeGreaterThan(0);
});

test("UJI-TOKO 8 Void: alasan wajib, stok dan kas kembali, tercatat di audit log; kasir di shift tertutup ditolak", async ({
  page,
}) => {
  const { cash, k } = await seedSales();
  const stockBefore = stockOf("MCB-1P-10");
  const cashRows = Number(sql("SELECT COUNT(*) FROM cash_entries"));
  await login(page, PEMILIK);
  await page.goto("/riwayat");
  await page.locator("tbody tr", { hasText: cash.invoice_no }).click();
  await page.getByRole("button", { name: "Batalkan Transaksi" }).click();
  const v = page.getByRole("dialog", { name: "Batalkan " + cash.invoice_no });
  await v.getByRole("button", { name: "Batalkan Transaksi" }).click();
  await expect(v.getByRole("alert")).toContainText("Alasan pembatalan wajib");
  await v.getByLabel("Alasan pembatalan").fill("Salah input barang");
  await v.getByRole("button", { name: "Batalkan Transaksi" }).click();
  await expect(page.getByText(/Transaksi dibatalkan/)).toBeVisible();
  expect(stockOf("MCB-1P-10")).toBe(stockBefore + 3);
  expect(sql(`SELECT status FROM sales WHERE id=${cash.id}`)).toBe("void");
  expect(Number(sql("SELECT COUNT(*) FROM cash_entries"))).toBe(cashRows + 1);
  expect(sql("SELECT COUNT(*) FROM audit_log WHERE action LIKE '%void%'")).not.toBe("0");
  await page.getByLabel("Status transaksi").selectOption("void");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody")).toContainText("Dibatalkan");

  // kasir menutup shift, lalu tidak bisa membatalkan transaksi di shift itu
  const kontraktor = Number(sql("SELECT id FROM customers WHERE name LIKE 'CV Karya%'"));
  expect(kontraktor).toBeGreaterThan(0);
  await k.post("shifts/close", { counted_cash: 0 });
  const ctx = await apiAs(KASIR);
  const bonSale = Number(sql("SELECT id FROM sales WHERE method='bon'"));
  await expect(
    ctx.post(`sales/${bonSale}/void`, { reason: "coba", owner_pin: PEMILIK.pin }),
  ).rejects.toThrow(/shift/i);
  await page.context().clearCookies();
  await login(page, KASIR);
  await page.goto("/riwayat");
  await page.locator("tbody tr").first().click();
  await expect(page.getByRole("button", { name: "Batalkan Transaksi" })).toBeDisabled();
  await expect(page.getByText(/Shift transaksi ini sudah ditutup/)).toBeVisible();
});
