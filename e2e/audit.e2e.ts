import { expect, test } from "@playwright/test";
import { KASIR, PEMILIK, apiAs, login, resetDb, shot } from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1000 } });

test("Audit log: filter pengguna/aksi/entitas/tanggal dan nilai sebelum/sesudah", async ({
  page,
}) => {
  const p = await apiAs(PEMILIK);
  await p.post("settings", { store_name: "Toko Audit Satu" });
  await p.post("settings", { store_name: "Toko Audit Dua" });
  await p.dispose();

  await login(page, PEMILIK);
  await page.goto("/audit");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  const semua = await page.locator("tbody tr").count();

  await page.getByLabel("Filter jenis aksi").selectOption("settings_update");
  await page.getByRole("button", { name: "Terapkan Filter" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.locator("tbody")).toContainText("settings_update");

  await page
    .getByRole("button", { name: /Lihat detail audit/ })
    .first()
    .click();
  const dlg = page.getByRole("dialog").first();
  await expect(dlg).toContainText("Toko Audit Satu");
  await expect(dlg).toContainText("Toko Audit Dua");
  await shot(page, "40-audit.png");
  await page.keyboard.press("Escape");

  // filter tanggal: masa depan = kosong
  await page.getByLabel("Dari tanggal").fill("2099-01-01");
  await page.getByRole("button", { name: "Terapkan Filter" }).click();
  await expect(page.getByText("Tidak ada catatan audit untuk filter ini.")).toBeVisible();

  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(Math.min(semua, 25));
});

test("Audit log: kasir ditolak server (403)", async () => {
  const k = await apiAs(KASIR);
  await expect(k.get("audit")).rejects.toThrow(/403/);
  await k.dispose();
});
