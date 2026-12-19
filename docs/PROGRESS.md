# Progres

> Baca file ini dulu di awal setiap sesi.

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
- **Dua kasir benar-benar bersamaan** (race) belum diuji; baru memakai row lock + transaksi. Ini UJI-TOKO #4.
- Idempotency key **belum ada** (lihat risiko).
- Hosting sungguhan (cPanel, LiteSpeed, versi PHP-nya) belum dicoba.

### Status poin audit

| # | Poin | Status | Bukti / catatan |
|---|---|---|---|
| 1 | Pelanggan baru ngebon langsung "Lewat Tempo" / Invalid Date | **Sebagian** | Server mengisi jatuh tempo otomatis (30 hari, sesuai DECISIONS) — tes "uang kurang ditolak; bon wajib pelanggan; bon tidak masuk kas". Tampilan status belum ada (API daftar pelanggan dan frontend belum). |
| 2 | Label "Produk Terlaris 30 hari" salah | **Belum** | Laporan belum dibuat (Langkah 2). |
| 3 | Zona waktu UTC | **Sebagian** | Server `Asia/Jakarta` (PHP + sesi DB +07:00). Belum ada tes yang menguji jam 06.00 WIB (UJI-TOKO #10; butuh laporan). |
| 4 | Hapus produk di transaksi ditahan → crash | **Sebagian** | Skema soft delete (`active`); checkout menolak produk nonaktif — tes "produk nonaktif tidak bisa dijual". Endpoint nonaktifkan produk dan transaksi ditahan belum ada. |
| 5 | Keranjang hilang saat pindah halaman | **Belum** | Frontend (Langkah 3). |
| 6 | Bayar hutang tidak per faktur | **Tertutup** | Tes "pembayaran bon dialokasikan ke faktur tertua…" dan "pembayaran hutang supplier…". |
| 7 | Kas bisa diedit/dihapus | **Tertutup** (tingkat aplikasi) | Tes "kas: koreksi lewat entri pembalik…". Tidak ada endpoint edit/hapus; belum ada trigger di database. |
| 8 | Shift tidak diwajibkan | **Tertutup** | Tes "shift wajib aktif…", "shift: uang seharusnya…"; smoke HTTP. Pengaturan `require_shift` baru ada di DB (UI/endpoint ubah di Langkah 2). |
| 9 | Nomor faktur acak | **Sebagian** | Format `INV-YYYYMMDD-0001` berurutan (tes penjualan tunai). Tidak ganda/loncat saat dua kasir bersamaan belum diuji. |
| 10 | Pembulatan diskon persen / tanpa pembulatan | **Tertutup** | Tes "PPN dan pembulatan…" (alokasi per baris selalu = total). |
| 11 | Opname menimpa penjualan | **Tertutup** | Tes "opname: draft tidak mengubah stok; final memakai selisih…". |
| 12 | HPP terakhir; retur bon yang sudah dibayar sebagian | **Tertutup** | Tes "pembelian: HPP rata-rata…", "retur penjualan bon…". Retur pembelian belum mengembalikan HPP lama (diterima). |
| 13 | Kaitan lewat nama | **Sebagian** | Semua relasi baru memakai ID (`cashier_id`, `user_id`, …) dengan snapshot nama. Belum ada tes khusus; laporan per kasir belum dibuat. |

### Risiko / catatan penting

1. **Tombol bayar ditekan dua kali = transaksi ganda** (belum ada idempotency key). Wajib di Langkah 2 sebelum frontend disambungkan.
2. **Hak diskon/retur masih hard-coded "Pemilik saja"** (`Permissions`), belum sesuai keputusan (PIN Pemilik, batas diskon kasir). Void belum ada.
3. Identitas Git repo ini memakai nama generik `KasirKu Dev <dev@kasirku.invalid>` agar email pribadi tidak terpublikasi. Ganti dengan `git config user.name/user.email` bila mau.
4. Frontend masih prototipe demo (localStorage); jangan dipakai di toko sebelum Langkah 3.

## Menunggu keputusan pemilik proyek

1. **Lockfile npm:** repo memakai `bun.lock`, sedangkan seluruh perintah memakai npm. Usul: pakai `package-lock.json` dan hapus `bun.lock`. (Instalasi saat ini `--no-package-lock`.)
2. **Remote GitHub kosong:** `origin` tidak punya branch apa pun, termasuk `main`. Push pertama `produksi` akan membuatnya; branch `main` demo Lovable tidak ada di remote.
3. Jawaban "Pertanyaan untuk client" di `docs/DECISIONS.md`.
4. Konfirmasi memulai Langkah 2.
