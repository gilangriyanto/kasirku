import { expect, test } from "@playwright/test";
import { KASIR, PEMILIK, apiAs, login, openShiftApi, productId, resetDb, shot } from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1000 } });

test("Shift (Pemilik): semua shift, hasil blind count, selisih, transaksi per shift", async ({
  page,
}) => {
  const k = await openShiftApi(KASIR, 100000);
  const mcb = productId("MCB-1P-10");
  const s1 = await k.post("sales", {
    method: "cash",
    received: 500000,
    items: [{ product_id: mcb, qty: "2" }],
  });
  const s2 = await k.post("sales", {
    method: "qris",
    payment_ref: "QR-9",
    items: [{ product_id: mcb, qty: "1" }],
  });
  const expected = 100000 + s1.total;
  const closed = await k.post("shifts/close", { counted_cash: expected - 5000 });
  expect(closed.difference).toBe(-5000);
  await openShiftApi(PEMILIK, 0);

  await login(page, PEMILIK);
  await page.goto("/shift");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  const row = page.locator("tbody tr", { hasText: "Kasir Satu" });
  await expect(row).toContainText("Kurang Rp 5.000");
  await expect(row).toContainText("Selesai");
  await expect(row).toContainText("2 · Rp " + (s1.total + s2.total).toLocaleString("id-ID"));
  await shot(page, "34-shift-semua.png");

  await page.getByLabel("Filter status shift").selectOption("active");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("Filter status shift").selectOption("closed");
  await expect(page.locator("tbody tr")).toHaveCount(1);

  await page.locator("tbody tr").first().click();
  const dlg = page.getByRole("dialog").first();
  await expect(dlg).toContainText("Rp " + expected.toLocaleString("id-ID"));
  await expect(dlg).toContainText("Rp " + (expected - 5000).toLocaleString("id-ID"));
  await expect(dlg).toContainText("−Rp 5.000");
  await expect(dlg.getByRole("table", { name: "Transaksi shift" })).toContainText(s1.invoice_no);
  await expect(dlg.getByRole("table", { name: "Transaksi shift" })).toContainText(s2.invoice_no);
  await shot(page, "35-shift-detail.png");
});

test("Shift (Kasir): hanya shift sendiri tanpa total tunai yang diharapkan; API semua shift ditolak", async ({
  page,
}) => {
  const k = await openShiftApi(KASIR, 100000);
  await k.post("sales", {
    method: "cash",
    received: 500000,
    items: [{ product_id: productId("MCB-1P-10"), qty: "1" }],
  });
  await login(page, KASIR);
  await page.goto("/shift");
  await expect(page.getByText("Shift berjalan")).toBeVisible();
  await expect(page.getByText("Semua Shift")).toHaveCount(0);
  await page.getByRole("button", { name: "Transaksi saya" }).click();
  const dlg = page.getByRole("dialog").first();
  await expect(dlg).toContainText("sengaja tidak ditampilkan");
  await expect(dlg).not.toContainText("152.000"); // modal 100.000 + tunai 52.000 tidak boleh terlihat
  await expect(dlg).not.toContainText(/Seharusnya/);
  await shot(page, "36-shift-kasir.png");

  const api = await apiAs(KASIR);
  await expect(api.get("shifts")).rejects.toThrow(/403/);
  await expect(api.get("shifts/1")).rejects.toThrow(/403/);
});

test("Tutup shift lewat layar Kasir: hasil hitung laci terbaca sampai kasir menekan Selesai", async ({
  page,
}) => {
  const k = await openShiftApi(KASIR, 100000);
  const s = await k.post("sales", {
    method: "cash",
    received: 100000,
    items: [{ product_id: productId("MCB-1P-10"), qty: "1" }],
  });
  const expected = 100000 + s.total;
  await login(page, KASIR);
  await page.goto("/kasir");
  await page.getByRole("button", { name: "Tutup shift" }).click();
  const dlg = page.getByRole("dialog", { name: "Tutup shift" });
  await dlg.getByLabel("Uang fisik di laci").fill(String(expected - 2000));
  await dlg.getByRole("button", { name: "Tutup Shift" }).click();
  // hasil tetap tampil (tidak langsung diganti layar Buka Shift)
  await expect(dlg.getByText("Seharusnya menurut sistem")).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(dlg.getByText("Selisih").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Buka Shift" })).toHaveCount(0);
  await dlg.getByRole("button", { name: "Selesai" }).click();
  await expect(page.getByRole("button", { name: "Buka Shift" })).toBeVisible();
});
