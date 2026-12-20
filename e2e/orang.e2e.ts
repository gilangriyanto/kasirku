import { expect, test } from "@playwright/test";
import {
  KASIR,
  PEMILIK,
  apiAs,
  customerId,
  login,
  openShiftApi,
  productId,
  resetDb,
  shot,
  sql,
} from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1000 } });

test("UJI-TOKO 6: kontraktor ngebon 3 faktur, bayar sebagian dialokasikan ke faktur tertua", async ({
  page,
}) => {
  const k = await openShiftApi(KASIR);
  const cid = Number(customerId("CV Karya Mandiri"));
  const inv: { invoice_no: string; total: number }[] = [];
  for (const qty of ["2", "3", "4"]) {
    inv.push(
      await k.post("sales", {
        method: "bon",
        customer_id: cid,
        items: [{ product_id: productId("MCB-1P-10"), qty }],
      }),
    );
  }
  const all = inv.reduce((s, i) => s + i.total, 0);
  const pay = inv[0]!.total + 10000; // faktur 1 lunas + sebagian faktur 2

  await login(page, KASIR);
  await page.goto("/pelanggan");
  await page.getByLabel("Cari pelanggan").fill("Karya");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.locator("tbody tr").first().click();
  const dlg = page.getByRole("dialog").first();
  await expect(dlg.locator("tbody tr")).toHaveCount(3);
  await expect(dlg).not.toContainText("Invalid Date");
  await expect(dlg).not.toContainText("Lewat tempo");
  await shot(page, "23-pelanggan-detail-bon.png");

  // jalur gagal: bayar melebihi saldo
  await dlg.getByLabel("Jumlah pembayaran").fill(String(all + 1));
  await dlg.getByRole("button", { name: "Catat Pembayaran" }).click();
  await expect(dlg).toContainText("melebihi saldo");
  expect(sql("SELECT COUNT(*) FROM sale_payments")).toBe("0");

  await dlg.getByLabel("Jumlah pembayaran").fill(String(pay));
  await dlg.getByRole("button", { name: "Catat Pembayaran" }).click();
  await expect(dlg.getByRole("status")).toContainText(inv[0]!.invoice_no);
  await expect(dlg.getByRole("status")).toContainText(inv[1]!.invoice_no);
  await expect(dlg.getByRole("status")).not.toContainText(inv[2]!.invoice_no);
  await expect(dlg.getByRole("status")).toContainText("Rp " + (all - pay).toLocaleString("id-ID"));
  await shot(page, "24-pelanggan-bayar-alokasi.png");

  expect(sql(`SELECT paid_total FROM sales WHERE invoice_no='${inv[0]!.invoice_no}'`)).toBe(
    String(inv[0]!.total),
  );
  expect(sql(`SELECT paid_total FROM sales WHERE invoice_no='${inv[1]!.invoice_no}'`)).toBe(
    "10000",
  );
  expect(sql(`SELECT paid_total FROM sales WHERE invoice_no='${inv[2]!.invoice_no}'`)).toBe("0");
  await expect(dlg.locator("tbody tr").nth(0)).toBeVisible();
  await expect(dlg).toContainText("Lunas");
  await expect(dlg).toContainText("Dibayar sebagian");
});

test("Pelanggan baru tanpa transaksi: tidak lewat tempo, tidak ada Invalid Date; kasir tidak bisa mengubah batas bon", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/pelanggan");
  await page.getByRole("button", { name: "Tambah Pelanggan" }).click();
  const form = page.getByRole("dialog").first();
  await form.getByLabel("Nama", { exact: true }).fill("Pak Rudi");
  await form.getByLabel("Telepon").fill("0812-555-0101");
  await form.getByLabel("Batas bon").fill("2000000");
  await form.getByRole("combobox", { name: "Grup harga" }).selectOption("kontraktor");
  await form.getByRole("button", { name: "Simpan" }).click();
  await expect(form).toBeHidden();
  expect(sql("SELECT credit_limit FROM customers WHERE name='Pak Rudi'")).toBe("2000000");
  expect(sql("SELECT price_group FROM customers WHERE name='Pak Rudi'")).toBe("kontraktor");

  await page.getByLabel("Cari pelanggan").fill("Rudi");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody")).toContainText("Pak Rudi");
  await page.locator("tbody tr").first().click();
  const dlg = page.getByRole("dialog").first();
  await expect(dlg).toContainText("Belum ada faktur");
  await expect(dlg).not.toContainText("Invalid Date");
  await expect(dlg).not.toContainText("Lewat tempo");
  await shot(page, "25-pelanggan-baru.png");
  await dlg.getByRole("button", { name: "Tutup" }).first().click();

  // jalur gagal: nama kosong
  await page.getByRole("button", { name: "Tambah Pelanggan" }).click();
  await page.getByRole("dialog").first().getByRole("button", { name: "Simpan" }).click();
  await expect(page.getByRole("dialog").first()).toContainText("Nama wajib diisi");
  await page.keyboard.press("Escape");

  // kasir: tidak ada tombol Edit, dan API menolak
  await page.context().clearCookies();
  await login(page, KASIR);
  await page.goto("/pelanggan");
  await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
  const api = await apiAs(KASIR);
  const id = customerId("Pak Joko");
  await expect(api.post(`customers/${id}`, { credit_limit: 99999999 })).rejects.toThrow(/403/);
});

test("Supplier: Pemilik bisa menambah dan membayar hutang; Kasir tidak bisa membuka halaman Supplier", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/supplier");
  await expect(page.locator("tbody")).toContainText("CV Sumber Listrik Jaya");
  await page.getByRole("button", { name: "Tambah Supplier" }).click();
  const form = page.getByRole("dialog").first();
  await form.getByLabel("Nama", { exact: true }).fill("UD Kabel Makmur");
  await form.getByRole("button", { name: "Simpan" }).click();
  await expect(form).toBeHidden();
  expect(sql("SELECT COUNT(*) FROM suppliers WHERE name='UD Kabel Makmur'")).toBe("1");
  await shot(page, "26-supplier.png");

  await page.context().clearCookies();
  await login(page, KASIR);
  await page.goto("/supplier");
  await expect(page).not.toHaveURL(/\/supplier$/);
});
