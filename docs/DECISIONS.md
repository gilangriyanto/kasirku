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
