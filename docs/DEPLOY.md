# Panduan Pasang KasirKu di Hosting (cPanel)

Panduan ini ditulis untuk orang yang belum pernah memasang aplikasi web. Ikuti urutannya. Perkiraan waktu: 30-45 menit.

Anda akan menerima tiga berkas dari pengembang (folder `dist-paket`):

| Berkas | Fungsi |
| --- | --- |
| `cek.php` | Pemeriksa hosting. Dipakai SEBELUM memasang, lalu dihapus. |
| `kasirku-X.Y.Z.zip` | Aplikasi lengkap. |
| `kunci-instalasi.txt` | Kunci rahasia untuk halaman instalasi. Jangan dibagikan. |

## 0. Yang harus disiapkan lebih dulu

Dari pemilik toko / pihak hosting:

- Nama domain (mis. `tokomargo.com`) atau subdomain (mis. `kasir.tokomargo.com`) yang sudah mengarah ke hosting.
- Login cPanel (alamat, username, password).
- Paket hosting yang mendukung PHP 8.1 atau lebih baru dan MySQL/MariaDB (hampir semua hosting cPanel mendukung).
- Nama lengkap Pemilik, username login yang diinginkan, password kuat, dan PIN 6 angka (PIN dipakai menyetujui void, retur, dan diskon besar).
- Nama toko, alamat, nomor telepon, dan logo (PNG/JPEG, maksimal 200 KB) untuk struk.
- Daftar kasir (nama dan username).
- Data produk dalam CSV (kode, nama, satuan, harga beli, harga jual, stok awal). Format ada di halaman Produk > Impor.
- Data pelanggan dengan bon dan supplier dengan hutang awal (bila ada).
- Printer struk yang dipakai (58 mm atau 80 mm) dan perangkat kasir (komputer/tablet dengan browser terbaru).

## 1. Pilih versi PHP

1. Masuk cPanel > **MultiPHP Manager**.
2. Pilih domain yang akan dipakai, lalu pilih **PHP 8.1** atau yang lebih baru (8.2/8.3 boleh). Klik **Apply**.
3. Di **MultiPHP INI Editor**, pastikan `upload_max_filesize` dan `post_max_size` minimal `4M` (agar impor CSV lancar).
4. Di **Select PHP Version** (bila ada) > Extensions, pastikan **pdo_mysql** dan **mbstring** dicentang.

## 2. Buat database dan user MySQL

1. cPanel > **MySQL Databases**.
2. **Create New Database**: isi nama, mis. `kasirku`. Hasilnya bernama `cpuser_kasirku` (catat nama lengkapnya).
3. **MySQL Users > Add New User**: buat user (mis. `kasir`) dengan password kuat. Catat user lengkap (`cpuser_kasir`) dan passwordnya.
4. **Add User To Database**: pilih user dan database tadi, klik **Add**, lalu centang **ALL PRIVILEGES** dan simpan.

Host database hampir selalu `localhost` dan port `3306`.

## 3. Unggah dan jalankan cek.php (sebelum memasang)

1. cPanel > **File Manager** > buka folder web: `public_html` (domain utama) atau folder subdomain.
2. **Upload** `cek.php` saja.
3. Buka `https://domain-anda/cek.php` di browser.
4. Baca hasilnya. Setiap baris berstatus **OK**, **PERINGATAN**, atau **MASALAH**. Semua MASALAH harus diperbaiki dulu (pesan di sebelahnya menjelaskan caranya).
   - Bila halaman terbuka dengan `http://` dan ada MASALAH HTTPS, aktifkan SSL dulu (langkah 6) lalu buka ulang.
5. Isi formulir **Uji database** di halaman itu dengan data dari langkah 2, lalu klik **Uji database**. Semua harus OK.
6. Setelah semuanya OK, klik tombol merah **Hapus cek.php sekarang**. Pastikan muncul tulisan "cek.php sudah dihapus". Bila gagal, hapus manual lewat File Manager.

## 4. Unggah dan ekstrak aplikasi

1. Di File Manager (folder web yang sama), **Upload** `kasirku-X.Y.Z.zip`.
2. Klik kanan zip > **Extract**. Pastikan hasil ekstrak langsung berada di folder web: ada `index.html`, folder `api`, dan folder `install` di dalamnya (bukan di dalam sub-folder lagi).
3. Hapus berkas zip setelah selesai.
4. Pastikan **Settings** File Manager mencentang **Show Hidden Files (dotfiles)**; berkas `.htaccess` harus ada di folder web dan di `api`.

## 5. Jalankan instalasi (sekali saja)

1. Buka `https://domain-anda/install/`.
2. Isi:
   - **Kunci instalasi**: dari `kunci-instalasi.txt`.
   - **Database**: host, port, nama database, user, dan password dari langkah 2.
   - **Nama toko**, serta data **Pemilik**: nama, username, password (minimal 8 karakter, jangan yang mudah ditebak), dan PIN 6 angka (PIN tidak boleh angka berulang/berurutan).
3. Klik **Pasang KasirKu**. Instalasi membuat semua tabel, akun Pemilik, dan menyimpan pengaturan koneksi di folder `kasirku_data` (di luar `public_html`, tidak bisa dibuka dari internet).
4. Halaman instalasi mengunci dirinya permanen dan menghapus dirinya sendiri. Bila folder `install` masih ada, hapus lewat File Manager.

Bila instalasi gagal di tengah jalan, sistem mengosongkan database lagi sehingga Anda bisa mengulang dari langkah 5 setelah memperbaiki masalah yang disebutkan di pesan error.

## 6. Aktifkan SSL (HTTPS)

Kasir TIDAK boleh dipakai tanpa HTTPS (password dan data transaksi akan terkirim terbuka).

1. cPanel > **SSL/TLS Status**.
2. Centang domain, lalu klik **Run AutoSSL**. Tunggu beberapa menit sampai ada gembok hijau.
3. Buka `https://domain-anda/`. Alamat `http://` otomatis dialihkan ke `https://`.

## 7. Pasang cadangan otomatis harian (cron)

1. cPanel > **Cron Jobs**.
2. Di **Add New Cron Job**, pilih **Once Per Day (0 0 * * *)**, atau atur jam sepi (mis. menit `30`, jam `23`).
3. Isi **Command** (ganti `USER` dengan username cPanel; untuk subdomain ganti `public_html` dengan folder subdomain):

   ```
   /usr/local/bin/php /home/USER/public_html/api/tools/backup.php --tag=harian --keep=14
   ```

   Bila perintah itu gagal, tanyakan ke hosting lokasi PHP versi 8.1+ (mis. `/opt/cpanel/ea-php82/root/usr/bin/php`).
4. Klik **Add New Cron Job**.
5. Cadangan disimpan di `/home/USER/kasirku_data/backups/`. Cadangan harian terlama dihapus otomatis; yang disimpan 14 terakhir.
6. Cek keesokan harinya: buka KasirKu sebagai Pemilik > **Pengaturan > Cadangan Database**. Harus ada berkas bertanda `harian`.

Ukuran cadangan: sekitar 0,7 MB per 1.000 faktur penjualan (terukur: 50.000 faktur + 150.000 baris item = 36 MB; toko kecil biasanya di bawah 5 MB). Cadangan harian disimpan 14 hari, jadi perkirakan kuota disk = ukuran x 14; kecilkan `--keep=` bila kuota sempit.

Tombol "Buat & Unduh" di Pengaturan membuat cadangan saat itu juga, dengan batas waktu 25 detik (di bawah batas hosting). Untuk database yang sangat besar tombol itu menolak dengan pesan jelas; unduh saja cadangan harian dari cron di daftar yang sama (kolom Unduh).

Cadangan di hosting yang sama TIDAK cukup bila hosting rusak. Biasakan **mengunduh cadangan** (tombol "Buat & Unduh Cadangan Sekarang" di Pengaturan) minimal seminggu sekali dan simpan di flashdisk/Google Drive.

## 8. Buat akun kasir dan data awal

1. Masuk sebagai Pemilik di `https://domain-anda/login`.
2. **Pengguna**: tambah setiap kasir (nama, username, password awal). Kasir diminta mengganti password saat login pertama.
3. **Pengaturan**: lengkapi nama toko, alamat, telepon, footer struk, logo, ukuran kertas, dan aturan kasir.
4. Beri client template di `docs/template-data/` (penjelasan kolom: `docs/TEMPLATE-DATA.md`). **Produk > Import CSV**: sistem menampilkan pratinjau dan baris yang salah; baca hasilnya sebelum menyimpan. Stok awal tercatat sebagai mutasi "Stok awal" (bukan pembelian, kas tidak berubah).
5. **Pelanggan > Import CSV** (kolom `bon_awal`, `jatuh_tempo`) dan **Supplier > Import CSV** (kolom `hutang_awal`): saldo awal menjadi faktur terbuka yang dibayar dengan alokasi normal, tanpa memengaruhi laporan penjualan/laba atau kas. Impor hanya sekali per orang.
6. Ubah PIN Pemilik bila perlu di **Pengaturan > PIN Pemilik**.

## 9. Cek setelah online

- [ ] `https://domain-anda/` terbuka dengan gembok hijau; `http://` dialihkan ke `https://`.
- [ ] Muat ulang pada halaman dalam (mis. `/kasir`) tetap terbuka, bukan "404".
- [ ] `https://domain-anda/api/src/Auth.php`, `https://domain-anda/api/tools/backup.php`, `https://domain-anda/.htaccess`: semuanya "Forbidden"/"403".
- [ ] `https://domain-anda/cek.php` dan `/install/`: tidak ada (404) atau terkunci.
- [ ] Login Pemilik berhasil; login kasir berhasil.
- [ ] Buka shift, jual satu barang tunai, cetak/lihat struk, lalu **void** (uji dengan PIN) dan pastikan stok kembali.
- [ ] Tutup shift dan lihat selisihnya di **Shift Kasir**.
- [ ] Pengaturan > Cadangan Database: tombol unduh menghasilkan berkas `.sql`.
- [ ] Cron berjalan (cek besok).
- [ ] Cetak struk dari printer yang akan dipakai (belum teruji tanpa printer asli; lihat catatan di `docs/PROGRESS.md`).

## 10. Memulihkan dari cadangan (restore)

Gunakan bila data rusak atau pindah hosting. **Semua data saat ini diganti isi cadangan.**

**Cara A: lewat PHP (tanpa SSH, paling mudah)** - di cPanel > **Terminal** bila tersedia:

```
/usr/local/bin/php /home/USER/public_html/api/tools/restore.php NAMA-BERKAS.sql
```

Tanpa `--yes`, perintah hanya memeriksa berkas dan menampilkan rencananya. Bila sudah benar, ulangi dengan `--yes`:

```
/usr/local/bin/php /home/USER/public_html/api/tools/restore.php NAMA-BERKAS.sql --yes
```

NAMA-BERKAS adalah nama berkas di `/home/USER/kasirku_data/backups/` (atau path lengkap berkas yang Anda unggah). Skrip membuat cadangan pengaman bernama `sebelum-restore`, memulihkan, lalu mencocokkan jumlah tabel dan baris dengan cadangan. Hasil akhir harus berbunyi "SELESAI dan terverifikasi".

**Cara B: lewat cron sementara** bila Terminal tidak ada: buat cron job sekali jalan dengan perintah di atas (pakai `--yes`), tunggu hasilnya, lalu hapus cron itu.

**Cara C: lewat phpMyAdmin**: pilih database > **Import** > pilih berkas `.sql`. Bila database tidak kosong, di tab **Operations** > hapus semua tabel dulu (pilih semua tabel > **Drop**). Cocok untuk cadangan kecil (sampai sekitar 10 MB). Untuk cadangan besar phpMyAdmin tidak andal: terukur pada cadangan 36 MB, impor selesai bersih dalam 46 detik bila batas waktu PHP 120 detik, tetapi pada batas 30 detik (umum di hosting) impor berhenti di tengah (15 dari 28 tabel) dan tombol "lanjutkan" macet. Pada kasus itu pakai **Cara A atau B**, yang tidak dibatasi waktu web, atau minta penyedia hosting menaikkan `max_execution_time` sementara.

Setelah restore: buka aplikasi, login, dan periksa transaksi terakhir. Bila cadangan lebih lama dari kejadian, transaksi di antaranya hilang dan harus dicatat ulang.

Pembuktian di lingkungan pengembangan (cadangan, database dihapus, restore, data utuh, aplikasi jalan) ada di tes otomatis "UJI-TOKO 14" dan `docs/PROGRESS.md`.

## 11. Memperbarui aplikasi nanti (tanpa kehilangan data)

1. Login Pemilik > **Pengaturan > Cadangan Database > Buat & Unduh Cadangan Sekarang** (simpan berkasnya).
2. File Manager: unggah `kasirku-versi-baru.zip` ke folder web, lalu **Extract** dan pilih **timpa (overwrite)**. Berkas lama diganti; folder `kasirku_data` (konfigurasi, cadangan) ada di luar `public_html` sehingga TIDAK tersentuh.
3. Jangan ekstrak ulang folder `install` untuk dijalankan lagi: bila muncul, abaikan. Instalasi sudah terkunci permanen (`kasirku_data/install.lock`) dan tidak bisa dijalankan kedua kali. Hapus folder `install` bila ada.
4. Buka KasirKu sebagai Pemilik. Bila ada perubahan database, muncul pemberitahuan. Buka **Pembaruan Database**, masukkan password Pemilik, lalu klik **Perbarui**. Sistem membuat cadangan otomatis sebelum menerapkan, dan transaksi baru ditolak sementara selama pembaruan.
5. Tekan Ctrl+F5 di browser kasir agar memuat tampilan baru.

Bila pembaruan gagal: data tetap aman (pembaruan yang gagal tidak dicatat selesai). Jalankan restore dari cadangan terakhir (bagian 10) lalu hubungi pengembang dengan pesan errornya.

## 12. Bila ada masalah

| Gejala | Penyebab umum | Tindakan |
| --- | --- | --- |
| Halaman putih / "500" | Versi PHP lama atau ekstensi kurang | Ulangi langkah 1; jalankan lagi `cek.php` (unggah lagi) |
| Halaman dalam "404" saat dimuat ulang | `.htaccess` tidak terekstrak | Aktifkan "Show Hidden Files", ekstrak ulang |
| "Tidak dapat terhubung ke server" di aplikasi | `/api` tidak berjalan | Buka `https://domain-anda/api/system/status`; lihat Error Log di cPanel |
| Instalasi menolak: "database tidak kosong" | Tabel dari percobaan lama | Di phpMyAdmin, hapus semua tabel database itu, ulangi |
| Instalasi menolak: "folder data di dalam web" | Struktur folder tak biasa | Buat folder `kasirku_data` di luar folder web, atau minta pengembang membuat `api/data-path.php` |
| Lupa password Pemilik | Alat pengaturan ulang tidak ikut paket (sengaja, demi keamanan) | Hubungi pengembang; ia membuat ulang akun Pemilik lewat alat khusus |
