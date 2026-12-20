import { expect, test } from "@playwright/test";
import { KASIR, PEMILIK, apiAs, login, resetDb, shot, sql } from "./helpers";

test.beforeEach(() => resetDb());
test.use({ viewport: { width: 1366, height: 1000 } });

test("Pengguna: tambah kasir, reset password, nonaktifkan (sesi diakhiri, login ditolak), aktifkan lagi", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/pengguna");
  await expect(page.locator("tbody tr")).toHaveCount(2);

  await page.getByRole("button", { name: "Tambah Pengguna" }).click();
  const dlg = page.getByRole("dialog").first();
  // jalur gagal: password lemah / terlalu pendek, username salah
  await dlg.getByLabel("Nama pengguna").fill("Kasir Dua");
  await dlg.getByLabel("Username").fill("Kasir Dua!");
  await dlg.getByLabel("Password sementara").fill("abc");
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg).toContainText("Username 3 sampai 50 karakter");
  await dlg.getByLabel("Username").fill("kasir2");
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg).toContainText("minimal 8 karakter");
  await dlg.getByLabel("Password sementara").fill("password");
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg.locator(".form-error")).toContainText("terlalu mudah ditebak");
  expect(sql("SELECT COUNT(*) FROM users WHERE username='kasir2'")).toBe("0");

  await dlg.getByLabel("Password sementara").fill("Sementara-77x");
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg).toBeHidden();
  expect(sql("SELECT must_change_password FROM users WHERE username='kasir2'")).toBe("1");
  expect(sql("SELECT role FROM users WHERE username='kasir2'")).toBe("cashier");
  await expect(page.locator("tbody")).toContainText("Wajib ganti password");
  await shot(page, "37-pengguna.png");

  // reset password
  await page.getByRole("button", { name: "Reset password Kasir Dua" }).click();
  await dlg.getByLabel("Password sementara baru").fill("Reset-Baru-88y");
  await dlg.getByRole("button", { name: "Reset Password" }).click();
  await expect(dlg).toBeHidden();
  const k2 = await apiAs({ username: "kasir2", password: "Reset-Baru-88y" });
  await k2.dispose();

  // nonaktifkan lalu login ditolak
  await page.getByRole("button", { name: "Nonaktifkan Kasir Dua" }).click();
  await page
    .getByRole("button", { name: /^(Ya|Lanjut|Konfirmasi|Nonaktifkan)/ })
    .last()
    .click();
  await expect(page.locator("tbody tr", { hasText: "Kasir Dua" })).toContainText("Nonaktif");
  expect(sql("SELECT active FROM users WHERE username='kasir2'")).toBe("0");
  await expect(apiAs({ username: "kasir2", password: "Reset-Baru-88y" })).rejects.toThrow();

  await page.getByRole("button", { name: "Aktifkan Kasir Dua" }).click();
  await expect(page.locator("tbody tr", { hasText: "Kasir Dua" })).toContainText("Aktif");
  expect(sql("SELECT active FROM users WHERE username='kasir2'")).toBe("1");
  expect(
    sql(
      "SELECT COUNT(*) FROM audit_log WHERE action IN ('user_create','user_reset_password','user_deactivate','user_activate')",
    ),
  ).toBe("4");
});

test("Pengguna: Pemilik terakhir tidak bisa diturunkan; tidak bisa menonaktifkan diri sendiri; Kasir ditolak", async ({
  page,
}) => {
  await login(page, PEMILIK);
  await page.goto("/pengguna");
  await page.getByRole("button", { name: "Edit Pemilik Toko" }).click();
  const dlg = page.getByRole("dialog").first();
  await dlg.getByRole("combobox", { name: "Role" }).selectOption("cashier");
  await dlg.getByRole("button", { name: "Simpan" }).click();
  await expect(dlg.locator(".form-error")).toContainText("Pemilik terakhir");
  expect(sql("SELECT role FROM users WHERE username='pemilik'")).toBe("owner");
  await shot(page, "38-pengguna-pemilik-terakhir.png");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Nonaktifkan Pemilik Toko" })).toHaveCount(0); // tidak ada tombol untuk diri sendiri
  await expect(page.getByRole("button", { name: "Reset password Pemilik Toko" })).toHaveCount(0);

  const owner = await apiAs(PEMILIK);
  const myId = Number(sql("SELECT id FROM users WHERE username='pemilik'"));
  await expect(owner.post(`users/${myId}/active`, { active: false })).rejects.toThrow(
    /menonaktifkan akun Anda sendiri|Pemilik terakhir/,
  );

  const kasir = await apiAs(KASIR);
  await expect(kasir.get("users")).rejects.toThrow(/403/);
  await expect(
    kasir.post("users", { name: "X", username: "xxx", password: "Abcdefg-123" }),
  ).rejects.toThrow(/403/);
});
