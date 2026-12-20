# KasirKu

Sistem kasir web untuk toko listrik. Frontend React (folder `src`), backend PHP + MySQL (folder `backend`).
Panduan pengembangan dan aturan proyek ada di `AGENTS.md`; progres di `docs/PROGRESS.md`.

## Menjalankan di komputer (Windows, PowerShell)

Yang dibutuhkan: Node.js + npm, XAMPP (MySQL dan PHP di `C:\xampp`).

1. **Nyalakan MySQL** lewat XAMPP Control Panel (tombol Start di baris MySQL).
2. **Pasang paket**: `npm install`
3. **Buat database dev** (sekali saja):

   ```powershell
   mysql -u root -e "CREATE DATABASE IF NOT EXISTS kasirku_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
   Get-Content backend\database\schema.sql -Raw -Encoding utf8 | mysql -u root kasirku_dev
   php backend\tools\make-owner.php "Pemilik" pemilik "SandiSementara1" | mysql -u root kasirku_dev
   ```

   Password hanya sementara: aplikasi akan memintanya diganti saat login pertama.
4. **Konfigurasi backend** (sekali saja): salin `backend\api\config.example.php` menjadi `backend\api\config.php`,
   lalu ubah bagian `db`: `host` = `127.0.0.1`, `name` = `kasirku_dev`, `user` = `root`, `pass` = kosong (`''`).
   File `config.php` tidak pernah masuk Git.
5. **Jalankan backend** (jendela PowerShell pertama): `npm run dev:api` (alamat `http://127.0.0.1:8088`).
6. **Jalankan frontend** (jendela PowerShell kedua): `npm run dev`, lalu buka alamat yang tampil (biasanya `http://localhost:8080`
   atau `http://localhost:5173`). Panggilan `/api` otomatis diteruskan ke backend.
7. Login dengan username `pemilik` dan password sementara di atas. Buka shift, lalu coba berjualan.

Catatan:

- Memakai Apache XAMPP, bukan `npm run dev:api`? Letakkan folder `backend` agar terbuka di `/kasirku/backend/api/...`, lalu
  `$env:KASIRKU_API_TARGET = "http://localhost/kasirku/backend"` sebelum `npm run dev`.
- Halaman yang belum tersambung ke API menampilkan "belum tersambung". Untuk melihat tampilan demo lama:
  `$env:VITE_DEMO_PAGES = "1"; npm run dev` (data demo hanya di browser, bukan untuk produksi).
- Migrasi database setelah `git pull`: `php backend\tools\migrate.php` (lihat `docs/MIGRASI.md`).

## Pemeriksaan sebelum commit

```powershell
npm test          # tes frontend
npm run lint
npm run build
php backend\tests\run.php   # tes backend (khusus database berakhiran _test, lihat backend/README.md)
```

## Deploy

Hosting cPanel (PHP + MySQL saja): lihat `backend/README.md` dan `docs/MIGRASI.md`.