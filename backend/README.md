# KasirKu Backend (PHP + MySQL, untuk shared hosting)

API JSON tanpa framework dan tanpa Composer: cukup di-upload lewat File Manager/FTP.

**Kebutuhan hosting:** PHP **8.0+** (ekstensi `pdo_mysql`, `mbstring`), MySQL 5.7+/MariaDB 10.3+, HTTPS aktif (SSL gratis dari cPanel/AutoSSL).

## Struktur

```
backend/
  database/schema.sql     skema database (impor sekali)
  api/                    -> diunggah ke public_html/api
    index.php             router + endpoint
    bootstrap.php         autoload + pencarian config
    config.example.php    contoh konfigurasi (tanpa rahasia)
    src/                  logika bisnis (dilindungi .htaccess)
  tools/make-owner.php    membuat SQL akun Pemilik pertama (dijalankan di komputer sendiri)
  tests/run.php           tes aturan bisnis (butuh MySQL khusus tes)
```

## Deploy ke shared hosting (cPanel)

1. **Buat database**: cPanel → *MySQL Databases* → buat database + user, beri semua hak (ALL PRIVILEGES).
2. **Impor skema**: phpMyAdmin → pilih database → *Import* → `backend/database/schema.sql`.
3. **Buat akun Pemilik** di komputer Anda (butuh PHP lokal, mis. XAMPP/Laragon):
   ```
   php backend/tools/make-owner.php "Nama Pemilik" username "PasswordSementara123"
   ```
   Jalankan SQL yang tercetak di tab *SQL* phpMyAdmin. Password itu hanya sementara — sistem memaksa menggantinya saat login pertama.
4. **Pilih versi PHP**: cPanel → *Select PHP Version* → 8.1 atau lebih baru, pastikan `pdo_mysql` dan `mbstring` tercentang.
5. **Upload** isi `backend/api/` ke `public_html/api/` (termasuk `.htaccess` dan `src/.htaccess`; aktifkan *Show Hidden Files*).
6. **Konfigurasi**: salin `config.example.php` menjadi `config.php`, isi data database. Lebih aman: taruh sebagai `kasirku-config.php` **satu folder di atas `public_html`** (otomatis terbaca).
7. **Uji**: buka `https://domain-anda/api/auth/me` → harus muncul JSON `{"error":"Silakan login terlebih dahulu."}` (status 401). Jika muncul error 500, set `'debug' => true` sementara di config untuk melihat penyebabnya, lalu kembalikan ke `false`.
   Jika `/api/auth/me` 404 padahal `index.php` ada (hosting tanpa mod_rewrite), pakai bentuk `https://domain-anda/api/index.php?r=auth/me`.

## Backup (wajib)

Atur cron di cPanel (*Cron Jobs*), contoh harian jam 23.30:

```
30 23 * * * mysqldump -u USER -pPASSWORD NAMA_DB | gzip > $HOME/backup/kasirku-$(date +\%F).sql.gz
```

Unduh/salin folder `backup` ke tempat lain secara berkala. Aktifkan juga backup otomatis dari penyedia hosting.

## Menjalankan tes (Windows + XAMPP)

Buat database kosong khusus tes (namanya **harus berakhiran `_test`**; tes menghapus semua tabel di dalamnya), mis. `mysql -u root -e "CREATE DATABASE kasirku_test CHARACTER SET utf8mb4"`:

```
$env:KASIRKU_TEST_DB_NAME='kasirku_test'; $env:KASIRKU_TEST_DB_USER='root'; $env:KASIRKU_TEST_DB_PASS=''
php backend/tests/run.php                                                    # tes aturan bisnis (21 tes)
powershell -File backend/tests/smoke-http.ps1 -Repo (Get-Location).Path      # lapisan HTTP (router, cookie, CSRF, hak akses)
powershell -File backend/tests/smoke-apache.ps1 -Repo (Get-Location).Path    # aturan .htaccess di Apache XAMPP
```

Skrip smoke membuat ulang database `kasirku_test` dari awal. Skrip Apache hanya menghentikan proses Apache yang ia mulai sendiri.

## API (ringkas)

Semua respons JSON: sukses `{"data": ...}`, gagal `{"error": "pesan"}`.
Metode selain GET wajib header `X-CSRF-Token` (nilainya dari respons login / `auth/me`).

Semua POST selain `auth/*` juga wajib header `Idempotency-Key` (8-64 karakter `A-Za-z0-9_-`, dibuat klien SATU kali per transaksi/aksi dan dipakai ulang saat mencoba lagi). Permintaan yang sama dikirim ulang (tombol bayar ditekan dua kali, internet putus) tidak membuat catatan baru: respons yang sama dikirim ulang dengan header `Idempotent-Replay: true`. Kunci yang sama dengan isi berbeda ditolak (422); permintaan pertama yang masih diproses lebih dari ~20 detik membuat yang kedua menerima 409 (kirim ulang dengan kunci sama). Tanpa kunci: 400 `idempotency_key_required`.
Akun dengan password sementara hanya bisa mengakses `auth/me` dan `auth/password` sampai password diganti.

| Endpoint | Hak akses |
|---|---|
| `POST auth/login` `{username,password}`, `POST auth/logout`, `GET auth/me`, `POST auth/password` `{current,new}`, `POST auth/pin` `{password,pin}` (Pemilik), `POST settings` (Pemilik), `POST sales/{id}/void` `{reason,owner_pin?}` | — / login |
| `GET products` (`q,barcode,category_id,low_stock,active,page,per_page`), `GET products/{id}`, `GET settings`, `GET shifts/active`, `GET sales/{id}` | login |
| `POST shifts/open` `{opening_cash}`, `POST shifts/close` `{counted_cash}` | kasir, pemilik |
| `POST sales` `{items:[{product_id,qty}], method, received, customer_id, discount_type, discount_value}` | kasir, pemilik (diskon: pemilik) |
| `POST debts/customers/{id}/pay` `{amount,method}` | kasir, pemilik |
| `POST sales/items/{id}/return` `{qty}` | pemilik |
| `POST purchases`, `POST purchases/items/{id}/return`, `POST debts/suppliers/{id}/pay` | pemilik |
| `POST stock/adjust`, `POST stock/counts`, `POST stock/counts/{id}/save` | pemilik |
| `GET sales` (filter `from,to,method,cashier_id,status,q,page`; `format=csv` Pemilik), `GET sales/{id}` | login (kasir: milik sendiri, kecuali `cashier_see_all_history`) |
| `GET purchases`, `GET purchases/{id}`, `GET stock/movements`, `GET stock/counts`, `GET stock/counts/{id}`, `GET cash`, `GET suppliers/{id}/invoices` | pemilik |
| `GET customers/{id}/invoices` (faktur bon + status + pembayaran + riwayat) | login (`customer.read`) |
| `POST cash`, `POST cash/{id}/reverse` | pemilik |

## Aturan penting

- Uang = bilangan bulat rupiah. Kuantitas = desimal 3 angka (meter/kg); produk non-curah hanya boleh bulat.
- Semua perubahan stok/kas/hutang terjadi dalam satu transaksi database; error = semuanya dibatalkan.
- Hak akses dicek **di server** (`Permissions` di `src/Support.php`), bukan hanya di tampilan.
- Buku kas append-only: tidak ada edit/hapus, hanya entri koreksi pembalik.
- Saldo bon/hutang dihitung dari faktur terbuka, tidak disimpan sebagai angka terpisah.
- Perubahan skema berikutnya: tambahkan file `backend/database/migrations/NNN_nama.sql`, jangan edit `schema.sql` yang sudah dipakai di produksi.

## Pembersihan berkala

Data sementara (idempotency key > 7 hari, sesi kedaluwarsa, catatan percobaan login/PIN > 1 hari) dibersihkan **otomatis**: paling sering sekali per jam, dipicu request POST biasa. Tidak perlu cron.

Kalau hosting punya cron, boleh menambah (cPanel > Cron Jobs, tiap jam):

```text
/usr/local/bin/php /home/USERNAME/kasirku/backend/tools/maintenance.php
```

Hasilnya sama; aman dijalankan bersamaan dengan pembersihan otomatis.

## Produk (Pemilik)

`POST products` (buat), `POST products/{id}` (ubah sebagian; `tiers` dan `sell_units` bila dikirim MENGGANTI seluruh daftar), `POST products/{id}/active` `{active}`, `POST products/barcode` (EAN-13 internal berawalan 2). Produk tidak pernah dihapus. Satuan dasar terkunci setelah ada riwayat stok. Penjualan boleh memakai `unit_id` (satuan jual) per item; stok dan riwayat selalu dalam satuan dasar.

### Impor/ekspor CSV produk (Pemilik)

- `GET products/export?delimiter=;` -> unduh CSV (UTF-8 + BOM, pemisah `;` atau `,`).
- `POST products/import` `{csv, mode:'preview'|'commit', update_existing, confirm_token}`: pratinjau tidak menyimpan apa pun dan mengembalikan baris valid/error beserta alasan + `confirm_token`; `commit` hanya jalan dengan token dari pratinjau yang isinya identik, dalam satu transaksi (satu baris salah = tidak ada yang tersimpan).
- Kolom: `kode, barcode, nama, kategori, satuan, harga_jual, harga_beli, desimal, stok_min, stok, harga_bertingkat, satuan_jual, aktif`. Wajib: nama, harga_jual. Harga bertingkat `10:11500|100:11000`, satuan jual `roll:100|dus:12`. Kolom `stok` hanya dipakai untuk produk baru.

## Master data (Pemilik kecuali disebut lain)

| Endpoint | Keterangan |
|---|---|
| `GET/POST categories`, `POST categories/{id}`, `/active`, `/delete` | juga `units`; GET boleh kasir |
| `GET/POST customers`, `GET/POST customers/{id}`, `/active`, `/delete` | grup harga umum/teknisi/kontraktor; kasir boleh GET (dan POST bila `cashier_add_customer`=1) |
| `GET/POST suppliers` (+ `/{id}`, `/active`, `/delete`) | Pemilik saja |
| `GET/POST users`, `POST users/{id}` (nama, username, role), `POST users/{id}/password` `{password}`, `POST users/{id}/active` | password sementara diketik Pemilik; wajib diganti saat login; Pemilik terakhir terkunci |

## Transaksi ditahan (kasir; Pemilik melihat semua)

`POST held` `{items:[{product_id,qty,unit_id?,discount?}], customer_id?, discount_type?, discount_value?, note?, label?}` (maks 20 per kasir), `GET held`, `GET held/{id}` (baca saja: harga dihitung ulang, `warnings` untuk produk nonaktif / harga berubah / stok kurang), `POST held/{id}/discard`. Stok TIDAK dikurangi saat ditahan. Bayar lewat `POST sales` dengan `held_id`: tahanan terhapus di transaksi yang sama (dibayar dua kali dengan `held_id` yang sama ditolak).

## Dashboard, laporan, audit (hanya Pemilik)

| Endpoint | Keterangan |
|---|---|
| `GET dashboard?days=7\|14\|30` | hari ini (WIB): penjualan, retur, transaksi, laba kotor, void; stok menipis; piutang dan bon lewat tempo; hutang; grafik; top 5 produk dengan `period.label` |
| `GET reports/{nama}` | `sales`, `profit`, `products`, `cashiers`, `stock`, `debts`, `cashflow`. Filter: `from`, `to` (TTTT-BB-HH, inklusif, WIB; awal bulan..hari ini bila kosong; maks ±3 tahun), `group=day\|month`, `cashier_id`, `method`, `include_void=1`; `products`: `by=qty\|revenue`, `limit`; `stock`: `category_id`, `include_inactive` |
| `GET reports/{nama}?format=csv` | unduh CSV Excel Indonesia: UTF-8 + BOM, pemisah `;`, akhir baris CRLF, angka tanpa pemisah ribuan (desimal koma), teks berawalan `= + - @` diberi awalan `'` |
| `GET audit?user_id,action,entity,entity_id,from,to,page,per_page` , `GET audit/actions` | audit log terbaru dulu (maks 200 per halaman) |

Definisi angka laporan ada di `docs/DECISIONS.md` ("Laporan"). Ukur kecepatan pada data besar: `KASIRKU_TEST_DB_NAME=kasirku_test php backend/tests/perf.php --sales=50000` (MENGHAPUS isi database tes).

### Endpoint tambahan Langkah 3A

| Endpoint | Keterangan |
|---|---|
| `POST sales/quote` | hitung ulang keranjang di server (sama dengan checkout, tidak menyimpan; tanpa Idempotency-Key). Respons memuat total/diskon/PPN/pembulatan/baris + `warnings` + `needs_pin` |
| `GET shifts` (`from,to,user_id,status`), `GET shifts/{id}` | Pemilik: semua shift dengan hasil hitung, selisih, ringkasan; detail memuat per metode, kas masuk/keluar, daftar transaksi |
| `GET shifts/summary` | transaksi kasir di shift berjalan (tanpa uang yang diharapkan) |
| `GET system/status` (tanpa login) | `{ok, code, message}`; `code` = `db_outdated` / `maintenance` |
| `GET system/plan` (Pemilik) | migrasi yang akan dijalankan, cadangan terakhir |
| `POST system/migrate` `{password}` (Pemilik) | cadangan wajib -> pemeliharaan -> migrasi; tidak memakai Idempotency-Key (DDL) tetapi dijaga kunci `GET_LOCK` |

Semua POST selain `auth/*`, `system/migrate`, dan `sales/quote` tetap wajib `Idempotency-Key`. Bila database tertinggal/pemeliharaan, POST ditolak 503 (`db_outdated` / `maintenance`). `auth/me` memuat `system`.

## Tambahan Langkah 3A

- Migrasi 006: kolom sales.payment_ref dan pengaturan equire_transfer_ref (transfer wajib nomor referensi; bisa dimatikan Pemilik).
- GET system/status (tanpa login) juga mengembalikan store_name untuk halaman login.
- GET sales/{id} mengembalikan customer_name.

## Langkah 4: paket deploy, instalasi, cadangan
- Paket zip dibuat `npm run package` (lihat `docs/DEPLOY.md`). Tata letak di hosting: `public_html/` (SPA + `api/` + `install/`) dan `kasirku_data/` di luar web (`config.php`, `backups/`, `install.lock`). Jalur data: `kasirku_data_dir()` di `api/bootstrap.php`.
- Instalasi sekali pakai: `deploy/install/index.php` memanggil `Installer::run` (DB kosong -> migrasi -> Pemilik -> config -> kunci).
- Endpoint Pemilik: `GET backups`, `POST backups` (buat cadangan; tidak memakai Idempotency-Key), `GET backups/{berkas}` (unduh). Semuanya diaudit.
- Alat CLI (`backend/tools`, di paket: `api/tools`): `backup.php [--tag=harian] [--keep=14]`, `restore.php <berkas> [--yes]`, `migrate.php`, `maintenance.php`. Hanya CLI (web = 404).
- Uji paket: `powershell -File backend\tests\uji-paket.ps1 -Repo <repo>` lalu `$env:E2E_BASE_URL='http://127.0.0.1:8190'; npx playwright test`, kemudian `-Action down`.- Impor saldo awal (Pemilik): `POST customers/import` dan `POST suppliers/import` (`csv`, `mode` preview/commit, `confirm_token`). Template: `docs/template-data`, penjelasan: `docs/TEMPLATE-DATA.md`.
- Koreksi saldo awal (hanya Pemilik): `POST openings/customers/{id faktur}/correct` dan `POST openings/suppliers/{id faktur}/correct` (`action` update|cancel, `reason`, `pin`, `amount`, `due_date`). Ditolak bila sudah ada pembayaran/retur pada faktur itu.
