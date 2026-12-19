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
