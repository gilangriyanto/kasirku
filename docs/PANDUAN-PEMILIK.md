# Panduan Pemilik

## Sebelum mulai

Panduan ini untuk Pemilik toko. Bagian **A** dipakai sekali saja, di hari pertama. Bagian **B** untuk pekerjaan rutin. Bagian **C** tentang keamanan dan cadangan data.

> **Penting:** Pemilik memegang **PIN** 6 angka. PIN dipakai kasir (diketik oleh Anda sendiri) untuk menyetujui diskon besar, retur, dan pembatalan. Rahasiakan PIN dan jangan dibagikan.

> **Tips:** Semua perubahan penting dicatat otomatis di menu **Audit Log**: siapa yang melakukan, kapan, dan apa yang berubah.

## A. Hari pertama

### A1. Isi profil toko

1. Masuk sebagai Pemilik. Kalau diminta mengganti password bawaan, ikuti petunjuk di layar.
2. Buka menu **Pengaturan**. Bagian pertama adalah **Profil Toko**.
3. Isi **Nama toko**, **Telepon toko**, **Alamat**, dan **Footer struk** (tulisan di bagian bawah struk, misalnya ucapan terima kasih).
4. Tekan **Simpan Pengaturan** di bagian bawah halaman.

![Pengaturan, bagian Profil Toko. Data ini tampil di struk.](panduan/gambar/p02-profil-toko.png)

### A2. Atur aturan toko

Masih di halaman **Pengaturan**. Periksa satu per satu:

1. **Ukuran kertas struk**: pilih 58 mm atau 80 mm sesuai printer.
2. **Aturan Kasir**: tentukan apakah kasir boleh melakukan **retur** dan **pembatalan**, dengan PIN Anda atau tanpa PIN. Tentukan juga **Batas diskon kasir tanpa PIN (%)**.
3. **Bon dan Transaksi Ditahan**: isi **Tempo bon (hari)**, yaitu lama pelanggan boleh berutang, dan pilih sikap toko terhadap pelanggan yang bonnya sudah lewat tempo.
4. Tekan **Simpan Pengaturan**.

![Pengaturan, bagian Aturan Kasir dan Bon.](panduan/gambar/p03-aturan-kasir.png)

> **Tips:** Belum yakin? Biarkan isian bawaan. Isian itu sudah aman dan bisa diubah kapan saja.

### A3. Buat akun kasir

1. Buka menu **Pengguna**, lalu tekan **Tambah Pengguna**.
2. Isi **Nama**, **Username**, dan **Password sementara**. Pastikan **Role** adalah **Kasir**.
3. Tekan **Simpan**.
4. Beri tahu kasir username dan password sementaranya. Saat masuk pertama kali, kasir diminta membuat password sendiri.
5. Kasir berhenti bekerja? Tekan **Nonaktifkan** pada namanya. Kasir lupa password? Tekan **Reset password**.

![Menambah akun kasir.](panduan/gambar/p04-tambah-pengguna.png)

> **Penting:** Satu orang, satu akun. Jangan biarkan kasir berbagi akun supaya jelas siapa melakukan apa.

### A4. Masukkan data awal dengan file template

Data produk, pelanggan, dan supplier bisa dimasukkan sekaligus dari file tabel. Template berupa tiga file (**produk.csv**, **pelanggan.csv**, **supplier.csv**) yang diberikan bersama panduan ini. Buka dengan Excel, isi, lalu simpan kembali sebagai **CSV**. Jangan mengubah baris judul di baris pertama.

1. **Produk**: buka menu **Produk**, tekan **Import CSV**, lalu pilih file produk Anda.
2. Layar menampilkan **pratinjau**. Periksa isinya. Kalau ada baris yang salah, layar menyebutkan nomor barisnya. Perbaiki file lalu pilih lagi.
3. Kalau sudah benar, tekan **Simpan** (misalnya **Simpan 3 produk**).
4. **Pelanggan** (beserta bon awal): buka menu **Pelanggan**, tekan **Import CSV**. Langkahnya sama.
5. **Supplier** (beserta hutang awal): buka menu **Supplier**, tekan **Import CSV**. Langkahnya sama.

![Pratinjau sebelum data produk disimpan.](panduan/gambar/p05-impor-produk.png)

![Pratinjau data pelanggan beserta bon awal.](panduan/gambar/p06-impor-pelanggan.png)

> **Penting:** Kalau ada satu baris yang salah, tidak ada satu pun yang tersimpan. Jadi aman dicoba berulang kali.

> **Tips:** Bon awal dan hutang awal hanya mencatat utang yang sudah ada sebelum memakai KasirKu. Keduanya tidak masuk ke laporan penjualan dan tidak mengubah uang di kas. Stok awal produk tercatat sebagai "Stok awal".

### A5. Salah ketik saldo awal? Koreksi

Bon awal atau hutang awal yang salah ketik bisa dikoreksi, **selama belum ada pembayaran** untuk saldo itu.

1. Buka **Pelanggan** (atau **Supplier**), lalu klik namanya.
2. Pada tabel faktur, cari baris yang bertanda **Saldo awal**, lalu tekan **Koreksi**.
3. Pilih **Ubah nominal / jatuh tempo** atau **Batalkan saldo awal ini**.
4. Kalau mengubah, isi **Nominal baru** dan **Jatuh tempo baru**.
5. Isi **Alasan koreksi** (wajib) dan **PIN Pemilik** (wajib), lalu tekan **Simpan koreksi**.

![Daftar faktur pelanggan. Saldo awal punya tombol Koreksi.](panduan/gambar/p07-detail-saldo-awal.png)

![Mengoreksi saldo awal: alasan dan PIN wajib diisi.](panduan/gambar/p08-koreksi-saldo-awal.png)

> **Penting:** Kalau saldo itu sudah pernah dibayar, KasirKu menolak koreksi dan tombolnya tidak ada. Catat selisihnya sebagai transaksi biasa. Setiap koreksi tercatat di Audit Log lengkap dengan angka sebelum dan sesudahnya.

## B. Pekerjaan rutin

### B1. Beli barang dari supplier

1. Buka menu **Pembelian**, lalu tekan **Catat Pembelian**.
2. Pilih **Supplier**. Pada **Pembayaran** pilih **Lunas sekarang** kalau langsung dibayar, atau **Tempo (hutang ke supplier)** kalau belum dibayar. Untuk tempo, isi **Jatuh tempo**.
3. Cari barang yang dibeli, pilih satuan (misalnya **dus**), lalu isi jumlah dan harga beli. Tekan **Tambah baris** untuk barang berikutnya.
4. Tekan **Simpan Pembelian**. Stok bertambah otomatis.

![Mencatat pembelian dari supplier secara tempo.](panduan/gambar/p09-pembelian.png)

### B2. Menerima pembayaran bon pelanggan

1. Buka menu **Pelanggan**, lalu klik nama pelanggan.
2. Isi **Bayar bon (Rp)** dan pilih **Metode**. Untuk membayar seluruh bon, tekan **Lunasi semua**.
3. Tekan **Catat Pembayaran**.
4. Layar menunjukkan faktur mana yang terlunasi. Bon yang paling lama dilunasi lebih dulu.

![Mengisi jumlah pembayaran bon.](panduan/gambar/p10-bayar-bon.png)

![Hasil pembayaran: faktur yang terlunasi dan sisa bon.](panduan/gambar/p11-bayar-bon-hasil.png)

### B3. Membayar hutang ke supplier

1. Buka menu **Supplier**, lalu klik nama supplier.
2. Isi **Bayar hutang (Rp)** dan pilih **Metode**.
3. Tekan **Catat Pembayaran**. Hutang yang paling dekat jatuh temponya dilunasi lebih dulu.

![Membayar hutang ke supplier.](panduan/gambar/p12-bayar-hutang.png)

### B4. Menghitung stok (opname)

1. Buka menu **Stok**, pilih tab **Stok Opname**, lalu tekan **Sesi Opname Baru**.
2. Tekan **Mulai Opname**. Cari barang, lalu isi jumlah yang Anda hitung di kolom **Fisik**.
3. Tekan **Simpan Draft** kalau ingin melanjutkan nanti.
4. Kalau semua sudah dihitung, tekan **Finalisasi**, lalu **Ya, Finalisasi**. Stok disesuaikan dan tercatat.

![Opname: isi jumlah hitungan di kolom Fisik.](panduan/gambar/p13-opname.png)

> **Tips:** Penjualan yang terjadi saat Anda menghitung tidak hilang. Stok akhir dihitung dari stok sekarang ditambah selisih hitungan Anda.

### B5. Melihat laporan dan shift

1. **Dashboard**: ringkasan hari ini, yaitu penjualan, laba, stok menipis, piutang, dan hutang.
2. **Laporan**: pilih tab yang dibutuhkan (**Penjualan**, **Laba Kotor**, **Produk Terlaris**, **Per Kasir**, **Stok & Nilai**, **Hutang-Piutang**, **Arus Kas**), lalu atur tanggalnya. **Export CSV** menyalin laporan ke Excel.
3. **Shift Kasir**: lihat tiap shift kasir, uang yang dihitung kasir, dan selisihnya dengan hitungan sistem. Selisih besar? Tanyakan ke kasir yang bertugas.

![Dashboard.](panduan/gambar/p01-dasbor.png)

![Laporan penjualan per hari.](panduan/gambar/p14-laporan.png)

![Daftar shift semua kasir, lengkap dengan selisih laci.](panduan/gambar/p15-shift.png)

### B6. Membatalkan transaksi atau menerima retur

1. Buka **Riwayat Transaksi**, lalu klik transaksi yang dimaksud.
2. Untuk **membatalkan seluruh transaksi**, tekan **Batalkan Transaksi**, isi **Alasan pembatalan**, lalu tekan **Batalkan Transaksi** sekali lagi. Stok kembali dan kas menyesuaikan sendiri.
3. Untuk **retur sebagian barang**, tekan tombol **Retur** pada barang yang dikembalikan, isi jumlahnya, lalu tekan **Simpan Retur**.
4. Kalau shift transaksi itu sudah ditutup dan uang harus dikembalikan, pilih **sumber uang** yang dipakai.

![Membatalkan transaksi: alasan wajib diisi.](panduan/gambar/p16-batalkan.png)

> **Tips:** Sebagai Pemilik, Anda tidak perlu mengetik PIN. PIN hanya diminta dari kasir.

## C. Keamanan dan cadangan data

### C1. Mengganti PIN

1. Buka **Pengaturan**, lalu turun ke bagian **PIN Pemilik**.
2. Isi **Password Anda saat ini** dan **PIN baru (6 angka)**.
3. Tekan **Ubah PIN**.

![Mengganti PIN Pemilik.](panduan/gambar/p17-ganti-pin.png)

> **Penting:** Ganti PIN kalau ada kemungkinan orang lain mengetahuinya, dan setiap ada kasir yang berhenti bekerja.

### C2. Menjaga akun tetap aman

1. **Jangan berbagi akun.** Satu orang satu akun.
2. Jangan menulis password atau PIN di tempat yang terlihat.
3. Karyawan berhenti? Segera **Nonaktifkan** akunnya di menu **Pengguna**.
4. Selalu keluar dari KasirKu (ikon panah keluar di pojok kanan atas) kalau meninggalkan komputer.

### C3. Cadangan data mingguan

Cadangan adalah salinan seluruh data toko. Kalau komputer atau hosting bermasalah, data tetap aman.

1. Setiap hari yang Anda tentukan (misalnya hari Senin), buka **Pengaturan**, lalu turun ke **Cadangan Database**.
2. Tekan **Buat & Unduh Cadangan Sekarang**. Sebuah file akan terunduh ke komputer.
3. **Salin file itu ke flashdisk atau Google Drive.**
4. Simpan paling sedikit empat cadangan terakhir. Cadangan yang lebih lama boleh dihapus dari flashdisk.

![Membuat dan mengunduh cadangan data.](panduan/gambar/p18-cadangan.png)

> **Penting:** Jangan hanya menyimpan cadangan di komputer toko. Kalau komputernya rusak atau hilang, cadangannya ikut hilang.

## Kalau ada masalah

Catat apa yang terjadi, foto layarnya, lalu hubungi pengembang. Jangan mengubah data langsung di hosting.