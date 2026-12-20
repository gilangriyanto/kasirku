# Template Data Awal untuk Client

Tiga berkas contoh ada di folder `docs/template-data/`:

| Berkas | Isi | Dimasukkan lewat |
| --- | --- | --- |
| `produk.csv` | Daftar barang, harga, dan stok awal | Menu **Produk > Import CSV** |
| `pelanggan.csv` | Pelanggan, dan bon (piutang) awal bila ada | Menu **Pelanggan > Import CSV** |
| `supplier.csv` | Supplier, dan hutang awal bila ada | Menu **Supplier > Import CSV** |

Semuanya diisi di Excel lalu disimpan sebagai **CSV**. Setiap berkas sudah berisi 3 baris contoh toko listrik. **Hapus baris contoh, jangan hapus baris judul (baris pertama).**

## Cara mengisi dengan Excel (Indonesia)

1. Buka berkas `.csv` dengan Excel (klik dua kali). Kolom otomatis terpisah.
2. Isi data mulai baris ke-2. Satu barang/pelanggan/supplier = satu baris.
3. **Simpan sebagai**: pilih **CSV UTF-8 (Comma delimited) (*.csv)**. Titik koma maupun koma sebagai pemisah sama-sama dikenali.
4. Jangan menambah, menghapus, atau mengganti nama kolom. Kolom boleh dikosongkan bila bukan "wajib".
5. Di aplikasi, buka menu yang sesuai, klik **Import CSV**, pilih berkas. Aplikasi menampilkan **pratinjau**: berapa baris benar, dan baris yang salah beserta alasannya. **Belum ada yang tersimpan** pada tahap ini.
6. Bila ada baris salah, perbaiki di Excel lalu pilih berkas lagi. Bila semua benar, klik **Simpan**. **Satu baris salah = tidak ada yang tersimpan**, jadi tidak ada data setengah masuk.

Beberapa hal agar Excel tidak merusak data:

- **Angka uang tulis polos**: `7500`, bukan `7.500` dan bukan `Rp 7.500`. Tanpa titik/koma ribuan.
- **Barcode panjang**: sebelum mengetik, blok kolom `barcode` > klik kanan > Format Cells > **Text**. Kalau tidak, Excel mengubah `8991234567890` menjadi `8,99123E+12` dan barcode rusak.
- **Tanggal** tulis `31/12/2026` (hari/bulan/tahun) atau `2026-12-31`.
- Pakai **satu berkas untuk satu jenis data**. Maksimal sekitar 5.000 baris per impor; bila lebih, bagi menjadi beberapa berkas.

---

## 1. Produk (`produk.csv`)

Wajib hanya **nama** dan **harga_jual**. Sisanya opsional.

| Kolom | Wajib? | Artinya dan cara mengisi | Contoh |
| --- | --- | --- | --- |
| `kode` | Opsional | Kode barang buatan toko. **Kosong = dibuatkan otomatis** (P000001, P000002, ...). Tidak boleh sama dengan barang lain. | `KBL-NYM-2X15` |
| `barcode` | Opsional | Angka di kemasan barang untuk dipindai. **Kosong = barang tidak punya barcode.** Barang tetap bisa dicari lewat kode atau nama di layar Kasir, dan barcode internal toko bisa dibuat nanti di form produk (tombol buat barcode) lalu dicetak sebagai stiker. Isi 4 sampai 32 huruf/angka tanpa spasi. Tidak boleh sama dengan barang lain. | `8991234567890` |
| `nama` | **Wajib** | Nama yang tampil di kasir dan struk. | `Kabel NYM 2x1,5 mm Eterna` |
| `kategori` | Opsional | Pengelompokan. Kalau belum ada, dibuatkan otomatis. | `Kabel` |
| `satuan` | Opsional | Satuan terkecil yang dijual dan dihitung stoknya: `meter`, `pcs`, `kg`, `roll`, `dus`. Kalau belum ada, dibuatkan otomatis. | `meter` |
| `harga_jual` | **Wajib** | Harga jual **per satuan di kolom `satuan`**, rupiah bulat, lebih dari 0. | `7500` |
| `harga_beli` | Opsional | Harga modal per satuan. Dipakai untuk menghitung laba. **Kosong = modal belum diketahui**; laporan laba menandainya "HPP belum diketahui" sampai ada pembelian. | `5800` |
| `desimal` | Opsional | `ya` bila boleh dijual pecahan (kabel per meter, paku per kg). `tidak` (atau kosong) bila hanya bulat (pcs). | `ya` |
| `stok_min` | Opsional | Batas peringatan stok menipis, dalam satuan di kolom `satuan`. | `100` |
| `stok` | Opsional | **Stok awal** saat ini, dalam satuan di kolom `satuan`. Dicatat sebagai mutasi "Stok awal" (bukan pembelian, tidak mengubah kas). Pecahan boleh memakai koma atau titik (`12,5`) bila `desimal` = `ya`. **Hanya dipakai untuk barang baru**; untuk barang yang sudah ada, ubah stok lewat Pembelian atau Opname. | `250` |
| `harga_bertingkat` | Opsional | Harga grosir: `jumlah_minimal:harga`, beberapa tingkat dipisah garis tegak `\|`. Contoh `50:7200\|100:6900` = beli 50 ke atas Rp 7.200, 100 ke atas Rp 6.900. | `50:7200\|100:6900` |
| `satuan_jual` | Opsional | Satuan jual lain yang berisi berapa satuan dasar, `nama:isi`, dipisah `\|`. Contoh `roll:100` = 1 roll berisi 100 meter. `dus:12` = 1 dus berisi 12 pcs. Kasir bisa memilih satuan ini saat menjual, stok tetap dalam satuan dasar. | `roll:100` |
| `aktif` | Opsional | **Kosong = aktif (dijual).** Isi `tidak` untuk barang yang disembunyikan dari kasir. | `ya` |

Catatan satuan: **stok dan harga selalu mengikuti kolom `satuan`.** Kabel yang dijual per meter tetapi dibeli per roll: `satuan` = `meter`, `stok` dalam meter (3 roll = `300`), `satuan_jual` = `roll:100`.

## 2. Pelanggan (`pelanggan.csv`)

Wajib hanya **nama**.

| Kolom | Wajib? | Artinya dan cara mengisi | Contoh |
| --- | --- | --- | --- |
| `nama` | **Wajib** | Nama pelanggan atau perusahaan. Tidak boleh ada dua baris bernama sama. Bila nama sudah ada di aplikasi, datanya tidak diubah; hanya bon awalnya yang ditambahkan. | `Pak Budi Teknik` |
| `telepon` | Opsional | Angka, spasi, `+`, `-`, atau kurung (5 sampai 30 karakter). | `0812-3456-7890` |
| `alamat` | Opsional | Maksimal 255 karakter. | `Jl. Merdeka 12 Cilacap` |
| `grup_harga` | Opsional | `umum`, `teknisi`, atau `kontraktor`. **Kosong = umum.** Diskon tiap grup diatur Pemilik di Pengaturan. | `teknisi` |
| `batas_bon` | Opsional | Batas total bon pelanggan, rupiah bulat. **Kosong = tanpa batas.** | `5000000` |
| `bon_awal` | Opsional | Bon (piutang) yang **sudah ada dari buku lama**, rupiah bulat. Kosong atau `0` = tidak ada bon awal. Lihat penjelasan di bawah. | `1500000` |
| `tanggal_bon` | Opsional | Tanggal bon itu terjadi. Kosong = hari impor. Tidak boleh di masa depan. | `15/11/2026` |
| `jatuh_tempo` | Opsional | Batas bayar. **Kosong = tanggal bon + tempo bon di Pengaturan** (awalnya 30 hari). | `15/12/2026` |

## 3. Supplier (`supplier.csv`)

Wajib hanya **nama**.

| Kolom | Wajib? | Artinya dan cara mengisi | Contoh |
| --- | --- | --- | --- |
| `nama` | **Wajib** | Nama supplier. Tidak boleh dobel. | `PT Kabel Nusantara` |
| `telepon` | Opsional | Sama seperti pelanggan. | `021-5551234` |
| `alamat` | Opsional | Maksimal 255 karakter. | `Jakarta Barat` |
| `hutang_awal` | Opsional | Hutang toko ke supplier yang **sudah ada dari buku lama**, rupiah bulat. Kosong atau `0` = tidak ada. | `12500000` |
| `tanggal_hutang` | Opsional | Tanggal hutang itu terjadi. Kosong = hari impor. | `20/11/2026` |
| `jatuh_tempo` | Opsional | Batas bayar. Kosong = tanggal hutang + tempo di Pengaturan (awalnya 30 hari). | `20/01/2027` |

## Apa yang terjadi dengan bon awal dan hutang awal?

- Masing-masing menjadi **satu faktur terbuka** bertanda "saldo awal" (nomor `SAB-...` untuk bon pelanggan, `SAH-...` untuk hutang supplier). Kalau seorang pelanggan punya beberapa bon lama, jumlahkan dulu menjadi satu baris (atau pakai tanggal/jatuh tempo bon tertua).
- Saldo itu **dibayar seperti bon/hutang biasa**: Pelanggan atau Supplier > pilih nama > Bayar. Pembayaran dialokasikan ke faktur tertua (bon) atau jatuh tempo terdekat (hutang).
- **Tidak mengubah laporan penjualan dan laba**, tidak menambah stok, dan **tidak mengubah kas** saat dimasukkan. Uang baru tercatat di kas ketika pelanggan benar-benar membayar atau toko benar-benar membayar supplier.
- Saldo awal tampil di laporan Hutang-Piutang dan menghitung batas bon pelanggan.
- **Jangan mengimpor dua kali** untuk orang yang sama: aplikasi menolak dengan pesan "sudah punya saldo awal" supaya saldo tidak menggandakan.
- Saldo awal bukan penjualan, jadi tidak bisa di-void. Salah ketik setelah tersimpan dikoreksi oleh Pemilik di Pelanggan/Supplier > klik nama > "Koreksi saldo awal" (ubah nominal/jatuh tempo atau batalkan), wajib alasan dan PIN Pemilik, dan HANYA selama belum ada pembayaran pada faktur itu. Sudah ada pembayaran = ditolak; catat selisihnya sebagai transaksi biasa.

## Daftar periksa sebelum impor

- [ ] Baris contoh sudah dihapus.
- [ ] Angka uang polos (tanpa titik, koma, atau "Rp").
- [ ] Barcode berformat Text, tidak berubah jadi `8,9E+12`.
- [ ] Tanggal berbentuk `31/12/2026`.
- [ ] Tidak ada nama/kode/barcode kembar.
- [ ] Disimpan sebagai **CSV UTF-8**.
