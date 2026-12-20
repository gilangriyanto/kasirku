import { expect, test } from "@playwright/test";
import { KASIR, PEMILIK, apiAs, login, resetDb, shot, sql } from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1400 } });

test("Pengaturan: validasi gagal, simpan profil/aturan/diskon grup, tercatat di audit, PIN diubah", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/pengaturan");
  await expect(page.getByLabel("Nama toko")).not.toHaveValue("");

  // jalur gagal (validasi UI)
  const nama = await page.getByLabel("Nama toko").inputValue();
  await page.getByLabel("Nama toko").fill("");
  await page.getByRole("button", { name: "Simpan Pengaturan" }).click();
  await expect(page.locator(".form-error").first()).toContainText("Nama toko tidak boleh kosong");
  await page.getByLabel("Nama toko").fill("Toko Margo Uji");
  await page.getByLabel("Tarif PPN").fill("150");
  await page.getByRole("button", { name: "Simpan Pengaturan" }).click();
  await expect(page.locator(".form-error").first()).toContainText(
    "Tarif PPN harus angka 0 sampai 100",
  );
  expect(sql("SELECT v FROM settings WHERE k='store_name'")).toBe(nama);

  // jalur utama
  await page.getByLabel("Tarif PPN").fill("11");
  await page.getByLabel("Diskon grup Teknisi").fill("12");
  await page.getByLabel("Batas diskon kasir").fill("5");
  await page.getByLabel("Mode void kasir").selectOption("off");
  await page.getByRole("button", { name: "Simpan Pengaturan" }).click();
  await expect(page.getByText("Pengaturan disimpan").first()).toBeVisible();
  expect(sql("SELECT v FROM settings WHERE k='store_name'")).toBe("Toko Margo Uji");
  expect(sql("SELECT v FROM settings WHERE k='group_discount_teknisi'")).toBe("12");
  expect(sql("SELECT v FROM settings WHERE k='cashier_max_discount_pct'")).toBe("5");
  expect(sql("SELECT v FROM settings WHERE k='cashier_void'")).toBe("off");
  expect(sql("SELECT COUNT(*) FROM audit_log WHERE action='settings_update'")).not.toBe("0");
  await shot(page, "39-pengaturan.png");

  // PIN: gagal lalu berhasil
  await page.getByLabel("Password saat ini").fill("Pemilik-Dev1");
  await page.getByLabel("PIN baru").fill("12ab");
  await page.getByRole("button", { name: "Ubah PIN" }).click();
  await expect(page.getByText("PIN harus 6 angka")).toBeVisible();
  await page.getByLabel("PIN baru").fill("135790");
  await page.getByRole("button", { name: "Ubah PIN" }).click();
  await expect(page.getByText("PIN Pemilik diubah").first()).toBeVisible();

  // tautan Pembaruan Database
  await page.getByRole("link", { name: "Buka Pembaruan Database" }).click();
  await expect(page).toHaveURL(/\/pembaruan/);
});

test("Pengaturan: kasir ditolak server (403) dan logo SVG ditolak di UI", async ({ page }) => {
  const k = await apiAs(KASIR);
  await expect(k.post("settings", { store_name: "Retas" })).rejects.toThrow(/403/);
  await k.dispose();
  expect(sql("SELECT v FROM settings WHERE k='store_name'")).not.toBe("Retas");

  await login(page, PEMILIK);
  await page.goto("/pengaturan");
  await page.getByLabel("File logo").setInputFiles({
    name: "x.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
  });
  await expect(page.locator(".form-error").first()).toContainText("bukan SVG");
});

test("Cadangan database: Pemilik membuat dan mengunduh cadangan (tercatat di audit); kasir ditolak server", async ({
  page,
}) => {
  const k = await apiAs(KASIR);
  await expect(k.get("backups")).rejects.toThrow(/403/);
  await expect(k.post("backups", {})).rejects.toThrow(/403/);
  await k.dispose();

  await login(page, PEMILIK);
  await page.goto("/pengaturan");
  const panel = page.locator(".panel", { hasText: "Cadangan Database" });
  await expect(panel).toBeVisible();
  const dl = page.waitForEvent("download", { timeout: 15_000 });
  await panel.getByRole("button", { name: /Buat & Unduh Cadangan/ }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^kasirku-\d{8}-\d{6}-manual-[0-9a-f]{16}\.sql$/);
  await expect(panel.getByRole("table", { name: "Daftar cadangan" })).toContainText(
    file.suggestedFilename(),
  );
  expect(sql("SELECT COUNT(*) FROM audit_log WHERE action='db_backup_manual'")).toBe("1");
  expect(sql("SELECT COUNT(*) FROM audit_log WHERE action='db_backup_download'")).toBe("1");
  await panel.screenshot({ path: "docs/screenshots/43-cadangan.png" });
});
