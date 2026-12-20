# KasirKu

Sistem kasir web untuk toko listrik. Frontend React (folder `src`), backend PHP + MySQL (folder `backend`).
Panduan pengembangan dan aturan proyek ada di `AGENTS.md`; progres di `docs/PROGRESS.md`.

## Mencoba di laptop

Semua perintah di PowerShell, dijalankan dari folder proyek (`kasirku-toko-margo`).
Yang dibutuhkan: Node.js + npm, dan XAMPP di `C:\xampp` (membawa PHP dan MySQL).

**1. Nyalakan MySQL.** Buka XAMPP Control Panel, tekan **Start** pada baris MySQL sampai hijau.
Supaya perintah `php` dan `mysql` dikenali PowerShell, jalankan sekali di setiap jendela PowerShell baru:

```powershell
$env:Path += ";C:\xampp\php;C:\xampp\mysql\bin"
```

**2. Pasang paket** (sekali saja, atau setelah `git pull` bila package.json berubah):

```powershell
npm install
```

**3. Buat database pengembangan** (sekali saja). Namanya wajib berakhiran `_dev`:

```powershell
mysql -u root -e "CREATE DATABASE IF NOT EXISTS kasirku_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
```

**4. Buat `config.php` backend** (sekali saja). Tanpa file ini `npm run dev:api` menjawab error "config.php tidak ditemukan":

```powershell
Copy-Item backend\api\config.example.php backend\api\config.php
notepad backend\api\config.php
```

Di Notepad ubah bagian `db` menjadi: `'host' => '127.0.0.1'`, `'name' => 'kasirku_dev'`, `'user' => 'root'`, `'pass' => ''`
(kosong, bawaan XAMPP). Simpan. File `config.php` tidak pernah ikut Git.

**5. Isi data contoh** (kabel per meter dan roll, paku per kg, MCB, lampu, stop kontak, pipa dengan harga grosir bertingkat,
5 pelanggan termasuk kontraktor dengan batas bon, 1 supplier, akun Pemilik dan Kasir):

```powershell
php backend\tools\seed-dev.php --reset
```

`--reset` membuat ulang seluruh tabel dari `schema.sql`, jadi aman diulang kapan saja untuk kembali ke data awal.
Skrip ini menolak jalan bila database bukan di komputer ini atau namanya tidak berakhiran `_dev` / `_test`, dan folder
`backend/tools` tidak ikut diunggah ke hosting.

**6. Jalankan backend** (jendela PowerShell pertama, biarkan terbuka):

```powershell
npm run dev:api
```

**7. Jalankan tampilan** (jendela PowerShell kedua, biarkan terbuka):

```powershell
npm run dev
```

Lihat baris **Local:** di terminal, mis. `http://localhost:8080` (jadi `8081` dst. bila port 8080 sedang dipakai program lain). **Buka alamat itu di browser, BUKAN `127.0.0.1:8088`.** Alamat 8088 hanyalah backend (hanya menjawab data JSON, tidak punya tampilan); tampilan aplikasi dan penerusan `/api` ke backend ada di alamat `npm run dev`.

**8. Login.** Akun data contoh (hanya untuk laptop):

| Peran | Username | Password | Catatan |
|---|---|---|---|
| Pemilik | `pemilik` | `Pemilik-Dev1` | PIN Pemilik `482915` (untuk menyetujui diskon/bon di atas batas) |
| Kasir | `kasir` | `Kasir-Dev1` | batas diskon kasir 5% |

Setelah login, **buka shift** (isi modal laci, mis. 100000), lalu coba berjualan: cari "kabel", isi jumlah `2,5`; pilih
satuan "roll"; pelanggan "Pak Budi (Teknisi)" mendapat diskon grup 10%; diskon di atas 5% akan meminta PIN Pemilik.

Menyetel ulang data contoh: hentikan tidak perlu, cukup jalankan lagi `php backend\tools\seed-dev.php --reset`.

Catatan:

- Memakai Apache XAMPP, bukan `npm run dev:api`? Letakkan folder `backend` agar terbuka di `/kasirku/backend/api/...`, lalu
  `$env:KASIRKU_API_TARGET = "http://localhost/kasirku/backend"` sebelum `npm run dev`.
- Halaman yang belum tersambung ke API menampilkan "belum tersambung". Untuk melihat tampilan demo lama:
  `$env:VITE_DEMO_PAGES = "1"; npm run dev` (data demo hanya di browser, bukan untuk produksi).
- Migrasi database setelah `git pull`: `php backend\tools\migrate.php` (lihat `docs/MIGRASI.md`).
- Font Inter sudah menyatu di aplikasi (tidak memuat dari internet).

## Pemeriksaan sebelum commit

```powershell
npm test                    # tes unit frontend
npm run lint
npm run build
npm run test:e2e            # tes browser sungguhan (Playwright) terhadap backend + database kasirku_e2e_test
php backend\tests\run.php   # tes backend (khusus database berakhiran _test, lihat backend/README.md)
```

Pertama kali menjalankan e2e: `npx playwright install chromium` (browser diunduh Playwright sendiri). Tes e2e membuat ulang
database `kasirku_e2e_test` di MySQL lokal setiap tes dan menjalankan server PHP (port 8188) dan Vite (port 5188) sendiri;
tidak perlu menyalakan `npm run dev` / `dev:api`. Foto layar tersimpan di `docs/screenshots/` (diperbarui oleh
`e2e/screenshots.e2e.ts`).

## Deploy

Hosting cPanel (PHP + MySQL saja): lihat `backend/README.md` dan `docs/MIGRASI.md`. Jangan unggah `backend/tools`, `backend/tests`,
`backend/database`, `e2e`, maupun `node_modules`.