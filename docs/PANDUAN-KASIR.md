# Panduan Kasir

Panduan singkat untuk kasir KasirKu. Baca sambil mencoba di komputer. Kalau ragu, tanya Pemilik.

Yang perlu diingat:
- Pakai akun sendiri. Jangan pinjam akun teman, jangan pinjamkan akun Anda.
- Semua angka (total, kembalian) dihitung otomatis. Anda tinggal memeriksa.
- Kalau ada yang aneh, jangan menebak. Tanya Pemilik.

---

## 1. Masuk dan buka shift

Shift = jam kerja Anda. Sebelum berjualan, shift harus dibuka.

1. Buka alamat KasirKu di browser, isi **nama pengguna** dan **password**, lalu tekan **Masuk**.
2. Buka menu **Kasir**.
3. Hitung uang di laci, isi di kotak **Modal awal di laci**, lalu tekan **Buka Shift**.

![Buka shift](screenshots/00-buka-shift.png)

---

## 2. Menjual barang

![Layar kasir](screenshots/02-kasir-keranjang.png)

1. Klik kotak pencarian (atau tekan **F2**). Ketik nama atau kode barang, atau **scan barcode**.
2. Klik barangnya. Barang masuk ke keranjang di sebelah kanan.
3. Ubah **jumlah** di keranjang. Barang yang dijual per meter atau per kg boleh pakai koma, contoh `2,5` meter.
4. Kalau barang dijual dalam satuan lain (misalnya **dus** atau **roll**), pilih satuannya di kolom **Satuan**. Harga menyesuaikan sendiri.
5. Salah masukkan barang? Hapus barisnya di keranjang.

---

## 3. Memilih pelanggan dan bon

Pelanggan perlu dipilih kalau ia **berutang (bon)** atau punya harga khusus.

1. Tekan **Pilih pelanggan**.
2. Ketik nama atau nomor telepon, lalu klik namanya.
3. Pelanggan baru? Tekan tambah pelanggan, isi nama dan telepon, simpan.
4. Untuk bon: di jendela pembayaran pilih **Bon**. Nama pelanggan wajib terisi.
5. Kalau bon melewati batas atau pelanggan punya bon lewat tempo, sistem meminta **PIN Pemilik**. Panggil Pemilik.

---

## 4. Diskon (pakai PIN)

1. Isi diskon di kolom **Diskon** (per barang) atau **Diskon transaksi** (seluruh belanja).
2. Diskon kecil boleh langsung. Diskon yang besar meminta **PIN Pemilik**.
3. Minta Pemilik mengetik PIN 6 angka sendiri. Jangan minta PIN-nya.

![Minta PIN](screenshots/03-modal-pin.png)

---

## 5. Menahan transaksi

Dipakai kalau pelanggan masih mencari barang atau lupa dompet.

1. Tekan **Tahan Transaksi**. Keranjang dikosongkan dan disimpan.
2. Layani pelanggan berikutnya seperti biasa.
3. Untuk melanjutkan: tekan **Transaksi Ditahan**, pilih transaksinya, lalu lanjutkan.
4. **Periksa lagi harga dan jumlah** sebelum membayar. Harga bisa sudah berubah.

![Transaksi ditahan](screenshots/41-tahan.png)

---

## 6. Bayar dan cetak struk

1. Tekan **BAYAR** (atau **F9**).
2. Pilih cara bayar: **Tunai**, **QRIS**, **Transfer**, atau **Bon**.
3. Tunai: isi **Uang diterima**. Kembalian muncul. QRIS/Transfer: isi nomor referensi dari bukti bayar.
4. Tekan **Selesaikan Pembayaran** satu kali saja.
5. Setelah berhasil, tekan **Cetak Struk**.

![Pembayaran](screenshots/04-modal-bayar.png)

![Struk](screenshots/05-struk-58mm.png)

---

## 7. Kalau koneksi internet putus saat membayar

Kadang muncul tulisan: *"Belum diketahui apakah pembayaran ini sudah tercatat."*

1. **Jangan** menutup halaman. **Jangan** membuat transaksi baru untuk barang yang sama.
2. Tunggu internet nyala kembali.
3. Tekan **Coba lagi**. Aman: sistem tidak akan mencatat dua kali.
4. Ragu? Buka **Transaksi saya** dan lihat apakah transaksinya sudah ada.

---

## 8. Retur (barang dikembalikan)

Retur dilakukan lewat menu **Riwayat Transaksi**.

1. Buka **Riwayat Transaksi**, cari transaksinya (nomor faktur atau tanggal), klik.
2. Pada barang yang dikembalikan, tekan **Retur**.
3. Isi **jumlah** yang dikembalikan dan **catatan** (alasannya).
4. Isi **PIN Pemilik** (minta Pemilik mengetiknya), lalu simpan.
5. Kembalikan uang ke pelanggan sesuai yang tertulis di layar.

![Retur](screenshots/09-riwayat-retur-pin.png)

---

## 9. Tutup shift dan hitung laci

Lakukan setiap selesai bekerja.

1. Hitung semua uang di laci, **tanpa melihat angka dari sistem dulu**.
2. Tekan **Tutup shift**.
3. Isi jumlah di kotak **Uang fisik di laci**, lalu tekan **Tutup Shift**.
4. Layar menampilkan uang Anda, angka menurut sistem, dan **selisih**. Selisih (kalau ada) sudah tercatat. Laporkan ke Pemilik.
5. Tekan **Selesai**, lalu **Logout** (ikon keluar di pojok).

![Tutup shift](screenshots/36-shift-kasir.png)

---

## Kalau ada masalah

| Masalah | Yang dilakukan |
|---|---|
| Lupa password | Minta Pemilik me-reset password. |
| Barang tidak ketemu | Coba cari dengan kode atau sebagian nama. Tidak ada? Lapor Pemilik. |
| Harga terlihat salah | Jangan jual dulu. Tanya Pemilik. |
| Salah transaksi sudah selesai | Lapor Pemilik. Pembatalan hanya oleh Pemilik. |
| Layar error / merah | Baca tulisannya, ikuti petunjuk. Kalau tetap, foto layar dan kirim ke Pemilik. |