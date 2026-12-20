# Keputusan & Pengaturan

Aturan bisnis yang belum diputuskan pemilik proyek dibuat sebagai **pengaturan** di menu Pengaturan.
Hanya Pemilik yang bisa mengubahnya, dan setiap perubahan tercatat di audit log.

## Pengaturan dan nilai awal

| Pengaturan | Nilai awal | Pilihan / catatan |
|---|---|---|
| Batas diskon kasir | **0%** (kasir tidak bisa diskon) | Di atas batas wajib PIN Pemilik |
| Retur penjualan oleh kasir | **Hanya dengan PIN Pemilik** | |
| Void transaksi oleh kasir | **Hanya dengan PIN Pemilik** | Void wajib alasan |
| Harga grosir | **Otomatis per tingkat qty** | Grup pelanggan (Umum, Teknisi, Kontraktor) disiapkan di skema, opsional |
| Pembulatan total | **Tidak ada** | Tidak ada / Rp100 / Rp500 |
| PPN | **Nonaktif** | Bisa diaktifkan 11% bila toko PKP |
| Tempo bon default | **30 hari** | |
| Ukuran struk | **58mm** | 58mm / 80mm |

## Selisih antara kode sekarang dan keputusan di atas

Kode Fase 0 belum sesuai sepenuhnya. Penyesuaian dijadwalkan di Langkah 2 (lihat `docs/PROGRESS.md`):

- Fase 0 membatasi diskon dan retur **hanya untuk Pemilik** (hard-coded di `Permissions`). Keputusan: dijadikan pengaturan dengan jalur PIN Pemilik untuk kasir.
- Void transaksi belum ada.
- Pengaturan batas diskon, PIN Pemilik, dan grup pelanggan belum ada di skema/API.
- Tempo bon default di skema awal 14 hari; diselaraskan ke 30 hari.

## Pertanyaan untuk client (hanya dicatat, belum dikerjakan)

1. Versi PHP dan MySQL/MariaDB di hosting berapa? (sementara backend dijaga kompatibel PHP 8.1 dan MySQL 5.7 / MariaDB 10.3)
2. Berapa kasir dan perangkat yang dipakai bersamaan?
3. Seberapa stabil internet di toko? (menentukan perlu mode offline atau tidak)
4. Merek printer thermal apa, dan apakah ada laci kas?
5. Apakah toko berstatus PKP (PPN)?
6. Daftar barang curah (per meter, kg, roll, dus) beserta tingkat harganya.

## Catatan teknis

- Aplikasi tidak memakai Lovable lagi. Branch kerja: `produksi`. Branch `main` dicadangkan untuk versi demo Lovable.

## Pengaturan izin & PIN Pemilik (Langkah 2A-3, SUDAH DIIMPLEMENTASI)

Kunci pengaturan (diubah Pemilik lewat `POST settings`, tercatat sebelum/sesudah di audit_log):

| Kunci | Nilai | Nilai awal |
|---|---|---|
| `cashier_max_discount_pct` | 0-100 (persen dari harga sebelum diskon; diskon baris + diskon transaksi dihitung bersama) | 0 |
| `cashier_return` | `pin` (butuh PIN Pemilik) / `off` (kasir tidak boleh) / `free` (bebas) | pin |
| `cashier_void` | `pin` / `off` / `free` | pin |

- PIN Pemilik: **tepat 6 angka** (keputusan pemilik proyek), tolak PIN mudah ditebak (000000, 123456, 121212, 123123, dst.), disimpan ter-hash (`users.pin_hash`), diatur lewat `POST auth/pin` (butuh password). Kasir mengirim `owner_pin` bersama permintaan (penjualan dengan diskon, retur, void).
- PIN salah: maksimal 5 kali per 15 menit per kasir (jejaknya tetap tersimpan walau transaksi dibatalkan), lalu terkunci. Setiap PIN salah dan setiap pemakaian PIN berhasil tercatat di audit_log (kasir, Pemilik penyetuju, jenis tindakan, transaksi).
- Diskon di atas batas selalu lewat PIN (tidak ada mode `free` untuk diskon).
- PIN 6 angka = 1.000.000 kemungkinan; dengan batas 5 percobaan/15 menit per kasir, menebak praktis mustahil.

## Data master (Langkah 2B)

- **Satuan dasar produk terkunci** setelah produk punya riwayat stok (mengubahnya diam-diam akan membuat angka stok berarti lain). Konversi satuan jual (roll, dus) boleh diubah kapan saja: stok dan riwayat selalu dalam satuan dasar.
- **Harga beli 0 diperbolehkan** (belum diketahui); harga jual wajib > 0. Laba produk dengan HPP 0 akan tampak besar di laporan sampai ada pembelian.
- **Grup harga pelanggan** (umum / teknisi / kontraktor): diskon persen per grup, diatur Pemilik di Pengaturan (group_discount_<grup>, awal 0%). Bila diskon grup dan harga grosir sama-sama berlaku, dipakai harga TERENDAH (tidak ditumpuk). Diskon grup otomatis tidak dihitung ke batas diskon kasir; struk menampilkan potongannya (sale_items.list_price/price_source/group_discount).
- **Kasir menambah pelanggan**: pengaturan `cashier_add_customer` (awal: mati). Mengubah/menonaktifkan pelanggan tetap hanya Pemilik.
- Kategori/satuan/pelanggan/supplier yang sudah punya data terkait tidak bisa dihapus, hanya dinonaktifkan; yang kosong boleh dihapus (tercatat di audit).
- **Pembelian dalam satuan beli** (dus, roll; unit_id di item pembelian, memakai konversi product_units): stok, qty, dan HPP selalu dalam satuan dasar. HPP rata-rata dihitung dari total baris / qty dasar. Satuan beli, faktor, jumlah, dan harga per satuan beli disimpan sebagai snapshot di purchase_items; retur pembelian boleh dalam satuan beli (unit: buy) memakai faktor snapshot itu, bukan faktor terkini.

## Batas bon (Langkah 2B2)

- **Batas bon per pelanggan** (customers.credit_limit, kosong = tanpa batas), diatur Pemilik. Penjualan bon yang membuat saldo melewati batas: kasir butuh PIN Pemilik (aksi credit, tercatat di audit); Pemilik langsung lolos, tercatat credit_override_owner. Saldo dibaca dengan locking read setelah baris pelanggan dikunci, sehingga dua kasir bersamaan tidak bisa sama-sama lolos.
- **Pelanggan dengan bon lewat jatuh tempo**: pengaturan on_overdue_policy = warn (awal: tetap boleh, dengan peringatan) / lock (kasir ditolak, Pemilik boleh dengan peringatan) / pin (butuh PIN Pemilik).
- Harga beli 0: laporan laba menandai produk itu "HPP belum diketahui" dan menampilkan jumlahnya terpisah (dikerjakan di Bagian C).

## Transaksi ditahan (Langkah C1)

- Disimpan di server (tabel `held_carts`) per kasir; Pemilik melihat dan boleh membuang semua. Maksimal 20 per kasir (batas pengaman, bukan aturan toko). Kasir lain tidak bisa melihat atau membuka tahanan orang lain.
- Menahan tidak mengurangi stok dan tidak mengunci harga. Saat dilanjutkan harga DIHITUNG ULANG; produk nonaktif dikeluarkan dari keranjang dengan peringatan, harga berubah dan stok kurang hanya peringatan (bukan error). Yang menentukan tetap checkout saat dibayar.
- Tahanan kedaluwarsa otomatis setelah 7 hari (pengaturan `held_expire_days`; lihat keputusan pemilik di bagian akhir); Pemilik juga dapat membuangnya.

## Laporan dan dashboard (Langkah C2-C3)

Semua laporan hanya untuk Pemilik (`report.read`; kasir tidak punya laporan). Tanggal dan "hari ini" memakai WIB.

- **Penjualan** = jumlah `total` faktur berstatus selesai pada tanggal faktur. **Faktur void tidak dihitung** (tetapi bisa ditampilkan terpisah dengan `include_void`).
- **Retur** = refund retur penjualan pada **tanggal retur** (bukan tanggal faktur asal), hanya untuk faktur yang tidak void. Retur mengurangi penjualan dan laba pada tanggal itu. **Penjualan bersih = penjualan - retur.**
- **Laba kotor** = penjualan bersih - PPN (bagian pajak faktur, dan bagian pajak dalam retur secara proporsional) - HPP (jumlah x HPP snapshot saat transaksi; HPP barang yang diretur dikurangkan).
- **HPP belum diketahui**: barang yang terjual dengan HPP 0 (harga beli belum diisi) ditandai. Pendapatan mereka (di luar PPN) ditampilkan terpisah (`unknown_cost_revenue`), disertai daftar produknya, dan `gross_profit_known` = laba kotor setelah pendapatan itu dikeluarkan. Dashboard juga menampilkan jumlah produk ber-stok dengan HPP 0.
- **Produk terlaris**: urut jumlah bersih (default) atau nilai; jumlah/nilai bersih dari retur (retur dihitung pada faktur asalnya, berbeda dari laporan Penjualan yang memakai tanggal retur; selisih ini disengaja agar produk yang diretur tidak tampak terlaris).
- **Stok & nilai persediaan** = keadaan SAAT INI (bukan per tanggal): nilai = stok x HPP rata-rata per produk (dibulatkan per produk).
- **Hutang-piutang** = keadaan saat ini dari faktur terbuka (bon pelanggan, pembelian tempo); tidak ada kolom saldo tersendiri. "Lewat tempo" = jatuh tempo sebelum hari ini.
- **Arus kas** = buku kas (`cash_entries`); saldo awal = jumlah sebelum tanggal awal; entri pembalik tampil sebagai entri arah berlawanan.
- **Stok menipis** (dashboard) = produk aktif dengan stok minimum > 0 dan stok <= stok minimum (stok minimum 0 = tidak dipantau).
- **Top 5 produk di dashboard** memakai periode yang sama dengan grafik (7/14/30 hari terakhir) dan labelnya ikut berubah (memperbaiki audit #2).

## CSV laporan (Langkah C5)

UTF-8 dengan BOM, pemisah `;` (Excel Indonesia), CRLF, angka tanpa pemisah ribuan; **desimal memakai koma** (agar terbaca sebagai angka di Excel berlokal Indonesia; titik akan terbaca sebagai teks/tanggal). Teks berawalan `=`, `+`, `-`, `@` diberi awalan `'` supaya tidak dijalankan sebagai rumus. **Belum dicoba di Excel sungguhan** (hanya dites format dan penguraian ulang).

## Performa laporan (Langkah C7)

Diukur dengan `backend/tests/perf.php`: 50.000 faktur setahun (~150.000 item, 4.400 retur, 25.000 catatan kas, 2.000 produk) di MariaDB 10.11 laptop pengembangan. Sebelum indeks: laba kotor 3,4 dtk, piutang 0,9 dtk, dashboard 1,2 dtk. Sesudah migrasi 004 dan perbaikan (laporan laba tidak lagi menjalankan agregasi dua kali): semua laporan di bawah 1,5 dtk (laba kotor 1,4 dtk; produk terlaris 0,95 dtk; lainnya <0,6 dtk). Harga: indeks tambahan membuat tulis data sedikit lebih lambat dan memakai ruang disk (puluhan MB untuk 50.000 faktur). Belum diukur di shared hosting sungguhan.

## Keputusan pemilik proyek (setelah Bagian C, Desember 2026)

- **Migrasi di hosting**: opsi A (tombol "Perbarui database", khusus Pemilik, password ulang, daftar migrasi tampil dulu, cadangan lewat PHP WAJIB sukses, mode pemeliharaan, kunci anti-ganda, audit log) + opsi D (skrip CLI/cron). Database tertinggal dari kode = operasi tulis ditolak + banner di frontend. Detail di `docs/MIGRASI.md`.
- **Transaksi ditahan kedaluwarsa otomatis** setelah **7 hari** (pengaturan `held_expire_days`, 0 = tidak pernah; Pemilik mengubah). Yang kedaluwarsa tidak tampil dan tidak bisa dilanjutkan; dibersihkan oleh pembersihan berkala. Keranjang yang sudah terlanjur dibuka lalu dibayar setelah lewat batas tetap sah.
- **Kasir mendapat ringkasan shift sendiri** (`GET shifts/summary`): daftar transaksinya di shift berjalan (untuk cetak ulang struk), **tanpa** uang tunai yang diharapkan, tanpa total per metode. **Tutup shift = blind count**: kasir memasukkan hitungan fisik lebih dulu; barulah server mengembalikan yang diharapkan dan selisihnya.
- **Hitung ulang di server (`POST sales/quote`)** (usulan teknis untuk memenuhi "frontend tidak menghitung angka final"): menjalankan aturan checkout yang sama persis lalu membatalkannya (tidak menyimpan apa pun, tidak memakai nomor faktur, tanpa Idempotency-Key). Tindakan yang butuh PIN dikembalikan di `needs_pin`; kesalahan (stok kurang dll.) dilempar seperti checkout.


## Langkah 3A (Desember 2026)

- **Nomor referensi transfer**: pengaturan equire_transfer_ref (awal: **wajib**, Pemilik bisa mematikan). Disimpan di sales.payment_ref (maks 60 karakter) hanya untuk QRIS/Transfer. Ini keputusan bawaan yang aman, bukan aturan pemilik; mohon dikonfirmasi.
- **Koneksi putus saat bayar** (butir pesan terpotong): diasumsikan hasil tidak pasti, kasir mengulang dengan Idempotency-Key yang sama; keranjang dan kunci tersimpan di perangkat sehingga selamat dari muat ulang. USULAN, mohon dikonfirmasi.
- **Halaman yang belum tersambung** disembunyikan di balik pesan elum tersambung (bukan data demo) agar data demo di browser tidak dikira data toko. Tampilan demo lama hanya bila VITE_DEMO_PAGES=1.

## Langkah 3B (Desember 2026)

- **Riwayat untuk kasir**: pengaturan `cashier_see_all_history` (awal: **mati**). Kasir hanya melihat transaksinya sendiri; Pemilik bisa membuka agar kasir melihat semua. Detail transaksi kasir lain ditolak server (403).
- **Retur pembelian**: jumlah dalam satuan beli bila item dibeli dalam dus/roll; server mengonversi. Uang kembali hanya dicatat ke kas bila faktur dibayar tunai dan hutang sudah lunas (aturan lama, tidak diubah).
- **Pembayaran bon/hutang**: jumlah melebihi saldo ditolak di UI dan server; kasir boleh membayar bon, hanya Pemilik membayar hutang supplier dan mengatur batas bon/grup harga.
- **Tanggal jatuh tempo kosong** ditampilkan "-" (tidak pernah "Invalid Date"). Status per faktur selalu dari server.

## Langkah 3C
- Semua pengaturan di atas dapat diubah Pemilik dari halaman Pengaturan (nilai awal tidak berubah). Kunci yang diatur di layar: store_name, address, phone, footer, logo, show_logo, paper, tax_enabled, tax_rate, rounding, cashier_return, cashier_void, cashier_max_discount_pct, cashier_add_customer, cashier_see_all_history, require_shift, require_transfer_ref, bon_due_days, bon_overdue_policy, held_expire_days, group_discount_{umum,teknisi,kontraktor}. Tidak ada aturan bisnis baru yang ditetapkan di 3C.
- Logo: PNG/JPEG/WebP/GIF maksimal 200 KB (SVG ditolak karena bisa memuat skrip); ditolak juga di layar sebelum dikirim.

## Void/retur tunai dan sumber uang (Desember 2026, keputusan pemilik)
- Shift asal transaksi masih terbuka: uang keluar dicatat di shift asal (laci fisiknya sama).
- Shift asal sudah ditutup: yang melakukan void/retur WAJIB memilih sumber uang: `active_shift` (laci shift yang sedang aktif milik pelaku) atau `owner_cash` (kas Pemilik di luar laci). Tanpa pilihan ditolak (kode `cash_source_required`).
- `owner_cash` hanya untuk Pemilik, atau kasir dengan PIN Pemilik yang sah. Dicatat dua entri buku kas tanpa shift: keluar (Void/Retur Penjualan) dan masuk (Dana Pemilik), dengan catatan sumbernya; saldo laci tidak berubah. Pilihan tercatat di audit (`cash_source`, `cash_shift_id`).

## Langkah 4 (Desember 2026)
- Lokasi data: `kasirku_data/` di luar folder web memuat `config.php`, `backups/`, `install.lock`. Dapat diubah lewat `KASIRKU_DATA_DIR` atau `api/data-path.php`.
- Rotasi cadangan: harian disimpan 14 terakhir (`--keep=14` di cron), tag lain 10 terakhir per tag. Angka ini nilai awal aman di perintah cron (bukan aturan bisnis); pemilik dapat mengubah `--keep`.
- Pemulihan menimpa SEMUA tabel dan selalu membuat cadangan pengaman `sebelum-restore` lebih dulu.
- Instalasi memakai kunci acak per paket (`kunci-instalasi.txt`) agar orang lain tidak bisa memasang lebih dulu di domain yang baru diunggah.
- Alat pengaturan ulang akun (`make-owner.php`) sengaja tidak ikut paket.
## Penutup Langkah 4: data awal dan cadangan besar (Desember 2026)
- Saldo awal bon/hutang masuk sebagai faktur terbuka bertanda `is_opening` (nomor `SAB-`/`SAH-`), keputusan pemilik: dibayar dengan alokasi normal dan tidak memengaruhi laporan penjualan/laba atau kas. Tempo bawaan bila kosong = pengaturan `bon_due_days`. Impor kedua untuk orang yang sama ditolak (mencegah saldo ganda).
- Tombol cadangan web memakai batas 25 detik (atau `max_execution_time` - 5 bila lebih kecil, minimal 3 detik); lewat itu ditolak dengan arahan memakai cadangan cron. Ini batas teknis, bukan aturan bisnis.
- Restore data besar disarankan lewat `restore.php`, bukan phpMyAdmin (lihat PROGRESS).

## Koreksi saldo awal (Desember 2026, keputusan pemilik)
- Saldo awal (bon pelanggan / hutang supplier) boleh diubah nominal dan jatuh temponya, atau dibatalkan, HANYA oleh Pemilik dan HANYA selama belum ada pembayaran yang dialokasikan ke faktur itu (dan belum ada retur). Sudah ada pembayaran = ditolak dengan pesan jelas.
- Wajib alasan dan PIN Pemilik (PIN tetap diminta walau yang melakukan Pemilik sendiri). Tercatat di audit log (opening_update / opening_cancel) dengan nilai sebelum/sesudah.
- Batal: faktur bon menjadi oid, faktur hutang ditutup lewat eturned_total = total; tidak ada gerakan kas atau stok. Setelah dibatalkan, impor ulang CSV untuk orang itu diperbolehkan lagi.
