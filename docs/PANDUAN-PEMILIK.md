# Panduan Pemilik

Panduan singkat untuk Pemilik toko. Bagian **A** dipakai sekali di hari pertama. Bagian **B** untuk kegiatan rutin. Bagian **C** soal keamanan dan cadangan data.

Yang perlu diingat:
- Pemilik punya **PIN 6 angka**. PIN dipakai untuk menyetujui diskon besar, retur, dan pembatalan. Rahasiakan.
- Semua perubahan penting tercatat di menu **Audit Log** (siapa, kapan, apa).

---

# A. Hari pertama

## A1. Isi profil toko

1. Masuk sebagai Pemilik. Ganti password bawaan kalau diminta.
2. Buka **Pengaturan** > **Profil Toko**.
3. Isi nama toko, telepon, alamat, dan tulisan di bawah struk (contoh: "Terima kasih").
4. Tekan simpan.

![Pengaturan](screenshots/39-pengaturan.png)

## A2. Atur aturan toko

Masih di **Pengaturan**. Cukup periksa satu per satu:

1. **Ukuran kertas struk**: 58 mm atau 80 mm sesuai printer.
2. **Aturan Kasir**: apakah kasir boleh retur/void (dengan PIN atau tidak), dan batas diskon tanpa PIN.
3. **Bon**: lama tempo bon (hari) dan tindakan kalau pelanggan punya bon lewat tempo.
4. Tekan simpan.

Tidak yakin? Biarkan isian bawaan. Itu sudah aman.

## A3. Buat akun kasir

1. Buka **Pengguna** > **Tambah Pengguna**.
2. Isi nama, nama pengguna, password awal, pilih peran **Kasir**.
3. Beri tahu kasir nama pengguna dan password-nya. Ia akan diminta menggantinya saat masuk pertama.
4. **Satu orang satu akun.** Kasir berhenti bekerja? Tekan **Nonaktifkan** pada namanya.

## A4. Masukkan data awal pakai template

Template berupa file Excel/CSV. Ada di folder **docs/template-data** (produk.csv, pelanggan.csv, supplier.csv). Penjelasan kolom ada di `docs/TEMPLATE-DATA.md`.

1. Buka template, isi datanya, simpan sebagai **CSV**.
2. **Produk**: menu **Produk** > **Import CSV** > pilih file. Layar menampilkan **pratinjau**. Kalau ada baris salah, layar memberi tahu barisnya. Perbaiki file, pilih lagi. Kalau sudah benar tekan **Simpan**.
3. **Pelanggan** (beserta bon awal): menu **Pelanggan** > **Import CSV**. Caranya sama.
4. **Supplier** (beserta hutang awal): menu **Supplier** > **Import CSV**. Caranya sama.

Penting:
- Kalau ada satu baris salah, **tidak ada** yang tersimpan. Aman.
- Stok awal produk tercatat sebagai "stok awal".
- Bon awal dan hutang awal **tidak mengubah kas dan laporan penjualan**. Itu hanya catatan utang lama.
- Impor pelanggan/supplier yang sama dua kali ditolak supaya saldo tidak ganda.

![Pratinjau impor](screenshots/14-produk-impor-pratinjau.png)

## A5. Salah ketik saldo awal? Koreksi

Bisa dikoreksi **selama belum ada pembayaran** untuk saldo itu.

1. Buka **Pelanggan** (atau **Supplier**), klik namanya.
2. Pada tabel faktur, cari baris bertanda saldo awal, tekan **Koreksi saldo awal**.
3. Pilih **Ubah nominal / jatuh tempo** atau **Batalkan saldo awal ini**.
4. Isi nominal dan jatuh tempo baru (kalau mengubah).
5. Isi **Alasan koreksi** (wajib) dan **PIN Pemilik** (wajib), lalu simpan.

Kalau sudah ada pembayaran, tombol tidak ada dan sistem menolak. Kalau begitu, catat selisihnya sebagai transaksi biasa. Koreksi tercatat di Audit Log (angka sebelum dan sesudah).

![Koreksi saldo awal](screenshots/44-koreksi-saldo-awal.png)

---

# B. Kegiatan rutin

## B1. Beli barang dari supplier

1. Buka **Pembelian** > **Catat Pembelian**.
2. Pilih supplier, cari dan tambahkan barang, isi jumlah dan harga beli.
3. Pilih bayar tunai atau **tempo** (hutang).
4. Tekan **Simpan Pembelian**. Stok bertambah otomatis.

![Catat pembelian](screenshots/20-pembelian-form.png)

## B2. Menerima bayar bon pelanggan

1. Buka **Pelanggan**, klik nama pelanggan.
2. Isi **Bayar bon (Rp)** dan pilih cara bayar.
3. Tekan **Catat Pembayaran**. Sistem melunasi bon yang paling lama dulu.

![Bayar bon](screenshots/24-pelanggan-bayar-alokasi.png)

## B3. Membayar hutang ke supplier

1. Buka **Supplier**, klik nama supplier.
2. Isi **Bayar hutang (Rp)** dan pilih cara bayar.
3. Tekan **Catat Pembayaran**. Hutang yang paling dekat jatuh tempo dilunasi dulu.

## B4. Opname (hitung stok)

1. Buka **Stok** > tab **Stok Opname** > **Sesi Opname Baru**.
2. Hitung barang di rak, isi jumlah hitungannya.
3. Periksa selisih, lalu selesaikan. Stok disesuaikan dan tercatat.

![Opname](screenshots/19-stok-opname.png)

## B5. Cek laporan dan shift

1. **Dashboard**: ringkasan hari ini.
2. **Laporan**: penjualan, laba, dan stok. Pilih tanggalnya.
3. **Shift Kasir**: lihat tiap shift, uang di laci, dan selisihnya. Selisih besar? Tanyakan ke kasir.

![Dashboard](screenshots/30-dasbor.png)

![Laporan penjualan](screenshots/31-laporan-penjualan.png)

![Shift](screenshots/34-shift-semua.png)

## B6. Membatalkan (void) transaksi

1. Buka **Riwayat Transaksi**, klik transaksinya.
2. Tekan **Batalkan Transaksi**, isi **alasan**, dan **PIN Pemilik**.
3. Kalau uangnya sudah dikembalikan dan shift asalnya sudah ditutup, pilih **sumber uang** yang dipakai.
4. Simpan. Stok kembali dan kas menyesuaikan otomatis.

![Batalkan](screenshots/42-void-sumber-uang.png)

---

# C. Keamanan dan cadangan data

## C1. Ganti PIN

1. Buka **Pengaturan** > **PIN Pemilik**.
2. Isi password Anda sekarang dan PIN baru 6 angka.
3. Simpan. Ganti PIN kalau ada yang mungkin mengetahuinya.

## C2. Jaga akun

- **Jangan berbagi akun.** Satu orang satu akun, supaya jelas siapa melakukan apa.
- Jangan menulis password atau PIN di tempat yang terlihat.
- Karyawan berhenti? Langsung **nonaktifkan** akunnya di menu **Pengguna**.
- Lupa password kasir? Tekan **Reset password** pada namanya.
- Pakai komputer toko saja. Selalu **Logout** setelah selesai.

## C3. Cadangan (backup) mingguan

Cadangan = salinan semua data. Kalau komputer atau hosting bermasalah, data tetap aman.

1. Setiap **hari Senin** (atau hari yang Anda tentukan), buka **Pengaturan** > **Cadangan Database**.
2. Tekan **Buat & Unduh Cadangan Sekarang**.
3. File tersimpan di komputer. **Salin file itu ke flashdisk atau Google Drive.**
4. Simpan minimal 4 cadangan terakhir. Hapus yang lebih lama.

Jangan hanya menyimpannya di satu komputer.

![Cadangan](screenshots/43-cadangan.png)

---

## Kalau ada masalah

Catat apa yang terjadi, foto layarnya, lalu hubungi pengembang. Jangan mengubah data langsung di database hosting.