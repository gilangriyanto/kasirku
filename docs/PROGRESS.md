# Progres

> Baca file ini dulu di awal setiap sesi.

## PDF panduan untuk client

- Tiga PDF dibuat dari sumber Markdown: `npm run panduan:pdf` -> `dist-panduan/` (tidak masuk Git): Panduan Pemilik, Panduan Kasir, Kartu Ringkas Kasir (1 halaman A4). Sampul dari `docs/panduan/panduan.config.json` (kolom kosong tidak ditampilkan).
- Foto layar panduan diambil ulang dengan `npm run panduan:foto` (data toko listrik, profil Toko Margo; tanpa password/PIN dev) ke `docs/panduan/gambar/`. Pemeriksaan visual per halaman: `npm run panduan:periksa -- <bagian nama berkas>`.
- Sumber `docs/PANDUAN-*.md` ditulis ulang (koreksi klaim PIN, nama tombol disamakan dengan aplikasi, bahasa awam).
- Bug ditemukan saat memotret dan diperbaiki: hasil hitung laci (Tutup shift lewat layar Kasir) hilang karena halaman langsung berganti ke Buka Shift; kini hasil tampil sampai kasir menekan Selesai (tes e2e baru). Tombol Koreksi saldo awal dipindah ke sel Faktur agar tidak terpotong.
- Catatan: teks pratinjau impor di aplikasi masih menyebut `docs/template-data`; client tidak punya folder itu (template diserahkan bersama panduan).
## rc2 - koreksi saldo awal dan panduan pengguna

- **Koreksi saldo awal oleh Pemilik** (`OpeningService`, `POST openings/{customers|suppliers}/{id}/correct`): ubah nominal/jatuh tempo atau batalkan, hanya selama belum ada pembayaran atau retur; wajib alasan dan PIN Pemilik (`Approval::confirmOwner`, PIN tetap diminta walau Pemilik); audit `opening_update`/`opening_cancel` dengan nilai sebelum/sesudah; tanpa gerakan kas/stok. UI: tombol "Koreksi saldo awal" di detail Pelanggan/Supplier. Tes backend dan e2e (`data-awal`, termasuk penolakan setelah ada pembayaran, PIN salah, tanpa alasan, kasir 403). Lihat `docs/DECISIONS.md`.
- **Panduan pengguna**: `docs/PANDUAN-KASIR.md` dan `docs/PANDUAN-PEMILIK.md` (bahasa sederhana, langkah bernomor, screenshot dari `docs/screenshots/`, termasuk `44-koreksi-saldo-awal.png`).
## Penutup Langkah 4 - data besar, data awal client, rc1

- **e2e penuh mode paket diulang dua kali setelah perbaikan tes pemilihan pelanggan: 62/62 dan 62/62** (mode dev 62/62; 62 = 61 lama + tes `data-awal`).
- **Backup/restore data besar** (perf.php: 50.000 faktur, 149.862 item, 281.202 baris, 28 tabel; PHP 8.6, `max_execution_time=30`, `memory_limit=128M`; MariaDB 10.11 XAMPP). Alat ukur: `backup.php`/`restore.php` kini mencetak waktu dan memori puncak.

| Jalur | Data | Waktu | Memori puncak | Ukuran | Hasil |
| --- | --- | --- | --- | --- | --- |
| Cron `backup.php --tag=harian` | 281.202 baris | 2,2 dtk | 4 MB | 36,2 MB (.sql) | lulus |
| Tombol web "Buat & Unduh" (POST backups) | 281.206 baris | 2,4 dtk | 2 MB | 36,2 MB | lulus |
| Unduh web (GET backups/{berkas}, kini streaming `readfile`) | 36,2 MB | 0,1 dtk | 2 MB | isi identik (hash sama) | lulus |
| Restore CLI `restore.php --yes` (termasuk cadangan pengaman 36 MB) | 281.202 baris, diverifikasi sama | 36,3 dtk | 4 MB | - | lulus (CLI tanpa batas waktu web) |
| phpMyAdmin 5.2.3 XAMPP bawaan (upload 40M, waktu 120 dtk) | 36,2 MB | 46 dtk | - | - | lulus (281.202 baris sama) |
| phpMyAdmin dengan batas 30 dtk | 36,2 MB | berhenti di ~25 dtk | - | - | GAGAL: impor parsial (15 dari 28 tabel), "lanjutkan" macet; solusi: pakai `restore.php` (Terminal/cron) |

  Perbaikan: unduhan tidak lagi memuat seluruh berkas ke memori (sebelumnya `file_get_contents` = ukuran berkas di memori; di batas 128 MB akan gagal pada cadangan sekitar 100 MB). Tombol web diberi batas waktu 25 dtk (di bawah `max_execution_time`); bila terlewati, cadangan setengah jadi dihapus dan Pemilik diarahkan ke cadangan harian cron di daftar yang sama (ada tes). Kompresi gzip tidak dibuat: tidak ada jalur yang melewati batas, dan restore lewat phpMyAdmin membutuhkan .sql. Catatan kuota disk: cadangan harian x 14 (36 MB x 14 = 0,5 GB pada data sebesar ini).
- **Data awal client**: stok awal impor produk = mutasi `initial` (sudah, kini ada tesnya, bukan pembelian). Baru: migrasi `008_saldo_awal` (`is_opening` di `sales` dan `purchases`), `OpeningCsv` (impor CSV dua tahap pelanggan+`bon_awal` dan supplier+`hutang_awal`, endpoint `POST customers/import` dan `suppliers/import`, hanya Pemilik), tombol Import CSV di halaman Pelanggan/Supplier. Saldo awal = faktur terbuka biasa tanpa item/stok/kas, dikecualikan dari laporan penjualan/laba dan riwayat transaksi, ikut laporan hutang-piutang, dibayar dengan alokasi normal, tidak bisa di-void sebagai penjualan, tidak bisa diimpor dua kali per orang. Tes backend (4 baru + 1) dan e2e `data-awal` (mengimpor template apa adanya).
- **Template client**: `docs/template-data/{produk,pelanggan,supplier}.csv` (BOM UTF-8, pemisah `;`, 3 baris contoh) dan `docs/TEMPLATE-DATA.md`.
- Keterbatasan: jatuh tempo bawaan supplier memakai pengaturan "tempo bon" yang sama.
## Langkah 4 - SPA statis dan paket deploy cPanel (menunggu konfirmasi pemilik)

Commit: keputusan void/retur tunai (`881064a`) dan Langkah 4 (commit terakhir). Panduan pasang: `docs/DEPLOY.md`.

- **Keputusan void/retur tunai** (DECISIONS.md): shift asal terbuka -> uang keluar di shift asal; shift asal tertutup -> wajib pilih sumber (laci shift aktif, atau kas Pemilik di luar laci; kas Pemilik hanya Pemilik atau kasir dengan PIN sah). Tes backend + e2e (`sumber-uang`), tes penguncian transaksi setelah shift ditutup, screenshot 33/34/36/38/41 diperiksa dan dua cacat tampilan diperbaiki (panel filter kosong, subjudul modal ganda).
- **SPA statis murni**: Vite + TanStack Router (tanpa SSR, tanpa Cloudflare/Nitro). Dihapus semua sisa Lovable (`.lovable`, `lovable-error-reporting`, `error-capture`, tagger, wrangler, `server.ts`/`start.ts`). Bukti: grep bersih dan e2e `jaringan` (semua request 15 halaman hanya ke origin sendiri, tanpa pageerror).
- **Tata letak hosting**: zip = isi `public_html` (`index.html`, `assets/`, `.htaccess`, `api/`, `install/`). Rahasia dan data di `kasirku_data/` (config.php, backups/, install.lock) di LUAR `public_html`; jalurnya ditentukan satu tempat (`kasirku_data_dir()` di `bootstrap.php`: env `KASIRKU_DATA_DIR` -> `api/data-path.php` -> sejajar `public_html` -> sejajar folder kode). Domain utama maupun subdomain didukung.
- **cek.php** (diunggah sendirian): PHP >= 8.1, ekstensi, batas unggah, memori, HTTPS, zona waktu, folder, uji mod_rewrite lewat browser, uji database opsional (versi, InnoDB, hak akses, GET_LOCK, snapshot); tombol "Hapus cek.php sekarang" dan banner peringatan.
- **Instalasi sekali pakai** (`install/`, kelas `Installer`): kunci instalasi acak per paket, hanya database KOSONG, semua migrasi, akun Pemilik + PIN, `config.php` 0600, `install.lock` ditulis terakhir; gagal di tengah -> database dikosongkan lagi. Menolak kedua kali. Menolak folder data di dalam web.
- **Cadangan**: `backup.php` (cron, PHP murni tanpa mysqldump, rotasi harian 14), `restore.php` (verifikasi hitungan + cadangan pengaman), `GET/POST backups` dan unduh untuk Pemilik (Pengaturan > Cadangan Database, diaudit). Bug ditemukan e2e: `POST backups` dibungkus transaksi Idempotency sehingga snapshot putus dan respons 500; sekarang dikecualikan (aman diulang).
- **`npm run package`** (`tools/package.mjs`): build + zip murni Node ke `dist-paket/kasirku-<versi>.zip`, plus `cek.php` dan `kunci-instalasi.txt` di sampingnya (di luar zip). Tidak ada tes, seed-dev, sync-schema, make-owner, config.php, node_modules; skrip gagal bila ada berkas terlarang.
- **Uji paket seperti hosting** (`backend/tests/uji-paket.ps1`): zip diekstrak ke folder dengan `public_html` + `kasirku_data`, disajikan Apache XAMPP kedua (port 8190, AllowOverride All): aturan .htaccess (SPA fallback, blokir `api/src`, `api/tools`, `api/migrations`, dotfile, redirect HTTPS untuk host non-localhost), instalasi lewat HTTP ke DB kosong, kunci salah ditolak, install terkunci/terhapus. 24/24 lulus. Suite e2e PENUH dijalankan ke hasil build itu (`E2E_BASE_URL=http://127.0.0.1:8190`, config `PAKET` di `playwright.config.ts`).
- **Restore dibuktikan di XAMPP** (UJI-TOKO 14): cadangan lewat `backup.php` -> `DROP DATABASE` -> `restore.php --yes` -> CHECKSUM semua 28 tabel sama, login jalan; juga lewat `mysql < berkas.sql` (padanan phpMyAdmin). Tes backend otomatis: "UJI-TOKO 14", rotasi, cadangan dari web, instalasi sekali pakai.

### Hasil verifikasi Langkah 4
Lihat laporan akhir di pesan penutup sesi (angka: backend 103/103 di PHP 8.6 dan 8.1.31, smoke HTTP 95/95 dan lewat Apache, tsc 0, npm test, lint 0 error, build OK, e2e penuh mode dev dan mode paket).

### Yang belum terbukti (Langkah 4)
- Hosting cPanel sungguhan (CloudLinux/LiteSpeed, AutoSSL, MultiPHP, cron di hosting): diuji pada Apache XAMPP saja. LiteSpeed membaca `.htaccess` mirip tetapi belum dicoba.
- MySQL 5.7 sungguhan (diuji MariaDB 10.11; kode dijaga kompatibel).
- Restore lewat phpMyAdmin asli (hanya padanan `mysql < berkas`), batas unggah phpMyAdmin pada cadangan besar.
- Printer termal fisik dan perangkat kasir sungguhan.
- Perilaku bila hosting mematikan `ini_set`/`set_time_limit` (cek.php memperingatkan).
## Langkah 3C - Dashboard, Laporan, Shift, Pengguna, Pengaturan, Audit log, bersih-bersih demo (disetujui)

Commit lokal per bagian: koreksi 3B (`155c8b4`), Dashboard+Laporan, Shift, Pengguna+Pengaturan (`3a85e80`), Audit log (`664333a`), pembersihan demo + tes Tahan transaksi + dokumen (commit terakhir). Semua halaman menu kini tersambung ke API.

- **Dashboard** (`dasbor.tsx`): semua angka dari `GET dashboard`, hari ini WIB, void dilaporkan terpisah, top 5 berlabel periode dari server, peringatan HPP belum diketahui.
- **Laporan** (`laporan.tsx`): 7 tab, filter, ekspor CSV, penanda HPP belum diketahui, tabel void terpisah.
- **Shift** (`shift-semua.tsx`, backend baru `GET shifts`, `GET shifts/{id}`): Pemilik melihat semua shift, hasil blind count, selisih, transaksi per shift; kasir hanya ringkasan.
- **Pengguna**, **Pengaturan** (semua kunci di DECISIONS, logo, ubah PIN, tautan Pembaruan Database), **Audit log** (filter pengguna/aksi/entitas/tanggal, nilai sebelum/sesudah; route `/audit` baru, hanya Pemilik).
- **Pembersihan demo**: dihapus `src/lib/demo.ts`, `src/lib/operations.ts`, halaman demo (`dashboard, finance, people, pos-demo, products, purchases, reports, settings, stock, store`), `Export`/`DataTable` demo di `ui.tsx`, tes unit demo, `VITE_DEMO_PAGES`, `CONNECTED_PAGES`/`isConnected`, halaman "belum tersambung". Bukti grep: satu-satunya `localStorage` yang tersisa ada di `src/features/kasir/cart-store.tsx` (keranjang kasir per pengguna); `sessionStorage` hanya untuk URL kembali setelah login. Tidak ada data bisnis (produk, transaksi, pelanggan, kas) yang ditulis/dibaca dari penyimpanan browser. Seed "sembako" tidak ada lagi di kode (hanya disebut di dokumen lama).
- **Tes baru**: e2e `dasbor, laporan, shift, pengguna, pengaturan, audit, tahan` (+ `diskon-grup`), tes backend "Diskon grup quote" dan "Shift (Pemilik)".

### Pengamatan (bukan perubahan aturan)
- Kembalian tunai dari penjualan yang di-void dicatat di shift milik pemvoid (mis. Pemilik), sehingga "uang diharapkan" laci kasir tetap memuat penjualan tersebut. Perlu keputusan pemilik bila ingin dihitung di shift asal.

### Untuk Langkah 4 (sengaja TIDAK disentuh di 3C)
- Build masih konfigurasi SSR/worker Cloudflare bawaan Lovable (`vite.config.ts`, `wrangler`, `lovable-error-reporting.ts`, dsb.). Harus diganti menjadi SPA statis untuk `public_html`.
- `lovable-error-reporting.ts` / `error-capture.ts` perlu ditinjau (jangan mengirim data keluar).

### Yang belum terbukti (3C)
- Semua tes memakai MariaDB 10.11 + PHP 8.6 (backend juga PHP 8.1.31); belum MySQL 5.7 dan hosting sungguhan.
- Cetak ke printer termal fisik, buka CSV di Excel, backup/restore sungguhan: manual (lihat `UJI-TOKO.md`).
- Commit `3eef679` pernah ter-push dengan 3 error lint (diperbaiki di `1e8bfe1`); sejak itu aturan pemeriksaan sebelum push ada di AGENTS.md.

## Langkah 3B - halaman operasional tersambung API (menunggu konfirmasi untuk Langkah 3C)

Commit per halaman: Riwayat `3eef679` (endpoint baca `3b48eef`), Produk `1e8bfe1`, koreksi kotak centang + aturan pemeriksaan `bf37486`, lalu Stok, Pembelian, Pelanggan/Supplier, Kas. Semua memakai komponen bersama `src/features/ops/kit.tsx` (`useWrite` dengan Idempotency-Key per aksi, `ServerTable`, `FormError`, `DownloadButton`).

- Riwayat: filter, detail, SALINAN, retur (PIN), void, CSV. Produk: tab Produk/Kategori/Satuan, impor CSV dua tahap, label barcode. Stok: stok saat ini, penyesuaian, opname (snapshot), mutasi. Pembelian: multi-baris satuan beli, Lunas/Tempo, retur. Pelanggan/Supplier: CRUD, bayar bon/hutang dengan alokasi tertua, status faktur. Kas: manual, koreksi pembalik, otomatis read-only.
- Kotak centang memakai komponen `Check` (label terhubung ke input; teks bisa diklik), dites e2e.
- Aturan baru di AGENTS.md: sebelum SETIAP push jalankan tsc, npm test, lint 0 error, build, dan e2e PENUH.
- Jujur: commit `3eef679` sempat ter-push dengan 3 error lint di `e2e/helpers.ts` (diperbaiki di `1e8bfe1`).

### Koreksi setelah persetujuan 3B

- Catatan "grup harga belum memengaruhi harga" di laporan 3B SALAH (basi): diskon grup sudah diterapkan sejak B2 di `sales/quote` dan checkout. Dibuktikan ulang: tes backend "Diskon grup" (2 tes, termasuk quote = checkout) dan e2e `diskon-grup.e2e.ts`.
- Dialog opname: tombol "Muat ulang" dan muat ulang otomatis sebelum finalisasi (ringkasan produk yang berubah di dialog konfirmasi).

### Yang belum terbukti (3B)

- Semua tes e2e memakai MariaDB 10.11 + PHP 8.6 di laptop; belum di MySQL 5.7/hosting sungguhan.
- Cetak label barcode dan struk ke printer fisik belum dicoba (hanya tampilan di layar).
## Langkah 3A - fondasi frontend + layar Kasir (menunggu konfirmasi untuk Langkah 3B)

- [x] Vite dev server dengan proxy `/api` ke backend PHP (`npm run dev:api` port 8088; `KASIRKU_API_TARGET` untuk Apache XAMPP). Cara menjalankan di `README.md`. Dibuktikan: login lewat proxy Vite ke PHP mengembalikan cookie sesi; `/login` mengembalikan 200.
- [x] API client tunggal `src/lib/api.ts` (cookie sesi, CSRF, Idempotency-Key, `IdempotentAttempt` = kunci sama untuk transaksi yang sama, error terpusat bahasa Indonesia, event sesi habis / database tertinggal / koneksi).
- [x] Login tanpa akun demo, ganti password wajib, sesi habis kembali ke login (keranjang disimpan per user di localStorage, termasuk kunci idempotensi), logout, penjaga rute per role, menu mengikuti role, tanpa data seed sembako / "Gilang" / "Cilacap" (nama toko dari profil toko), banner "Database perlu diperbarui" / pemeliharaan / koneksi terputus, halaman "Pembaruan Database" (Pemilik).
- [x] Layar Kasir tersambung API: cari/scan, qty desimal hanya produk yang mengizinkan, satuan jual, harga & total dari server (`sales/quote`), pelanggan, peringatan bon, PIN Pemilik (batas bon & diskon), wajib shift, tahan/lanjutkan dengan peringatan, bayar Tunai/QRIS/Transfer/Bon, tombol bayar nonaktif saat proses, struk dari data server.
- [x] Backend: migrasi 006 (`sales.payment_ref`, pengaturan `require_transfer_ref`), `system/status` memuat `store_name`, `sales/{id}` memuat `customer_name`.
- [x] Penutup 3A (permintaan pemilik): tes e2e Playwright (18 tes, backend + database `kasirku_e2e_test` asli, `npm run test:e2e`), foto layar di `docs/screenshots/`, data contoh `backend/tools/seed-dev.php` (menolak database non-lokal / bukan `_dev`/`_test`, dites), font Inter dibundel (tanpa Google Fonts), README "Mencoba di laptop".
- Bug yang ditemukan e2e dan diperbaiki: akun dengan password sementara tetap di halaman login setelah masuk (kini diarahkan ke layar ganti password); pilihan satuan jual terpotong di keranjang; angka rupiah terpecah di struk 58mm.
- Dikonfirmasi pemilik: tafsiran "Coba lagi" dengan Idempotency-Key sama benar; `require_transfer_ref` disetujui.
- **Asumsi (butir pesan terpotong "Kalau koneksi...")**: koneksi putus/timeout saat bayar = hasil tidak pasti; tombol berubah menjadi "Coba lagi" dengan Idempotency-Key SAMA, sehingga transaksi tidak tercatat ganda. Mohon dikoreksi bila maksud Anda lain.
- **Belum tersambung** (Langkah 3B dst.): semua halaman selain Kasir/Shift/Login/Pembaruan.

### Hasil verifikasi Langkah 3A

| Pemeriksaan | Hasil |
|---|---|
| `php -l` (semua file PHP backend) | 0 error di PHP 8.6.1 dan 8.1.31 |
| Tes backend `backend/tests/run.php` | **89/89** di PHP 8.6.1 dan **89/89** di PHP 8.1.31 (MariaDB 10.11.20) |
| Smoke HTTP / Apache | **95/95** / **95/95** (+ aturan .htaccess lulus) |
| `npx tsc --noEmit` | 0 error |
| `npm test` | **56/56** (26 lama + 30 baru: api client, kunci idempotensi, keranjang, penjaga rute) |
| `npm run lint` | 0 error, 17 warning (react-refresh; sebagian bawaan komponen UI template) |
| `npm run build` | exit 0 (keluaran masih SSR/worker; SPA statis = Langkah 4) |
| Proxy Vite -> PHP | login lewat `localhost:5199/api` berhasil, cookie sesi terbit, `/api/auth/me` 200, `/login` 200 |

| `npm run test:e2e` (Playwright, Chromium) | **18/18**: UJI-TOKO 1, 1b, 2, 3, 5 (dua kali tekan, koneksi putus setelah server mencatat, API gagal sebelum sampai server), 9 (PIN, halaman Pemilik lewat URL, API Pemilik langsung = 403), sesi habis di tengah transaksi, refresh dengan keranjang, login/ganti password/logout, 2 skrip foto layar |
| Tes backend setelah seed-dev | **90/90** di PHP 8.6.1 dan 8.1.31 |

**Belum terbukti**: tampilan di browser selain Chromium, perangkat sentuh/printer termal sungguhan, MySQL 5.7 / MariaDB 10.3, hosting cPanel sungguhan.## Keputusan pemilik setelah B2+C (selesai, ter-push)

- [x] Migrasi dari web (opsi A + D): `SystemService`, `DbBackup` (cadangan PHP murni, terverifikasi, bisa dipulihkan - dites memulihkan ke DB lain dan membandingkan `CHECKSUM TABLE` semua tabel), `SchemaGuard` (database tertinggal / pemeliharaan = tulis ditolak 503), reauth password, `tools/backup.php`, `migrate.php` dengan cadangan otomatis, `tools/sync-schema.php` + blok `schema_migrations` di `schema.sql`. Migrasi 005.
- [x] Tahanan kedaluwarsa 7 hari (pengaturan). [x] Ringkasan shift kasir (tanpa uang diharapkan) + blind count dites. [x] `POST sales/quote`.
- Verifikasi: tes backend **88/88** (PHP 8.6.1), smoke HTTP **95/95**.

## Langkah 2 - Bagian B2 + C: batas bon, satuan beli, migrasi, tahanan, dashboard, laporan (selesai, menunggu konfirmasi untuk Langkah 3)

- [x] B2-1 Diskon persen per grup pelanggan (pengaturan Pemilik, harga terendah vs grosir), batas bon per pelanggan (PIN Pemilik untuk melewati), kebijakan bon lewat jatuh tempo (`bon_overdue_policy`), kasir boleh menambah pelanggan (data dasar). Migrasi 002.
- [x] B2-2 Pembelian dalam satuan beli (dus, roll) + retur pembelian dalam satuan beli; HPP per satuan dasar. Migrasi 003.
- [x] B2-3 Sistem migrasi (`migrations/NNN_*.sql`, `tools/migrate.php`, baseline 001). **Cara menjalankan di hosting tanpa SSH BELUM diimplementasikan: menunggu keputusan (opsi A-D di `docs/MIGRASI.md`).**
- [x] C1 Transaksi ditahan di server. C2 Dashboard. C3 Tujuh laporan + filter. C4 Tes rekonsiliasi data acak (2 seed; mutasi terdeteksi). C5 CSV Excel Indonesia. C6 Tampilan audit log. C7 Indeks (migrasi 004) + `tests/perf.php`.

### Hasil verifikasi

| Pemeriksaan | Hasil |
|---|---|
| `php -l` (37 file PHP) | 0 error di PHP 8.6.1 dan 8.1.31 |
| Tes backend `backend/tests/run.php` | **80/80** di PHP 8.6.1 dan **80/80** di PHP 8.1.31 (MariaDB 10.11.20) |
| Smoke HTTP (server bawaan PHP) | **78/78** |
| Smoke Apache (`.htaccess` + API lewat Apache XAMPP) | **11/11 + 78/78** |
| Performa `tests/perf.php` (50.000 faktur setahun) | semua laporan < 1,5 dtk (laba kotor 1,4 dtk, produk terlaris 0,95 dtk; sebelumnya 3,4 dtk dan 0,9-1,2 dtk untuk piutang/dashboard) |
| `npm test` | 26/26 |
| `npm run lint` | 1 error + 11 warning (lama, `pos.tsx:62`; frontend tidak disentuh) |
| `npm run build` | exit 0 |

### Yang belum terbukti

- MySQL 5.7 dan MariaDB 10.3 belum diuji langsung (hanya MariaDB 10.11); SQL ditinjau statis. Hosting cPanel sungguhan belum dicoba; performa laporan diukur di laptop, bukan hosting.
- CSV belum dibuka di Excel sungguhan.
- Frontend belum tersambung ke API baru (Langkah 3).

### Menunggu keputusan pemilik proyek

1. **Cara menjalankan migrasi di hosting tanpa SSH** (rekomendasi: A = tombol "Perbarui database" khusus Pemilik, dengan D = skrip CLI/cron sebagai cadangan; lihat `docs/MIGRASI.md`).
2. Tahanan transaksi: apakah perlu kedaluwarsa otomatis (mis. 7 hari)? Saat ini tidak.
3. Kasir tidak punya akses laporan/dashboard apa pun. Perlu "ringkasan penjualan sendiri" untuk kasir?
## Langkah 2 - Bagian B: data master (selesai, menunggu konfirmasi untuk Bagian C)

- [x] B0 PIN Pemilik 6 angka; pembersihan otomatis idempotency key > 7 hari (oportunistik 1x/jam + `backend/tools/maintenance.php` untuk cron, lihat README).
- [x] B1 Produk: CRUD tanpa hapus, kategori, satuan dasar, qty desimal, satuan jual + konversi (checkout menerima `unit_id`), harga bertingkat, HPP, stok minimum, barcode unik + pembuat EAN-13 internal, daftar berpaginasi dengan index, audit perubahan harga/stok minimum.
- [x] B2 Impor/ekspor CSV produk: pratinjau (tanpa menyimpan) lalu simpan dengan token konfirmasi, satu transaksi.
- [x] B3 Kategori, satuan, pelanggan (grup harga), supplier: CRUD, nonaktifkan, hapus aman.
- [x] B4 Pengguna: CRUD, reset password, role, nonaktifkan, Pemilik terakhir terkunci, audit.
- [x] B5 Pengaturan toko lengkap + ubah PIN (wajib password) + validasi logo; semua tercatat.

Catatan Bagian B (sudah ditutup di B2): pembelian satuan beli dan grup harga sudah dikerjakan; sekarang semua perubahan skema WAJIB lewat migrasi `migrations/NNN_*.sql` + `schema.sql`.
## Langkah 2 - Bagian A: keamanan transaksi (selesai, menunggu konfirmasi untuk Bagian B)

- [x] A1 Idempotency key untuk semua POST non-auth (`Idempotency-Key`, tabel `idempotency_keys`): kirim ulang = satu catatan + respons sama; permintaan kedua saat yang pertama masih diproses menunggu lalu menerima respons yang sama; gagal = kunci ikut rollback.
- [x] A2 Tes dua kasir bersamaan SUNGGUHAN: proses PHP paralel (`backend/tests/worker.php` via `proc_open`). Stok tinggal 1 + 6 proses = satu berhasil, stok 0; 8 proses membuat faktur bersamaan = nomor unik, berurutan 1..8, kas konsisten. Mutasi (mematikan `FOR UPDATE`) terdeteksi.
- [x] A3 PIN Pemilik + pengaturan izin (`cashier_max_discount_pct`, `cashier_return`, `cashier_void`; lihat DECISIONS.md). PIN ter-hash, salah PIN dibatasi 5x/15 menit per kasir, audit kasir + penyetuju. Aturan hard-coded "Pemilik saja" diganti.
- [x] A4 Void transaksi (`POST sales/{id}/void`): alasan wajib, stok dan kas dibalik, tidak dihapus, tidak bisa dua kali (juga saat bersamaan), shift tertutup = hanya Pemilik + audit khusus.
- [x] A5 Tes jam 06.00 WIB / 00.30 / 23.59 / pergantian hari dengan PHP berzona UTC; semua `date()/time()` bisnis diganti `Clock` (WIB).

Hasil verifikasi akhir Bagian A: lihat laporan di akhir sesi (tes backend 45/45 di PHP 8.6.1 dan 8.1.31).

Belum dikerjakan (Bagian B dst.): endpoint CRUD (produk, pelanggan, supplier, pengguna, laporan), UI PIN/void, penyambungan frontend.
## Langkah 1 — Fondasi dan verifikasi Fase 0 ✅ (selesai, menunggu konfirmasi pemilik proyek untuk Langkah 2)

- [x] 1A Cek lingkungan; repo Git diinisialisasi (branch kerja `produksi`).
- [x] 1B Aturan kerja di AGENTS.md, CLAUDE.md, dan dokumen di `docs/`.
- [x] 1C Verifikasi Fase 0 dan perbaikan.

### Hasil verifikasi terakhir

| Pemeriksaan | Hasil |
|---|---|
| `php -l` (17 file PHP) | Bersih di PHP 8.6.1 dan PHP 8.1.31 |
| Tes backend `backend/tests/run.php` | **21/21 lulus** di PHP 8.6.1 dan di PHP 8.1.31 (MariaDB 10.11.20) |
| Smoke test HTTP `backend/tests/smoke-http.ps1` (server bawaan PHP) | 35/35 lulus |
| Smoke Apache `backend/tests/smoke-apache.ps1` (aturan `.htaccess`, rewrite, redirect HTTPS, API) | 11/11 + 35/35 lulus |
| `npm test` (frontend demo) | 26/26 lulus |
| `npm run lint` | 1 error + 11 warning — **sudah ada sejak demo** (`src/features/pos.tsx:62` blok kosong; sisanya peringatan fast-refresh). Tidak diperbaiki: file itu ditulis ulang di Langkah 3 |
| `npm run build` | Berhasil (keluaran masih SSR/worker Cloudflare; SPA statis = Langkah 4) |

Sanity check kualitas tes: dua mutasi keuangan sengaja dimasukkan (retur bon, urutan alokasi pembayaran) dan terdeteksi (2 tes gagal), lalu dikembalikan.

### Yang belum terbukti

- **MySQL 5.7 dan MariaDB 10.3 belum diuji langsung** (hanya MariaDB 10.11). Kompatibilitas SQL baru ditinjau secara statis: tidak ada fitur di atas versi itu; `CHECK` diabaikan di MySQL 5.7 (validasi tetap ada di kode aplikasi).
- Dua kasir bersamaan: SUDAH diuji dengan proses paralel (A2), tetapi di MariaDB 10.11 saja; belum di MySQL 5.7/MariaDB 10.3 dan belum di hosting sungguhan.
- Hosting sungguhan (cPanel, LiteSpeed, versi PHP-nya) belum dicoba.

### Status poin audit

| # | Poin | Status | Bukti / catatan |
|---|---|---|---|
| 1 | Pelanggan baru ngebon langsung "Lewat Tempo" / Invalid Date | **Tertutup** | Server mengisi jatuh tempo (30 hari) dan menghitung status per faktur; tampilan memakai status dari server, jatuh tempo kosong tampil "-". e2e UJI-TOKO 6 dan "Pelanggan baru tanpa transaksi" memeriksa tidak ada "Invalid Date" atau "Lewat tempo". |
| 2 | Label "Produk Terlaris 30 hari" salah | **Belum** | Laporan belum dibuat (Langkah 2). |
| 3 | Zona waktu UTC | **Tertutup** | Tes "Jam 06.00 WIB", "Jam 00.30 WIB dan pergantian hari", "Sesi login memakai jam WIB" dengan PHP berzona UTC; semua waktu lewat `Clock`. |
| 4 | Hapus produk di transaksi ditahan → crash | **Sebagian** | Skema soft delete (`active`); checkout menolak produk nonaktif — tes "produk nonaktif tidak bisa dijual". Endpoint nonaktifkan produk dan transaksi ditahan belum ada. |
| 5 | Keranjang hilang saat pindah halaman | **Belum** | Frontend (Langkah 3). |
| 6 | Bayar hutang tidak per faktur | **Tertutup** | Tes "pembayaran bon dialokasikan ke faktur tertua…" dan "pembayaran hutang supplier…". |
| 7 | Kas bisa diedit/dihapus | **Tertutup** (tingkat aplikasi) | Tes "kas: koreksi lewat entri pembalik…". Tidak ada endpoint edit/hapus; belum ada trigger di database. |
| 8 | Shift tidak diwajibkan | **Tertutup** | Tes "shift wajib aktif…", "shift: uang seharusnya…"; smoke HTTP. Pengaturan `require_shift` baru ada di DB (UI/endpoint ubah di Langkah 2). |
| 9 | Nomor faktur acak | **Tertutup** | Format `INV-YYYYMMDD-0001` berurutan; tes race 8 proses paralel = unik, berurutan, tanpa loncat. |
| 10 | Pembulatan diskon persen / tanpa pembulatan | **Tertutup** | Tes "PPN dan pembulatan…" (alokasi per baris selalu = total). |
| 11 | Opname menimpa penjualan | **Tertutup** | Tes "opname: draft tidak mengubah stok; final memakai selisih…". |
| 12 | HPP terakhir; retur bon yang sudah dibayar sebagian | **Tertutup** | Tes "pembelian: HPP rata-rata…", "retur penjualan bon…". Retur pembelian belum mengembalikan HPP lama (diterima). |
| 13 | Kaitan lewat nama | **Sebagian** | Semua relasi baru memakai ID (`cashier_id`, `user_id`, …) dengan snapshot nama. Belum ada tes khusus; laporan per kasir belum dibuat. |

### Risiko / catatan penting

1. ~~Tombol bayar ditekan dua kali = transaksi ganda~~ **Tertutup di A1** (frontend wajib mengirim `Idempotency-Key` yang SAMA saat mengulang transaksi yang sama, dan kunci baru untuk transaksi baru).
2. ~~Hak diskon/retur hard-coded~~ **Tertutup di A3/A4** (PIN Pemilik + pengaturan, void ada). Risiko tersisa: PIN 4 angka (lihat DECISIONS.md); sarankan 6 angka.
3. Identitas Git repo ini memakai nama generik `KasirKu Dev <dev@kasirku.invalid>` agar email pribadi tidak terpublikasi. Ganti dengan `git config user.name/user.email` bila mau.
4. Frontend masih prototipe demo (localStorage); jangan dipakai di toko sebelum Langkah 3.

## Menunggu keputusan pemilik proyek

1. ~~Lockfile npm~~ diputuskan: npm (selesai).
2. ~~Remote GitHub kosong~~ `produksi` sudah di-push; `main` tidak disentuh.
3. Jawaban "Pertanyaan untuk client" di `docs/DECISIONS.md`.
4. Konfirmasi memulai Langkah 2 Bagian B (endpoint CRUD).
