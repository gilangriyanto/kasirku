# Skenario Uji Penerimaan (toko)

Yang bisa diotomatiskan akan dijadikan tes (backend: `backend/tests/run.php`). Kolom status diisi saat tesnya ada.

| # | Skenario | Status tes |
|---|---|---|
| 1 | Jual kabel 2,5 meter + 1 roll kabel yang sama; stok benar dalam satuan dasar. | **otomatis** (run.php: "Satuan jual & konversi", desimal 2,5 m) |
| 2 | Jual paku 0,75 kg; total dan pembulatan benar untuk setiap pilihan pembulatan. | sebagian (desimal + pembulatan Rp500 dites; Rp100/tanpa belum) |
| 3 | Beli 12 pcs, harga grosir tingkat terpakai otomatis. | sebagian (tingkat qty dites; pembelian dalam satuan dus belum) |
| 4 | Dua kasir bersamaan menjual barang yang stoknya tinggal 1: hanya satu berhasil, nomor faktur tidak ganda atau loncat. | **otomatis** (run.php: "Race: dua kasir...", "Race: banyak kasir membuat faktur...") |
| 5 | Tombol bayar ditekan dua kali / koneksi putus saat bayar: tercatat sekali. | **otomatis** (run.php: 5 tes Idempotency termasuk request kedua saat yang pertama masih diproses; smoke-http) |
| 6 | Kontraktor ngebon 3 faktur, bayar sebagian: alokasi ke faktur tertua, status dan saldo benar, jatuh tempo terisi otomatis. | sebagian (2 faktur dites; jatuh tempo 30 hari dites; 3 faktur + status belum) |
| 7 | Retur sebagian atas bon yang sudah dibayar sebagian: kas dan saldo benar. | sebagian (retur penuh dites; retur sebagian belum) |
| 8 | Void: stok dan kas kembali, tercatat di audit log. | **otomatis** (run.php: 7 tes Void: tunai, retur parsial, QRIS, bon, PIN kasir, shift tertutup, race) |
| 9 | Kasir mencoba diskon di atas batas tanpa PIN, membuka menu Pemilik lewat URL, atau memanggil API langsung: ditolak server. | sebagian (diskon/retur/void tanpa PIN; API master data/pengguna/pengaturan dari kasir -> 403: run.php + smoke-http; "menu Pemilik lewat URL" menunggu frontend) |
| 10 | Transaksi jam 06.00 WIB tercatat di tanggal hari ini. | **otomatis** (run.php: 3 tes zona waktu dengan PHP berzona UTC) |
| 11 | Tutup shift: selisih laci benar, transaksi shift terkunci. | sebagian (selisih laci dites; penguncian transaksi belum) |
| 12 | Opname: ada penjualan saat menghitung, stok akhir tetap benar. | sebagian (ada di Fase 0) |
| 13 | Struk rapi di 58mm dan 80mm, cetak ulang berlabel "SALINAN". | belum (manual) |
| 14 | Backup dibuat, database dihapus, restore berhasil, data utuh. | belum (manual) |
| 15 | PPN aktif dan nonaktif: total dan struk benar. | sebagian (PPN aktif ada di Fase 0) |
| 16 | Impor 500 produk dari CSV: pratinjau menunjukkan baris salah + alasan, baru tersimpan setelah konfirmasi; satu baris salah = tidak ada yang tersimpan. | **otomatis** (run.php: 4 tes CSV; smoke-http) |
| 17 | Pemilik terakhir tidak bisa dinonaktifkan/diturunkan, walau dua Pemilik saling menurunkan bersamaan. | **otomatis** (run.php: 2 tes Pengguna) |
| 18 | Produk dinonaktifkan: hilang dari kasir, riwayat dan struk lama tetap benar walau nama diganti. | **otomatis** (run.php: Produk nonaktif) |
