import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  KASIR,
  PEMILIK,
  addProduct,
  apiAs,
  customerId,
  fillLogin,
  login,
  openShift,
  openShiftApi,
  payButton,
  productId,
  resetDb,
  setQty,
  settledTotal,
  sql,
} from "./helpers";

// Foto layar untuk panduan pengguna (docs/PANDUAN-*.md), dari aplikasi sungguhan dengan data
// contoh bertema toko listrik dan profil "Toko Margo". Jalankan: npm run panduan:foto
// Semua foto sama ukuran (1280x960, skala 1,5). Tidak ada password/PIN/alamat server di layar.

const OUT = path.resolve(import.meta.dirname, "..", "docs", "panduan", "gambar");
const tpl = (f: string) => path.resolve(import.meta.dirname, "..", "docs", "template-data", f);

async function snap(page: Page, name: string, opts: { keepScroll?: boolean } = {}) {
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
  if (!opts.keepScroll) await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);
  // Kalau ada dialog terbuka, foto dipotong di sekitar dialog supaya tulisannya besar dan terbaca saat dicetak.
  const dlg = page.locator('[role="dialog"]:visible').last();
  const box = (await dlg.count()) ? await dlg.boundingBox() : null;
  if (box && box.width > 200) {
    const pad = 28;
    const vp = page.viewportSize() ?? { width: 1280, height: 960 };
    const x = Math.max(0, box.x - pad);
    const y = Math.max(0, box.y - pad);
    const w = Math.min(vp.width - x, box.width + pad * 2);
    const h = Math.min(vp.height - y, box.height + pad * 2);
    await page.screenshot({
      path: path.join(OUT, name + ".png"),
      clip: { x, y, width: w, height: h },
    });
    return;
  }
  await page.screenshot({ path: path.join(OUT, name + ".png") });
}

/** Gulir sampai judul bagian berada di atas layar. */
async function scrollToHeading(page: Page, text: string) {
  await page.getByRole("heading", { name: text }).evaluate((el) => {
    const top = el.getBoundingClientRect().top + window.scrollY - 24;
    window.scrollTo(0, top);
  });
  await page.waitForTimeout(300);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  resetDb();
  // profil toko
  sql("UPDATE settings SET v='Toko Margo' WHERE k='store_name'");
  sql("UPDATE settings SET v='Jl. Pahlawan No. 21, Cilacap' WHERE k='address'");
  sql("UPDATE settings SET v='0812-3456-7000' WHERE k='phone'");
  sql(
    "UPDATE settings SET v='Terima kasih sudah berbelanja di Toko Margo' WHERE k='receipt_footer'",
  );

  // riwayat penjualan beberapa hari (kasir), supaya dasbor dan laporan terlihat hidup
  const k = await openShiftApi(KASIR, 200000);
  const p = (code: string) => productId(code);
  const sales: { body: Record<string, unknown>; back: number }[] = [
    {
      body: {
        method: "cash",
        received: 100000,
        items: [{ product_id: p("KBL-NYM-215"), qty: "10" }],
      },
      back: 5,
    },
    {
      body: { method: "cash", received: 200000, items: [{ product_id: p("MCB-1P-16"), qty: "3" }] },
      back: 4,
    },
    {
      body: {
        method: "qris",
        payment_ref: "QR-1021",
        items: [{ product_id: p("LMP-LED-9"), qty: "12" }],
      },
      back: 4,
    },
    {
      body: { method: "cash", received: 60000, items: [{ product_id: p("PKU-5CM"), qty: "2.5" }] },
      back: 3,
    },
    {
      body: {
        method: "cash",
        received: 150000,
        items: [
          { product_id: p("STK-IN-1"), qty: "6" },
          { product_id: p("SKT-IN-1"), qty: "4" },
        ],
      },
      back: 3,
    },
    {
      body: {
        method: "cash",
        received: 500000,
        items: [{ product_id: p("KBL-NYM-225"), qty: "25" }],
      },
      back: 2,
    },
    {
      body: {
        method: "transfer",
        payment_ref: "TRF-5530",
        items: [{ product_id: p("PIP-PVC-34"), qty: "8" }],
      },
      back: 2,
    },
    {
      body: {
        method: "cash",
        received: 100000,
        items: [
          { product_id: p("LKB-ISO"), qty: "5" },
          { product_id: p("FIT-LAMP-E27"), qty: "3" },
        ],
      },
      back: 1,
    },
    {
      body: { method: "cash", received: 300000, items: [{ product_id: p("MCB-2P-16"), qty: "2" }] },
      back: 1,
    },
    {
      body: {
        method: "cash",
        received: 200000,
        items: [
          { product_id: p("KBL-NYA-15"), qty: "30" },
          { product_id: p("LMP-LED-15"), qty: "2" },
        ],
      },
      back: 0,
    },
    {
      body: {
        method: "bon",
        customer_id: customerId("CV Karya Mandiri"),
        items: [{ product_id: p("MCB-1P-10"), qty: "6" }],
      },
      back: 0,
    },
    {
      body: {
        method: "bon",
        customer_id: customerId("Pak Joko"),
        items: [{ product_id: p("KBL-NYM-325"), qty: "20" }],
      },
      back: 0,
    },
  ];
  for (const s of sales) {
    const r = await k.post("sales", s.body);
    if (s.back > 0)
      sql(`UPDATE sales SET sold_at = sold_at - INTERVAL ${s.back} DAY WHERE id = ${r.id}`);
  }
  const expected = Number(
    sql(
      "SELECT COALESCE(SUM(total),0) FROM sales WHERE method='cash' AND status='completed' AND shift_id IS NOT NULL",
    ),
  );
  await k.post("shifts/close", { counted_cash: 200000 + expected });
  await k.dispose();
});

test("Foto panduan kasir", async ({ page }) => {
  // k01 login
  await page.goto("/login");
  await expect(page.getByText("Selamat datang kembali")).toBeVisible();
  await snap(page, "k01-login");

  await login(page, KASIR);
  await snap(page, "k02-buka-shift");
  await page.getByLabel("Modal awal laci").fill("200000");
  await page.getByRole("button", { name: "Buka Shift" }).click();
  await expect(page.getByLabel("Cari produk atau barcode")).toBeVisible();

  // k03 keranjang: kabel per meter, paku per kg, lampu per dus
  const kabel = "Kabel NYA 1x1,5 mm (Supreme)";
  const paku = "Paku 5 cm (curah)";
  const led = "Lampu LED 9 Watt Putih";
  await addProduct(page, kabel);
  await setQty(page, kabel, "2,5");
  await addProduct(page, paku);
  await setQty(page, paku, "0,75");
  await addProduct(page, led);
  await page.getByLabel("Satuan " + led).selectOption({ label: "dus (=12 pcs)" });
  await settledTotal(page);
  await snap(page, "k03-keranjang");

  // k04 pilih pelanggan
  await page.getByLabel("Pilih pelanggan").click();
  await expect(page.getByLabel("Cari pelanggan")).toBeVisible();
  await snap(page, "k04-pilih-pelanggan");
  await page.keyboard.press("Escape");

  // k05 diskon besar meminta PIN
  await page.getByLabel("Jenis diskon").selectOption("%");
  await page.getByLabel("Diskon transaksi").fill("20");
  await settledTotal(page);
  await payButton(page).click();
  const dlg = page.getByRole("dialog", { name: "Pembayaran" });
  await dlg.getByRole("button", { name: "Uang Pas" }).click();
  await expect(dlg.getByLabel("PIN Pemilik")).toBeVisible();
  await snap(page, "k05-diskon-pin");
  await page.keyboard.press("Escape");
  await page.getByLabel("Diskon transaksi").fill("");

  // k06 tahan transaksi
  await page.getByRole("button", { name: "Tahan Transaksi" }).click();
  await expect(page.locator(".cart-item")).toHaveCount(0);
  await page.getByRole("button", { name: /Transaksi Ditahan \(1\)/ }).click();
  await expect(page.getByRole("dialog", { name: "Transaksi Ditahan" })).toBeVisible();
  await snap(page, "k06-tahan");
  await page
    .getByRole("dialog", { name: "Transaksi Ditahan" })
    .getByRole("button", { name: "Lanjutkan" })
    .click();
  await expect(page.locator(".cart-item", { hasText: kabel })).toBeVisible();

  // k07 bayar tunai
  await settledTotal(page);
  await payButton(page).click();
  const pay = page.getByRole("dialog", { name: "Pembayaran" });
  await pay.getByLabel("Uang diterima").fill("250000");
  await expect(pay.getByText("Kembalian (pratinjau)")).toBeVisible();
  await snap(page, "k07-bayar");

  // k09 koneksi putus: permintaan bayar gagal di jaringan, lalu "Coba lagi"
  await page.route("**/api/sales", (route) =>
    route.request().method() === "POST" ? route.abort("connectionfailed") : route.continue(),
  );
  await pay.getByRole("button", { name: "Selesaikan Pembayaran" }).click();
  await expect(pay.getByRole("button", { name: /Coba lagi/ })).toBeVisible();
  await snap(page, "k09-koneksi-putus");
  await page.unroute("**/api/sales");
  await pay.getByRole("button", { name: /Coba lagi/ }).click();
  const done = page.getByRole("dialog", { name: "Pembayaran Berhasil" });
  await expect(done).toBeVisible();
  await page.waitForTimeout(600);
  await snap(page, "k08-struk");
  await page.getByRole("button", { name: "Transaksi Baru" }).click();

  // k10 retur dari Riwayat Transaksi (kasir wajib PIN Pemilik)
  await page.goto("/riwayat");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await page.locator("tbody tr").first().click();
  const detail = page.getByRole("dialog").first();
  await detail
    .getByRole("button", { name: /^Retur / })
    .first()
    .click();
  const ret = page.getByRole("dialog", { name: /^Retur / });
  await ret.getByLabel("Jumlah retur").fill("1");
  await ret.getByLabel("Catatan retur").fill("Barang tidak cocok");
  await expect(ret.getByLabel("PIN Pemilik")).toBeVisible();
  await snap(page, "k10-retur");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  // k11 tutup shift: hitung laci
  await page.goto("/kasir");
  await page.getByRole("button", { name: "Tutup shift" }).click();
  const tutup = page.getByRole("dialog", { name: "Tutup shift" });
  await tutup.getByLabel("Uang fisik di laci").fill("410500");
  await snap(page, "k11-tutup-shift");
  await tutup.getByRole("button", { name: "Tutup Shift" }).click();
  await expect(tutup.getByText("Selisih").first()).toBeVisible();
  await snap(page, "k12-tutup-shift-hasil");
});

test("Foto panduan pemilik", async ({ page }) => {
  await login(page, PEMILIK);

  // p01 dasbor (menu lengkap Pemilik di kiri)
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Dashboard" }).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await snap(page, "p01-dasbor");

  // p02, p03 pengaturan
  await page.goto("/pengaturan");
  await expect(page.getByLabel("Nama toko")).toHaveValue("Toko Margo");
  await snap(page, "p02-profil-toko");
  await scrollToHeading(page, "Aturan Kasir");
  await snap(page, "p03-aturan-kasir", { keepScroll: true });

  // p04 tambah pengguna (tidak disimpan)
  await page.goto("/pengguna");
  await page.getByRole("button", { name: "Tambah Pengguna" }).click();
  const u = page.getByRole("dialog").first();
  await u.getByLabel("Nama pengguna").fill("Kasir Dua");
  await u.getByLabel("Username").fill("kasir2");
  await u.getByLabel("Password sementara").fill("Ganti-Saya-91");
  await snap(page, "p04-tambah-pengguna");
  await page.keyboard.press("Escape");

  // p05 impor produk dari template (pratinjau, tidak disimpan)
  await page.goto("/produk");
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("File CSV produk").setInputFiles(tpl("produk.csv"));
  await expect(page.getByRole("button", { name: "Simpan 3 produk" })).toBeEnabled();
  await snap(page, "p05-impor-produk");
  await page.keyboard.press("Escape");

  // p06 impor pelanggan + bon awal (disimpan)
  await page.goto("/pelanggan");
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page.getByLabel("File CSV pelanggan").setInputFiles(tpl("pelanggan.csv"));
  await expect(page.getByRole("button", { name: "Simpan 3 baris" })).toBeEnabled();
  await snap(page, "p06-impor-pelanggan");
  await page.getByRole("button", { name: "Simpan 3 baris" }).click();
  await expect(page.getByText("Saldo awal 2 faktur")).toBeVisible();

  // p07, p08 koreksi saldo awal
  await page.getByLabel("Cari pelanggan").fill("Pak Budi Teknik");
  await page.getByRole("row", { name: /Pak Budi Teknik/ }).click();
  await expect(page.getByRole("button", { name: "Koreksi saldo awal" })).toBeVisible();
  await snap(page, "p07-detail-saldo-awal");
  await page.getByRole("button", { name: "Koreksi saldo awal" }).click();
  await page.getByLabel("Nominal baru").fill("1200000");
  await page.getByLabel("Alasan koreksi").fill("Salah ketik nominal");
  await snap(page, "p08-koreksi-saldo-awal");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  // p09 pembelian tempo dari supplier
  await page.goto("/pembelian");
  await page.getByRole("button", { name: "Catat Pembelian" }).click();
  const b = page.getByRole("dialog").first();
  await b
    .getByRole("combobox", { name: "Supplier" })
    .selectOption({ label: "CV Sumber Listrik Jaya" });
  await b.getByRole("combobox", { name: "Pembayaran" }).selectOption("tempo");
  await b.getByLabel("Cari produk baris 1").fill("MCB-1P-10");
  const sel = b.getByLabel("Produk baris 1", { exact: true });
  await expect(sel.locator("option")).toHaveCount(2);
  await sel.selectOption({ index: 1 });
  await b.getByLabel("Satuan beli baris 1").selectOption({ label: "dus (isi 12)" });
  await b.getByLabel("Jumlah baris 1", { exact: true }).fill("2");
  await b.getByLabel("Harga beli baris 1").fill("420000");
  await b.getByLabel("Tanggal jatuh tempo").fill("2027-01-31");
  await b.getByRole("heading", { name: "Catat Pembelian" }).click();
  await snap(page, "p09-pembelian");
  await b.getByRole("button", { name: "Simpan Pembelian" }).click();
  await expect(b).toBeHidden();

  // p10 bayar bon pelanggan
  await page.goto("/pelanggan");
  await page.getByLabel("Cari pelanggan").fill("Karya Mandiri");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.locator("tbody tr").first().click();
  const c = page.getByRole("dialog").first();
  await c.getByLabel("Jumlah pembayaran").fill("100000");
  await snap(page, "p10-bayar-bon");
  await c.getByRole("button", { name: "Catat Pembayaran" }).click();
  await expect(c.getByRole("status")).toBeVisible();
  await snap(page, "p11-bayar-bon-hasil");

  // p12 bayar hutang supplier
  await page.goto("/supplier");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.locator("tbody tr").first().click();
  const s = page.getByRole("dialog").first();
  await s.getByLabel("Jumlah pembayaran").fill("300000");
  await snap(page, "p12-bayar-hutang");
  await page.keyboard.press("Escape");

  // p13 opname
  await page.goto("/stok");
  await page.getByText("Stok Opname", { exact: true }).first().click();
  await page.getByRole("button", { name: "Sesi Opname Baru" }).click();
  await page.getByRole("button", { name: "Mulai Opname" }).click();
  const o = page.getByRole("dialog");
  await expect(o).toContainText("Opname OP-");
  await o.getByLabel("Cari produk dalam opname").fill("MCB-1P");
  const row = o.locator("tbody tr").first();
  await expect(row).toBeVisible();
  const ref = Number(sql("SELECT stock FROM products WHERE code='MCB-1P-10'"));
  await o
    .locator("tbody tr", { hasText: "10A" })
    .getByRole("textbox", { name: /^Fisik/ })
    .fill(String(ref - 2));
  await snap(page, "p13-opname");
  await page.keyboard.press("Escape");

  // p14 laporan, p15 shift
  await page.goto("/laporan");
  await expect(page.getByText(/Penjualan/).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await snap(page, "p14-laporan");
  await page.goto("/shift");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await snap(page, "p15-shift");

  // p16 batalkan transaksi (transaksi Pemilik sendiri, shift masih berjalan)
  const own = await openShiftApi(PEMILIK, 0);
  const sale = await own.post("sales", {
    method: "cash",
    received: 50000,
    items: [{ product_id: productId("LKB-ISO"), qty: "2" }],
  });
  await page.goto("/riwayat");
  await page.locator("tbody tr", { hasText: sale.invoice_no }).click();
  await page.getByRole("button", { name: "Batalkan Transaksi" }).click();
  const v = page.getByRole("dialog", { name: "Batalkan " + sale.invoice_no });
  await v.getByLabel("Alasan pembatalan").fill("Pelanggan tidak jadi membeli");
  await snap(page, "p16-batalkan");
  await page.keyboard.press("Escape");
  await own.dispose();

  // p17 ganti PIN, p18 cadangan
  await page.goto("/pengaturan");
  await expect(page.getByLabel("Nama toko")).toHaveValue("Toko Margo");
  await scrollToHeading(page, "PIN Pemilik");
  await snap(page, "p17-ganti-pin", { keepScroll: true });
  const download = page.waitForEvent("download", { timeout: 20_000 });
  await page.getByRole("button", { name: /Buat & Unduh Cadangan/ }).click();
  await download;
  await expect(page.getByRole("table", { name: "Daftar cadangan" })).toContainText(".sql");
  await scrollToHeading(page, "Cadangan Database");
  await snap(page, "p18-cadangan", { keepScroll: true });
});
