# Migrasi skema database

Mulai Langkah 2B2, **semua perubahan skema lewat `backend/database/migrations/NNN_nama.sql`**.

- `001_baseline.sql` = skema saat ini (salinan `schema.sql` per Langkah 2B). Jangan diubah lagi.
- Setiap perubahan berikutnya = berkas baru `002_...`, `003_...`, dst. **Dan** `schema.sql` ikut diperbarui (snapshot penuh untuk instalasi baru dan tes). Ada tes yang memastikan *database kosong + semua migrasi = skema `schema.sql`* (kolom, index, foreign key, pengaturan awal).
- Tabel `schema_migrations` mencatat versi, nama, checksum, dan waktu. Migrasi yang sudah jalan lalu diubah isinya **ditolak** (buat migrasi baru).
- Runner aman dijalankan berulang dan memakai `GET_LOCK` agar tidak ada dua runner bersamaan.
- Aturan menulis migrasi: kompatibel MySQL 5.7 / MariaDB 10.3 (jangan `ADD COLUMN IF NOT EXISTS`, itu hanya MariaDB). DDL MySQL **tidak bisa di-rollback**: bila pernyataan ke-N gagal, pernyataan sebelumnya tetap berlaku dan migrasi tidak dicatat selesai. Karena itu satu migrasi sebaiknya kecil dan fokus.

## Menjalankan (komputer pengembang / server dengan SSH)

```powershell
php backend/tools/migrate.php --status     # lihat status
php backend/tools/migrate.php              # jalankan yang belum
php backend/tools/migrate.php --baseline   # database lama dari schema.sql sebelum ada migrasi: tandai 001 selesai
```

**Selalu backup database dulu** (phpMyAdmin > Export).

## Usulan menjalankan di shared hosting tanpa SSH (BELUM diimplementasikan, menunggu keputusan pemilik proyek)

| Opsi | Cara | Risiko |
|---|---|---|
| **A. Tombol "Perbarui database" di Pengaturan (Pemilik)** | Endpoint `POST system/migrate` hanya Pemilik, memakai runner yang sama; menampilkan hasil per migrasi. | Permintaan web bisa kena batas waktu PHP pada migrasi besar; DDL tidak bisa rollback sehingga migrasi setengah jalan butuh perbaikan manual; endpoint yang mengubah skema ada di aplikasi (dibatasi Pemilik + CSRF + idempotency + tercatat di audit, dan hanya menjalankan berkas yang ikut ter-deploy). Lupa backup = tidak bisa kembali. |
| **B. Berkas satu kali `migrate-web.php` + token rahasia** | Unggah, buka sekali dengan token, lalu hapus. | Berkas yang bisa mengubah database tergeletak di web selama diunggah; token bocor = bahaya. Tidak disarankan. |
| **C. Cron sekali jalan (cPanel > Cron Jobs)** | Jadwalkan `php .../tools/migrate.php` beberapa menit ke depan, lalu hapus cron-nya. | Tidak ada umpan balik hasil kecuali log; tergantung hosting menyediakan cron + path PHP yang benar. |
| **D. Manual lewat phpMyAdmin** | Tempel isi berkas `NNN_*.sql` di tab SQL, lalu tambahkan baris di `schema_migrations`. | Rawan salah/lupa mencatat; cocok hanya untuk darurat. |

**Rekomendasi:** A untuk pemakaian rutin (Pemilik melihat status dan hasilnya, ada prasyarat "backup dulu" yang ditampilkan jelas) dengan D sebagai cadangan darurat. Menunggu keputusan Anda sebelum membuat endpoint A.