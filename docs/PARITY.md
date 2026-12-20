# Paritas fitur demo → versi produksi

Status: **belum** → **API siap** → **frontend tersambung** → **dites**.
"dites" berarti ada tes otomatis (backend dan/atau e2e) yang lulus; rinciannya di kolom status dan `docs/PROGRESS.md`.

| Menu | Fitur demo | Status |
|---|---|---|
| **Login** | Login owner/kasir, logout, sesi | **dites** (e2e `sesi.e2e.ts`: login salah, ganti password wajib, logout, sesi habis kembali ke login tanpa kehilangan keranjang, keranjang tidak bocor antar pengguna) |
| | Akun demo klik-isi | dihapus (diganti login asli) |
| **Dashboard** | Kartu penjualan/transaksi/laba/stok menipis/piutang, grafik 7/14/30 hari, top 5 produk, transaksi terakhir | **dites** (e2e `dasbor.e2e.ts`: angka dari server hari ini WIB, void terpisah, top 5 berlabel periode, kasir ditolak, server mati menampilkan Coba lagi; backend `GET dashboard`) |
| **Kasir** | Cari/scan barcode, keranjang, tier harga, diskon, PPN, bayar Tunai/QRIS/Transfer/Bon, struk | **dites** (e2e `uji-toko.e2e.ts`, `diskon-grup.e2e.ts`, `screenshots.e2e.ts`: UJI-TOKO 1, 2, 3, 5, 9; harga/total dari `POST sales/quote`, PIN Pemilik, Idempotency-Key tetap saat mengulang, struk 58/80 mm) |
| | Tahan transaksi | **dites** (backend "Transaksi ditahan" + e2e `tahan.e2e.ts`: tahan, stok tidak berkurang, lanjutkan, bayar, tahanan terhapus) |
| | Shortcut F2/F9 | **dites** (e2e `tahan.e2e.ts`: F2 memfokuskan pencarian, F9 membuka pembayaran) |
| **Riwayat** | Filter, detail, cetak ulang, retur, export CSV | frontend tersambung + dites e2e (Langkah 3B-1): filter tanggal/metode/kasir/status, ringkasan dari server, detail, cetak ulang berlabel SALINAN, retur (PIN), void (alasan wajib, aturan shift tertutup), ekspor CSV Pemilik |
| **Produk** | CRUD, kategori, satuan, import/export CSV, label barcode | frontend tersambung + dites e2e (Langkah 3B-2): daftar berpaginasi, tambah/ubah/nonaktifkan, satuan jual, harga bertingkat, flag desimal, barcode internal, impor CSV dua tahap, ekspor CSV, label barcode, kategori dan satuan |
| **Stok** | Stok saat ini, penyesuaian manual, opname, mutasi | frontend tersambung + dites e2e (Langkah 3B-3): stok saat ini, penyesuaian manual dengan alasan, opname berbasis snapshot (UJI-TOKO 12), mutasi stok |
| **Pembelian** | Buat pembelian multi-baris, Lunas/Tempo, retur | frontend tersambung + dites e2e (Langkah 3B-4): multi-baris dalam satuan beli, Lunas/Tempo, daftar dengan status, detail, retur pembelian |
| **Supplier** | CRUD, hutang, bayar hutang, riwayat | frontend tersambung + dites e2e (Langkah 3B-5): CRUD, saldo hutang, faktur tempo, riwayat, jatuh tempo |
| **Pelanggan** | CRUD, bon, bayar bon, riwayat | frontend tersambung + dites e2e (Langkah 3B-5): CRUD, grup harga dan batas bon (hanya Pemilik), bayar bon dialokasikan ke faktur tertua, status per faktur (UJI-TOKO 6), jatuh tempo aman. Diskon grup harga diterapkan server di sales/quote dan checkout (tes backend + e2e `diskon-grup.e2e.ts`: Teknisi dapat potongan, grosir lebih murah menang) |
| **Kas** | Catat kas masuk/keluar, daftar | frontend tersambung + dites e2e (Langkah 3B-6): daftar + saldo dari server, kas masuk/keluar manual, koreksi dengan entri pembalik, catatan otomatis read-only dengan sumbernya |
| **Shift** | Buka/tutup shift, selisih laci | **dites** (e2e `shift.e2e.ts`: Pemilik melihat semua shift, hasil blind count, selisih, transaksi per shift; kasir hanya ringkasan tanpa total tunai yang diharapkan; backend "Shift (Pemilik)") |
| **Laporan** | Penjualan, Laba Kotor, Produk Terlaris, per Kasir, Stok & Nilai, Hutang-Piutang, Arus Kas | **dites** (e2e `laporan.e2e.ts`: 7 tab, filter, ekspor CSV, penanda HPP belum diketahui, void terpisah, rentang terbalik ditolak, kasir ditolak; backend rekonsiliasi data acak). Hanya Pemilik |
| **Pengguna** | CRUD user, reset password, role | **dites** (e2e `pengguna.e2e.ts`: tambah dengan validasi gagal, reset password, nonaktifkan/aktifkan, audit, Pemilik terakhir terlindungi, kasir 403; backend 2 tes Pengguna) |
| **Audit log** | (tidak ada di demo) | **dites** (e2e `audit.e2e.ts`: filter pengguna/aksi/entitas/tanggal, nilai sebelum/sesudah, kasir 403; backend "Audit log") |
| **Pengaturan** | Profil toko, logo, struk, PPN, reset demo | **dites** (e2e `pengaturan.e2e.ts`: validasi gagal, simpan profil/aturan kasir/diskon grup, audit, ubah PIN, tautan Pembaruan Database, kasir 403, logo SVG ditolak). Reset demo dihapus (tidak berlaku di produksi) |

Semua halaman sudah tersambung ke API dan dites (Langkah 3C). Kode demo lama (`src/lib/demo.ts`, `src/lib/operations.ts`, `src/features/*` demo, `VITE_DEMO_PAGES`, halaman "belum tersambung") **sudah dihapus** atas permintaan pemilik proyek di 3C; paritas fiturnya tercatat di tabel ini.

Fitur baru yang tidak ada di demo: audit log (tampilan Pemilik dengan filter), pembelian dalam satuan beli, batas bon pelanggan, diskon grup harga, harga bertingkat, qty desimal, HPP rata-rata, buku kas append-only, audit log, void, PIN Pemilik.
