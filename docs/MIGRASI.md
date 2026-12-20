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

## Menjalankan di shared hosting tanpa SSH (diputuskan pemilik proyek: opsi A + D, SUDAH diimplementasikan)

### A. Tombol "Perbarui database" (Pengaturan > Pembaruan database, khusus Pemilik)

1. Pemilik membuka halaman itu: daftar migrasi yang akan dijalankan tampil lebih dulu (`GET system/plan`).
2. Pemilik memasukkan **password akunnya lagi** (dibatasi 5 salah per 15 menit) lalu mengonfirmasi (`POST system/migrate`).
3. Server: mengambil kunci `GET_LOCK` (tidak bisa jalan dua kali bersamaan) -> **membuat cadangan database lewat PHP** (tanpa `exec`/`mysqldump`) -> **bila cadangan gagal, migrasi TIDAK dijalankan** -> menyalakan mode pemeliharaan -> menjalankan migrasi -> mematikan mode pemeliharaan (juga saat gagal) -> melepas kunci.
4. Semua tahap tercatat di audit log: `db_backup`, `db_backup_failed`, `db_migrate_start`, `db_migrate_done`, `db_migrate_failed`.

**Database tertinggal dari kode**: bila ada migrasi di kode yang belum tercatat di `schema_migrations`, API menolak SEMUA operasi tulis (HTTP 503, kode `db_outdated`, pesan "Database perlu diperbarui...") dan frontend menampilkan banner "Database perlu diperbarui, hubungi Pemilik". Membaca tetap diizinkan. **Selama pemeliharaan** operasi tulis ditolak dengan kode `maintenance` ("Sistem sedang diperbarui..."); penanda pemeliharaan berakhir sendiri setelah 15 menit bila proses mati di tengah jalan. `GET system/status` (tanpa login) dan `auth/me` memuat statusnya.

**Cadangan**: berkas `kasirku-YYYYMMDD-HHMMSS-<tag>-<16 hex acak>.sql` di folder `backup_dir` (config.php). Bawaan: folder `kasirku-backups` di sebelah folder kode (di hosting: satu tingkat DI ATAS `public_html` bila kode ada di `public_html/api`; sebaiknya isi `backup_dir` ke path di luar `public_html`). Folder dijaga `.htaccess` "tolak semua" + `index.html` kosong; izin berkas 0600. Isinya satu snapshot InnoDB yang konsisten; jumlah baris per tabel diverifikasi dan berkas diakhiri penanda selesai (kalau tidak cocok, berkas dihapus dan migrasi tidak jalan). Cadangan lama TIDAK dihapus otomatis: bersihkan sesekali lewat File Manager.

**Memulihkan cadangan** (bila migrasi gagal atau data rusak): cPanel > phpMyAdmin > pilih database > Import > pilih berkas `.sql` dari folder cadangan (unduh dulu lewat File Manager/FTP). Berkas memuat `DROP TABLE IF EXISTS` + `CREATE TABLE` + data, jadi menimpa isi database dengan keadaan saat cadangan dibuat.

Keterbatasan yang jujur: DDL MySQL tidak bisa di-rollback. Bila migrasi gagal di tengah, sebagian pernyataannya bisa sudah berlaku; database tetap ditandai tertinggal (operasi tulis ditolak) dan cadangan sebelum pembaruan tersedia untuk dipulihkan. Permintaan web bisa kena batas waktu PHP pada database yang sangat besar (cadangan memakai `set_time_limit(0)` bila diizinkan hosting).

### D. Skrip CLI / cron (cadangan, untuk pengembang atau hosting dengan cron)

```powershell
php backend/tools/backup.php        # cadangan sekarang
php backend/tools/migrate.php       # cadangan otomatis, lalu migrasi (tambahkan --no-backup untuk melewati; tidak disarankan)
```

Di cPanel > Cron Jobs: jadwalkan `php /home/USER/path/backend/tools/migrate.php` sekali beberapa menit ke depan, lalu hapus cron-nya.

### Instalasi baru dan menambah migrasi

- `schema.sql` berakhir dengan blok `schema_migrations` (dibuat `php backend/tools/sync-schema.php`) yang mencatat semua migrasi yang ada, sehingga instalasi baru dari `schema.sql` TIDAK dianggap tertinggal. **Setiap kali menambah migrasi: jalankan `sync-schema.php`** (tes `schema.sql mencatat semua migrasi` gagal bila lupa).
- Database lama yang dibuat dari `schema.sql` SEBELUM Langkah 3A (belum punya tabel `schema_migrations`): jalankan `php backend/tools/migrate.php --baseline` (menandai 001 selesai, lalu menjalankan sisanya). Bila database itu dibuat dari `schema.sql` versi terbaru sebelum blok ini ada (sudah memuat kolom migrasi 002-004), minta pengembang menandai migrasi yang sudah berlaku secara manual -- jangan menjalankan ulang.