# Paritas fitur demo → versi produksi

Status: **belum** → **API siap** → **frontend tersambung** → **dites**.
Fitur demo tidak boleh dihapus. Status "API siap" di bawah berarti kode ada di server, tetapi belum terbukti sampai tesnya dijalankan (lihat `docs/PROGRESS.md`).

| Menu | Fitur demo | Status |
|---|---|---|
| **Login** | Login owner/kasir, logout, sesi | frontend tersambung (Langkah 3A; login, ganti password wajib, sesi habis kembali ke login tanpa kehilangan keranjang, penjaga rute per role). Interaksi browser belum diuji otomatis |
| | Akun demo klik-isi | dihapus (diganti login asli) |
| **Dashboard** | Kartu penjualan/transaksi/laba/stok menipis/piutang, grafik 7/14/30 hari, top 5 produk, transaksi terakhir | API siap + dites (`GET dashboard`: hari ini WIB, stok menipis, piutang dan bon jatuh tempo, grafik 7/14/30 hari, top 5 dengan label periode yang benar). Hanya Pemilik. Daftar `transaksi terakhir` belum |
| **Kasir** | Cari/scan barcode, keranjang, tier harga, diskon, PPN, bayar Tunai/QRIS/Transfer/Bon, struk | frontend tersambung (Langkah 3A): harga/total dari `POST sales/quote`, PIN Pemilik bila diminta server, referensi transfer, Idempotency-Key tetap saat mengulang. Belum diuji di browser sungguhan |
| | Tahan transaksi | API siap + dites (disimpan di server per kasir, Pemilik melihat semua; stok tidak dikurangi; harga dihitung ulang saat dilanjutkan dengan peringatan; `held_id` pada pembayaran) |
| | Shortcut F2/F9 | frontend tersambung (Langkah 3A) |
| **Riwayat** | Filter, detail, cetak ulang, retur, export CSV | API siap (detail, retur, void); daftar/filter/ekspor belum (Bagian C) |
| **Produk** | CRUD, kategori, satuan, import/export CSV, label barcode | API siap + dites (CRUD, nonaktifkan, kategori/satuan, satuan jual & konversi, harga bertingkat, barcode EAN-13 internal, impor CSV pratinjau + simpan, ekspor CSV, daftar berpaginasi); label barcode = frontend, belum |
| **Stok** | Stok saat ini, penyesuaian manual, opname, mutasi | API siap (penyesuaian, opname); daftar & mutasi belum |
| **Pembelian** | Buat pembelian multi-baris, Lunas/Tempo, retur | API siap |
| **Supplier** | CRUD, hutang, bayar hutang, riwayat | API siap + dites (CRUD, nonaktifkan/hapus aman, saldo hutang, bayar hutang); riwayat per supplier belum |
| **Pelanggan** | CRUD, bon, bayar bon, riwayat | API siap + dites (CRUD, grup harga, saldo bon, bayar bon); grup harga belum memengaruhi harga (menunggu keputusan); riwayat per pelanggan belum |
| **Kas** | Catat kas masuk/keluar, daftar | API siap (catat, koreksi); daftar belum |
| **Shift** | Buka/tutup shift, selisih laci | frontend tersambung (Langkah 3A): buka shift, ringkasan shift kasir, tutup shift blind count |
| **Laporan** | Penjualan, Laba Kotor, Produk Terlaris, per Kasir, Stok & Nilai, Hutang-Piutang, Arus Kas | API siap + dites (`GET reports/{sales,profit,products,cashiers,stock,debts,cashflow}`, filter tanggal/kasir/metode/harian-bulanan, ekspor CSV Excel Indonesia, tes rekonsiliasi data acak). Hanya Pemilik |
| **Pengguna** | CRUD user, reset password, role | API siap + dites (buat, ubah nama/username/role, reset password sementara, nonaktifkan, Pemilik terakhir terkunci, audit) |
| **Pengaturan** | Profil toko, logo, struk, PPN, reset demo | API siap + dites (profil, logo, kertas struk, PPN, pembulatan, tempo bon, shift, izin kasir, ubah PIN Pemilik; semua tercatat di audit). Reset demo dihapus (tidak berlaku di produksi) |

Halaman selain Kasir, Shift, Login, dan Pembaruan Database (Dashboard, Riwayat, Produk, Stok, Pembelian, Supplier, Pelanggan, Kas, Laporan, Pengguna, Pengaturan) **belum tersambung**: menampilkan "belum tersambung ke server". Kode demo lama tetap ada (`src/features/*-demo`, `VITE_DEMO_PAGES=1`) dan tidak dihapus.

Fitur baru yang tidak ada di demo: audit log (tampilan Pemilik dengan filter), pembelian dalam satuan beli, batas bon pelanggan, diskon grup harga, harga bertingkat, qty desimal, HPP rata-rata, buku kas append-only, audit log, void, PIN Pemilik.
