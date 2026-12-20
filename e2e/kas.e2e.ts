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
  API_BASE,
} from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1000 } });

test("Kas: catat masuk/keluar manual, koreksi dengan entri pembalik, catatan otomatis read-only dengan sumbernya", async ({
  page,
}) => {
  // catatan otomatis: penjualan tunai oleh kasir
  const k = await openShiftApi(KASIR);
  await k.post("sales", {
    method: "cash",
    received: 500000,
    items: [{ product_id: productId("MCB-1P-10"), qty: "2" }],
  });

  await login(page, PEMILIK);
  await page.goto("/kas");
  const auto = page.locator("tbody tr", { hasText: "Otomatis" }).first();
  await expect(auto).toContainText("Penjualan");
  await expect(auto.getByRole("button", { name: /Koreksi/ })).toHaveCount(0);

  // kas masuk manual
  await page.getByRole("button", { name: "Catat Kas Masuk" }).click();
  const dlg = page.getByRole("dialog").first();
  await dlg.getByLabel("Kategori kas").fill("Modal tambahan");
  await dlg.getByLabel("Keterangan kas").fill("Tambah uang receh");
  await dlg.getByLabel("Jumlah kas").fill("200000");
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg).toBeHidden();
  expect(
    sql("SELECT amount FROM cash_entries WHERE category='Modal tambahan' AND is_system=0"),
  ).toBe("200000");

  // jalur gagal: jumlah 0 dan keterangan kosong
  await page.getByRole("button", { name: "Catat Kas Keluar" }).click();
  await dlg.getByLabel("Kategori kas").fill("Listrik");
  await dlg.getByLabel("Jumlah kas").fill("0");
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg).toContainText("Isi kategori dan keterangan");
  await dlg.getByLabel("Keterangan kas").fill("Token listrik");
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg).toContainText("lebih dari 0");
  await dlg.getByLabel("Jumlah kas").fill("75000");
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg).toBeHidden();
  expect(sql("SELECT COUNT(*) FROM cash_entries WHERE category='Listrik'")).toBe("1");
  await shot(page, "27-kas.png");

  // koreksi kas keluar: entri pembalik, asli tetap ada
  const id = sql("SELECT id FROM cash_entries WHERE category='Listrik'");
  await page.getByRole("button", { name: `Koreksi catatan ${id}` }).click();
  await dlg.getByRole("button", { name: "Simpan Koreksi" }).click();
  await expect(dlg).toContainText("Alasan koreksi wajib diisi");
  await dlg.getByLabel("Alasan koreksi").fill("Salah catat");
  await dlg.getByRole("button", { name: "Simpan Koreksi" }).click();
  await expect(dlg).toBeHidden();
  expect(sql("SELECT COUNT(*) FROM cash_entries WHERE category='Listrik'")).toBe("1");
  expect(
    sql(
      `SELECT COUNT(*) FROM cash_entries WHERE reversal_of=${id} AND direction='in' AND amount=75000`,
    ),
  ).toBe("1");
  await expect(page.locator("tbody")).toContainText("Sudah dikoreksi");
  await expect(page.getByRole("button", { name: `Koreksi catatan ${id}` })).toHaveCount(0);
  await shot(page, "28-kas-koreksi.png");

  // API menolak koreksi catatan otomatis
  const sysId = sql("SELECT id FROM cash_entries WHERE is_system=1 LIMIT 1");
  const owner = await apiAs(PEMILIK);
  await expect(owner.post(`cash/${sysId}/reverse`, { reason: "x" })).rejects.toThrow(
    /-> (400|403|409|422)/,
  );
  expect(sql(`SELECT COUNT(*) FROM cash_entries WHERE reversal_of=${sysId}`)).toBe("0");
});

test("Kasir tidak bisa membuka Kas maupun memanggil API-nya", async ({ page }) => {
  await login(page, KASIR);
  await page.goto("/kas");
  await expect(page).not.toHaveURL(/\/kas$/);
  const r = await page.request.get(`${API_BASE}/api/cash`);
  expect([401, 403]).toContain(r.status());
});
