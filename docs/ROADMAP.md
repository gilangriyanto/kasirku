# Roadmap KasirKu

Arsitektur (jangan diganti tanpa persetujuan pemilik proyek): shared hosting cPanel, backend PHP tanpa framework + MySQL
di `backend/`, frontend SPA statis di `public_html`, zona waktu Asia/Jakarta, uang integer rupiah, qty desimal.
Kompatibel PHP 8.1 dan MySQL 5.7 / MariaDB 10.3.

## Langkah 1 — Fondasi dan verifikasi Fase 0 *(sedang / lihat PROGRESS.md)*

Cek lingkungan, simpan aturan kerja dan rencana ke repo, jalankan dan perbaiki Fase 0 sampai semua tes lulus.

## Langkah 2 — Lengkapi API

- CRUD produk: soft delete, satuan dan konversi, harga bertingkat, flag qty desimal.
- CRUD kategori, pelanggan, supplier, user (relasi memakai ID).
- Pengaturan toko, termasuk semua pengaturan di `docs/DECISIONS.md` dan PIN Pemilik.
- Transaksi ditahan di server.
- Void (stok dan kas dibalik, tidak pernah dihapus).
- Dashboard dan 7 laporan (tanggal WIB); export CSV.
- Idempotency key per transaksi (tombol bayar dua kali / internet putus tercatat sekali).
- Setiap endpoint cek role di server dan punya tes.

## Langkah 3 — Sambungkan frontend

- Satu lapisan API client; localStorage hanya untuk preferensi tampilan dan keranjang sementara.
- Hapus akun demo di login, data seed sembako, dan hardcode "Gilang" / "Cilacap".
- Qty desimal, pilih satuan, harga tingkat otomatis, input PIN Pemilik bila diperlukan, keranjang tidak hilang saat pindah halaman / refresh, wajib buka shift.
- Tangani internet putus, sesi habis (tanpa kehilangan keranjang), stok tidak cukup, konflik data; tombol nonaktif saat proses berjalan.

## Langkah 4 — Build dan deploy

- Ubah build Lovable (SSR Cloudflare) menjadi SPA statis.
- `.htaccess` untuk fallback route dan `/api`.
- Panduan deploy cPanel langkah demi langkah dalam bahasa sederhana, cron backup harian, uji restore, akun Pemilik pertama.

## Langkah 5 — Uji penerimaan

Sesuai `docs/UJI-TOKO.md`.

## Ditunda kecuali diminta

Mode offline, payment gateway QRIS, nomor seri / garansi, multi-cabang, laporan pajak.
QRIS / Transfer cukup konfirmasi manual + nomor referensi.
