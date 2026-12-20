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
} from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1000 } });

async function kasirSalesThenClose(n: number) {
  const k = await openShiftApi(KASIR);
  const ids: { id: number; invoice_no: string; items: { id: number }[] }[] = [];
  for (let i = 0; i < n; i++) {
    ids.push(
      await k.post("sales", {
        method: "cash",
        received: 200000,
        items: [{ product_id: productId("MCB-1P-10"), qty: "2" }],
      }),
    );
  }
  await k.post("shifts/close", { counted_cash: 0 });
  await k.dispose();
  return ids;
}

test("Void tunai atas shift tertutup: Pemilik wajib memilih sumber uang (kas Pemilik di luar laci)", async ({
  page,
}) => {
  const [s] = (await kasirSalesThenClose(1)) as [
    Awaited<ReturnType<typeof kasirSalesThenClose>>[number],
  ];
  const o = await openShiftApi(PEMILIK, 0);
  const closedShift = sql(`SELECT shift_id FROM sales WHERE id=${s.id}`);
  const entriesClosed = sql(`SELECT COUNT(*) FROM cash_entries WHERE shift_id=${closedShift}`);

  await login(page, PEMILIK);
  await page.goto("/riwayat");
  await page.locator("tbody tr", { hasText: s.invoice_no }).click();
  await page.getByRole("button", { name: "Batalkan Transaksi" }).click();
  const v = page.getByRole("dialog", { name: "Batalkan " + s.invoice_no });
  await v.getByLabel("Alasan pembatalan").fill("Salah barang");
  await v.getByRole("button", { name: "Batalkan Transaksi" }).click();

  // tanpa pilihan: ditolak, pilihan sumber uang muncul, tidak ada yang berubah
  await expect(v.getByRole("alert")).toContainText("Shift asal transaksi ini sudah ditutup");
  await expect(v.getByRole("group", { name: "Sumber uang yang dikembalikan" })).toBeVisible();
  expect(sql(`SELECT status FROM sales WHERE id=${s.id}`)).toBe("completed");
  await v.getByRole("button", { name: "Batalkan Transaksi" }).click();
  await expect(v.getByRole("alert")).toContainText("Shift asal transaksi ini sudah ditutup");
  await shot(page, "42-void-sumber-uang.png");

  await v.getByLabel("Kas Pemilik di luar laci (tercatat di buku kas)").check();
  await v.getByRole("button", { name: "Batalkan Transaksi" }).click();
  await expect(page.getByText(/Transaksi dibatalkan/)).toBeVisible();
  expect(sql(`SELECT status FROM sales WHERE id=${s.id}`)).toBe("void");
  expect(
    sql(
      "SELECT CONCAT(direction,':',category,':',amount) FROM cash_entries WHERE shift_id IS NULL ORDER BY id",
    ),
  ).toBe("out:Void Penjualan:104000\nin:Dana Pemilik:104000");
  expect(sql(`SELECT COUNT(*) FROM cash_entries WHERE shift_id=${closedShift}`)).toBe(
    entriesClosed,
  );
  await o.dispose();
});

test("Retur dan void atas shift tertutup lewat laci shift aktif; tanpa pilihan ditolak server", async () => {
  const [a, b] = (await kasirSalesThenClose(2)) as [
    Awaited<ReturnType<typeof kasirSalesThenClose>>[number],
    Awaited<ReturnType<typeof kasirSalesThenClose>>[number],
  ];
  const o = await openShiftApi(PEMILIK, 0);
  const activeShift = sql("SELECT id FROM shifts WHERE status='active'");
  const itemA = a.items[0]!.id;

  await expect(o.post(`sales/items/${itemA}/return`, { qty: "1" })).rejects.toThrow(/sumber uang/);
  expect(sql("SELECT COUNT(*) FROM sale_returns")).toBe("0");
  await o.post(`sales/items/${itemA}/return`, { qty: "1", cash_source: "active_shift" });
  expect(
    sql(
      `SELECT COALESCE(SUM(amount),0) FROM cash_entries WHERE shift_id=${activeShift} AND direction='out'`,
    ),
  ).toBe("52000");

  await expect(o.post(`sales/${b.id}/void`, { reason: "x" })).rejects.toThrow(/sumber uang/);
  await o.post(`sales/${b.id}/void`, { reason: "x", cash_source: "active_shift" });
  expect(
    sql(
      `SELECT COALESCE(SUM(amount),0) FROM cash_entries WHERE shift_id=${activeShift} AND direction='out'`,
    ),
  ).toBe("156000");

  // kasir tidak boleh memilih kas Pemilik tanpa PIN yang sah
  const k = await apiAs(KASIR);
  await expect(
    k.post(`sales/${a.id}/void`, { reason: "x", cash_source: "owner_cash" }),
  ).rejects.toThrow(/403/);
  await k.dispose();
  await o.dispose();
});
