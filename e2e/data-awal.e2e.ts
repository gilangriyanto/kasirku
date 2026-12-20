import path from "node:path";
import { expect, test } from "@playwright/test";
import { KASIR, PEMILIK, apiAs, login, resetDb, shot, sql } from "./helpers";

// Template untuk client (docs/template-data) harus benar-benar bisa diimpor apa adanya.
const tpl = (f: string) => path.resolve(import.meta.dirname, "..", "docs", "template-data", f);

test.beforeEach(() => resetDb());

test("Template data client: produk (stok awal), pelanggan (bon awal), supplier (hutang awal) bisa diimpor lewat layar", async ({
  page,
}) => {
  await login(page, PEMILIK);
  const sales0 = sql("SELECT COUNT(*) FROM sales WHERE is_opening = 0");
  const cash0 = sql("SELECT COUNT(*) FROM cash_entries");

  // produk
  await page.goto("/produk");
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("File CSV produk").setInputFiles(tpl("produk.csv"));
  await expect(page.getByRole("button", { name: "Simpan 3 produk" })).toBeEnabled();
  await page.getByRole("button", { name: "Simpan 3 produk" }).click();
  await expect(page.getByText("3 produk baru")).toBeVisible();
  expect(
    sql(
      "SELECT COUNT(*) FROM stock_movements WHERE type='initial' AND note='Stok awal' AND product_id IN (SELECT id FROM products WHERE code IN ('KBL-NYM-2X15','MCB-16A-1P','PKU-BTN-2'))",
    ),
  ).toBe("3");
  expect(sql("SELECT stock FROM products WHERE code='PKU-BTN-2'")).toBe("12.500");

  // pelanggan dengan bon awal
  await page.goto("/pelanggan");
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("File CSV pelanggan").setInputFiles(tpl("pelanggan.csv"));
  await expect(page.getByRole("button", { name: "Simpan 3 baris" })).toBeEnabled();
  await expect(page.getByText("Rp 1.850.000").first()).toBeVisible();
  await page.getByRole("button", { name: "Simpan 3 baris" }).click();
  await expect(page.getByText("Saldo awal 2 faktur")).toBeVisible();
  expect(sql("SELECT SUM(total) FROM sales WHERE is_opening = 1 AND method='bon'")).toBe("1850000");

  // supplier dengan hutang awal
  await page.goto("/supplier");
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("File CSV supplier").setInputFiles(tpl("supplier.csv"));
  await expect(page.getByRole("button", { name: "Simpan 3 baris" })).toBeEnabled();
  await page.getByRole("button", { name: "Simpan 3 baris" }).click();
  await expect(page.getByText("Saldo awal 2 faktur")).toBeVisible();
  expect(sql("SELECT SUM(total) FROM purchases WHERE is_opening = 1 AND status='tempo'")).toBe(
    "14300000",
  );

  // tidak ada efek ke penjualan dan kas
  expect(sql("SELECT COUNT(*) FROM sales WHERE is_opening = 0")).toBe(sales0);
  expect(sql("SELECT COUNT(*) FROM cash_entries")).toBe(cash0);

  // saldo tampil di daftar dan dibayar lewat layar normal
  await page.goto("/pelanggan");
  await page.getByLabel("Cari pelanggan").fill("Pak Budi Teknik");
  await expect(page.getByRole("row", { name: /Pak Budi Teknik/ })).toContainText("1.500.000");

  // impor kedua ditolak (tidak menggandakan saldo)
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("File CSV pelanggan").setInputFiles(tpl("pelanggan.csv"));
  await expect(page.getByText("sudah punya saldo awal").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Simpan/ })).toBeDisabled();
  expect(sql("SELECT SUM(total) FROM sales WHERE is_opening = 1 AND method='bon'")).toBe("1850000");
});

test("Koreksi saldo awal oleh Pemilik: ubah, batalkan, tolak bila sudah ada pembayaran, wajib alasan dan PIN", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/pelanggan");
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("File CSV pelanggan").setInputFiles(tpl("pelanggan.csv"));
  await page.getByRole("button", { name: "Simpan 3 baris" }).click();
  await expect(page.getByText("Saldo awal 2 faktur")).toBeVisible();
  const cash0 = sql("SELECT COUNT(*) FROM cash_entries");

  // Ubah nominal dan jatuh tempo Pak Budi lewat layar
  await page.getByLabel("Cari pelanggan").fill("Pak Budi Teknik");
  await page.getByRole("row", { name: /Pak Budi Teknik/ }).click();
  await page.getByRole("button", { name: "Koreksi saldo awal" }).click();
  await shot(page, "44-koreksi-saldo-awal.png");
  await page.getByLabel("Nominal baru").fill("1200000");
  await page.getByLabel("Jatuh tempo baru").fill("2027-01-15");
  // tanpa alasan ditolak
  await page.getByLabel("PIN Pemilik").fill("482915");
  await page.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(page.getByText("Isi alasan koreksi")).toBeVisible();
  // PIN salah ditolak server
  await page.getByLabel("Alasan koreksi").fill("Salah ketik nominal");
  await page.getByLabel("PIN Pemilik").fill("111111");
  await page.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(page.locator(".form-error[role='alert']")).toBeVisible();
  expect(
    sql(
      "SELECT SUM(total) FROM sales WHERE is_opening = 1 AND customer_id = (SELECT id FROM customers WHERE name='Pak Budi Teknik')",
    ),
  ).toBe("1500000");
  await page.getByLabel("PIN Pemilik").fill("482915");
  await page.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(page.getByText("Saldo awal diperbarui.")).toBeVisible();
  expect(
    sql(
      "SELECT CONCAT(total,'|',due_date) FROM sales WHERE is_opening = 1 AND customer_id = (SELECT id FROM customers WHERE name='Pak Budi Teknik')",
    ),
  ).toBe("1200000|2027-01-15");
  const audit = sql(
    "SELECT CONCAT(before_json,' => ',after_json) FROM audit_log WHERE action='opening_update' ORDER BY id DESC LIMIT 1",
  );
  expect(audit).toContain("1500000");
  expect(audit).toContain("1200000");
  expect(audit).toContain("Salah ketik nominal");
  expect(sql("SELECT COUNT(*) FROM cash_entries")).toBe(cash0);

  // Bu Sri: ada pembayaran -> tidak bisa dikoreksi (UI dan server)
  const owner = await apiAs(PEMILIK);
  const sriId = sql("SELECT id FROM customers WHERE name='Bu Sri'");
  const invId = sql(`SELECT id FROM sales WHERE is_opening = 1 AND customer_id = ${sriId}`);
  await owner.post(`debts/customers/${sriId}/pay`, { amount: 100000, method: "cash" });
  await expect(
    owner.post(`openings/customers/${invId}/correct`, {
      action: "cancel",
      reason: "Coba batal",
      pin: "482915",
    }),
  ).rejects.toThrow(/sudah ada pembayaran/);
  expect(sql(`SELECT total FROM sales WHERE id = ${invId}`)).toBe("350000");

  // Pak Budi: batalkan saldo awal (belum ada pembayaran)
  const budiInv = sql(
    "SELECT id FROM sales WHERE is_opening = 1 AND customer_id = (SELECT id FROM customers WHERE name='Pak Budi Teknik')",
  );
  // kasir tidak boleh
  const kasir = await apiAs(KASIR);
  await expect(
    kasir.post(`openings/customers/${budiInv}/correct`, {
      action: "cancel",
      reason: "Iseng",
      pin: "482915",
    }),
  ).rejects.toThrow(/403/);
  await page.reload();
  await page.getByLabel("Cari pelanggan").fill("Pak Budi Teknik");
  await page.getByRole("row", { name: /Pak Budi Teknik/ }).click();
  await page.getByRole("button", { name: "Koreksi saldo awal" }).click();
  await page.getByLabel("Tindakan").selectOption("cancel");
  await page.getByLabel("Alasan koreksi").fill("Data bon salah");
  await page.getByLabel("PIN Pemilik").fill("482915");
  await page.getByRole("button", { name: "Batalkan saldo awal" }).click();
  await expect(page.getByText("Saldo awal dibatalkan.")).toBeVisible();
  expect(sql(`SELECT status FROM sales WHERE id = ${budiInv}`)).toBe("void");
  expect(sql("SELECT COUNT(*) FROM audit_log WHERE action='opening_cancel'")).toBe("1");
  await owner.dispose();
  await kasir.dispose();

  // Bu Sri di layar: tombol koreksi diganti keterangan
  await page.getByRole("button", { name: "Tutup" }).first().click();
  await page.getByLabel("Cari pelanggan").fill("Bu Sri");
  await page.getByRole("row", { name: /Bu Sri/ }).click();
  await expect(page.getByText("sudah ada pembayaran: tidak bisa dikoreksi")).toBeVisible();
  await expect(page.getByRole("button", { name: "Koreksi saldo awal" })).toHaveCount(0);
});
