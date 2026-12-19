# Paritas fitur demo → versi produksi

Status: **belum** → **API siap** → **frontend tersambung** → **dites**.
Fitur demo tidak boleh dihapus. Status "API siap" di bawah berarti kode ada di server, tetapi belum terbukti sampai tesnya dijalankan (lihat `docs/PROGRESS.md`).

| Menu | Fitur demo | Status |
|---|---|---|
| **Login** | Login owner/kasir, logout, sesi | API siap (belum terbukti) |
| | Akun demo klik-isi | akan dihapus (diganti login asli) |
| **Dashboard** | Kartu penjualan/transaksi/laba/stok menipis/piutang, grafik 7/14/30 hari, top 5 produk, transaksi terakhir | belum |
| **Kasir** | Cari/scan barcode, keranjang, tier harga, diskon, PPN, bayar Tunai/QRIS/Transfer/Bon, struk | API siap (checkout) |
| | Tahan transaksi | belum |
| | Shortcut F2/F9 | belum (frontend) |
| **Riwayat** | Filter, detail, cetak ulang, retur, export CSV | API siap (detail, retur, void); daftar/filter/ekspor belum (Bagian C) |
| **Produk** | CRUD, kategori, satuan, import/export CSV, label barcode | API siap + dites (CRUD, nonaktifkan, kategori/satuan, satuan jual & konversi, harga bertingkat, barcode EAN-13 internal, impor CSV pratinjau + simpan, ekspor CSV, daftar berpaginasi); label barcode = frontend, belum |
| **Stok** | Stok saat ini, penyesuaian manual, opname, mutasi | API siap (penyesuaian, opname); daftar & mutasi belum |
| **Pembelian** | Buat pembelian multi-baris, Lunas/Tempo, retur | API siap |
| **Supplier** | CRUD, hutang, bayar hutang, riwayat | API siap + dites (CRUD, nonaktifkan/hapus aman, saldo hutang, bayar hutang); riwayat per supplier belum |
| **Pelanggan** | CRUD, bon, bayar bon, riwayat | API siap + dites (CRUD, grup harga, saldo bon, bayar bon); grup harga belum memengaruhi harga (menunggu keputusan); riwayat per pelanggan belum |
| **Kas** | Catat kas masuk/keluar, daftar | API siap (catat, koreksi); daftar belum |
| **Shift** | Buka/tutup shift, selisih laci | API siap |
| **Laporan** | Penjualan, Laba Kotor, Produk Terlaris, per Kasir, Stok & Nilai, Hutang-Piutang, Arus Kas | belum |
| **Pengguna** | CRUD user, reset password, role | API siap + dites (buat, ubah nama/username/role, reset password sementara, nonaktifkan, Pemilik terakhir terkunci, audit) |
| **Pengaturan** | Profil toko, logo, struk, PPN, reset demo | API siap + dites (profil, logo, kertas struk, PPN, pembulatan, tempo bon, shift, izin kasir, ubah PIN Pemilik; semua tercatat di audit). Reset demo dihapus (tidak berlaku di produksi) |

Fitur baru yang tidak ada di demo: harga bertingkat, qty desimal, HPP rata-rata, buku kas append-only, audit log, void, PIN Pemilik.
