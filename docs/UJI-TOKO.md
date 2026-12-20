# Skenario Uji Penerimaan (toko)

Yang bisa diotomatiskan akan dijadikan tes (backend: `backend/tests/run.php`). Kolom status diisi saat tesnya ada.

| # | Skenario | Status tes |
|---|---|---|
| 1 | Jual kabel 2,5 meter + 1 roll kabel yang sama; stok benar dalam satuan dasar. | **otomatis** (run.php: "Satuan jual & konversi", desimal 2,5 m) |
| 2 | Jual paku 0,75 kg; total dan pembulatan benar untuk setiap pilihan pembulatan. | sebagian (desimal + pembulatan Rp500 dites; Rp100/tanpa belum) |
| 3 | Beli 12 pcs, harga grosir tingkat terpakai otomatis. | sebagian (tingkat qty dites; pembelian dalam satuan dus belum) |
| 4 | Dua kasir bersamaan menjual barang yang stoknya tinggal 1: hanya satu berhasil, nomor faktur tidak ganda atau loncat. | **otomatis** (run.php: "Race: dua kasir...", "Race: banyak kasir membuat faktur...") |
| 5 | Tombol bayar ditekan dua kali / koneksi putus saat bayar: tercatat sekali. | **otomatis** (e2e di layar Kasir: tekan dua kali, koneksi putus setelah server mencatat, API gagal sebelum sampai server, "Coba lagi" memakai kunci sama; run.php: 5 tes Idempotency termasuk request kedua saat yang pertama masih diproses; smoke-http) |
| 6 | Kontraktor ngebon 3 faktur, bayar sebagian: alokasi ke faktur tertua, status dan saldo benar, jatuh tempo terisi otomatis. | **otomatis** (e2e `orang.e2e.ts`: 3 faktur bon, bayar sebagian, alokasi ke faktur tertua, status, saldo, jatuh tempo; tidak ada Invalid Date) |
| 7 | Retur sebagian atas bon yang sudah dibayar sebagian: kas dan saldo benar. | **otomatis** (e2e `riwayat.e2e.ts`: retur atas bon dibayar sebagian dengan PIN, saldo 56.000) |
| 8 | Void: stok dan kas kembali, tercatat di audit log. | **otomatis** (run.php + e2e `riwayat.e2e.ts`: alasan wajib, stok/kas/audit, kasir di shift tertutup ditolak) |
| 9 | Kasir mencoba diskon di atas batas tanpa PIN, membuka menu Pemilik lewat URL, atau memanggil API langsung: ditolak server. | **otomatis** (run.php + smoke-http; e2e `e2e/uji-toko.e2e.ts`: PIN salah ditolak, halaman Pemilik lewat URL kembali ke Kasir, API langsung 403) |
| 10 | Transaksi jam 06.00 WIB tercatat di tanggal hari ini. | **otomatis** (run.php: 3 tes zona waktu dengan PHP berzona UTC) |
| 11 | Tutup shift: selisih laci benar, transaksi shift terkunci. | sebagian (selisih laci dites; penguncian transaksi belum) |
| 12 | Opname: ada penjualan saat menghitung, stok akhir tetap benar. | **otomatis** (run.php + e2e `stok.e2e.ts`: penjualan saat menghitung, stok akhir = stok sekarang + selisih) |
| 13 | Struk rapi di 58mm dan 80mm, cetak ulang berlabel "SALINAN". | sebagian (foto layar 58mm/80mm dicek mata; cetak ulang berlabel "SALINAN" dites e2e; cetak ke printer termal belum) |
| 14 | Backup dibuat, database dihapus, restore berhasil, data utuh. | belum (manual) |
| 15 | PPN aktif dan nonaktif: total dan struk benar. | sebagian (PPN aktif ada di Fase 0) |
| 16 | Impor 500 produk dari CSV: pratinjau menunjukkan baris salah + alasan, baru tersimpan setelah konfirmasi; satu baris salah = tidak ada yang tersimpan. | **otomatis** (run.php: 4 tes CSV; smoke-http) |
| 17 | Pemilik terakhir tidak bisa dinonaktifkan/diturunkan, walau dua Pemilik saling menurunkan bersamaan. | **otomatis** (run.php: 2 tes Pengguna) |
| 18 | Produk dinonaktifkan: hilang dari kasir, riwayat dan struk lama tetap benar walau nama diganti. | **otomatis** (run.php: Produk nonaktif) |
| 19 | Pelanggan Teknisi (diskon grup 10%) membeli barang yang juga punya harga grosir: dipakai harga terendah, tidak ditumpuk; struk menampilkan potongan; tidak memakan batas diskon kasir. | **otomatis** (run.php: "Diskon grup") |
| 20 | Pelanggan dengan batas bon Rp1.000.000 ngebon sampai melewati batas: kasir ditolak, lanjut dengan PIN Pemilik (tercatat); dua kasir ngebon bersamaan tidak sama-sama lolos. | **otomatis** (run.php: 3 tes "Batas bon", "Bon lewat jatuh tempo") |
| 21 | Beli 2 roll kabel (1 roll = 100 m) Rp450.000/roll: stok +200 m, HPP rata-rata per meter benar; retur 1 roll mengembalikan 100 m. | **otomatis** (run.php: "Pembelian satuan beli") |
| 22 | Tahan transaksi, ubah harga dan nonaktifkan salah satu produk, lanjutkan: peringatan jelas, tidak error; bayar dua kali dari tahanan yang sama ditolak. | **otomatis** (run.php: "Transaksi ditahan"; smoke-http) |
| 23 | Laporan hari ini cocok dengan buku kas, daftar faktur, dan saldo bon (data ratusan transaksi campuran: void, retur, bon, QRIS). | **otomatis** (run.php: "Rekonsiliasi laporan dengan data acak", 2 seed; mutasi terdeteksi) |
| 24 | Barang dengan harga beli 0 terjual: laporan laba menandainya "HPP belum diketahui" dan memisahkan nilainya. | **otomatis** (run.php: "Laporan: angka pasti") |
| 25 | Ekspor laporan dibuka di Excel Indonesia: kolom rapi, angka bisa dijumlah, nama barang berkoma/kutip tidak merusak kolom. | sebagian (format dites otomatis: BOM, `;`, angka polos; **buka sungguhan di Excel = manual**) |
| 26 | Laporan setahun 50.000 transaksi tetap cepat. | **diukur** (`backend/tests/perf.php`; semua laporan < 1,5 detik di laptop pengembangan; belum diukur di hosting sungguhan) |
| 27 | Pemilik menelusuri audit log: siapa memberi diskon/void/retur, filter pengguna, aksi, tanggal. | **otomatis** (run.php: "Audit log") |
