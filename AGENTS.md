# KasirKu — panduan pengembangan

Sistem kasir web untuk toko listrik (klien nyata, bukan demo). Proyek ini **tidak lagi dikelola Lovable**; semua pengembangan dilakukan langsung di repo ini.

## Target deploy: shared hosting (cPanel)

- Hosting hanya menjalankan PHP + MySQL. **Tidak ada server Node** di produksi.
- Frontend harus dibangun sebagai **SPA statis** (HTML/JS/CSS) dan diunggah ke `public_html`.
- Backend adalah API PHP di `backend/api` (lihat `backend/README.md`), database MySQL/MariaDB.
- Jangan menambah dependensi yang butuh proses server panjang (Node, WebSocket, queue worker) atau Composer.

## Struktur

- `backend/api/src` — semua logika bisnis di sisi server (satu kelas per file, namespace `Kasirku`).
- `backend/database/schema.sql` — skema; perubahan berikutnya lewat `backend/database/migrations/NNN_*.sql`.
- `backend/tests/run.php` — tes aturan bisnis (MySQL khusus tes).
- `src/` — frontend React/TanStack. **Status: masih prototipe demo** (data di localStorage lewat `src/lib/demo.ts` dan `src/lib/operations.ts`). Sedang dimigrasikan agar memanggil API; logika di dua file itu dianggap legacy dan tidak boleh dipakai di produksi.

## Aturan backend (wajib)

- Uang = integer rupiah. Kuantitas = `DECIMAL(12,3)`, dihitung sebagai integer "milli" lewat `Num`. Dilarang memakai float untuk uang/stok.
- Setiap operasi yang mengubah stok, kas, atau hutang berjalan dalam satu `Db::tx()`; baris produk dikunci dengan `Db::lockProducts()`.
- Hak akses dicek di server lewat `Permissions::require()` di dalam service. Menyembunyikan tombol di UI bukan keamanan.
- Snapshot nama, kode, harga, dan HPP ke `sale_items` saat transaksi; struk/retur/laba tidak boleh berubah saat katalog berubah.
- Buku kas (`cash_entries`) append-only: koreksi dengan entri pembalik, bukan UPDATE/DELETE. Catatan otomatis (`is_system=1`) tidak bisa dikoreksi manual.
- Saldo bon/hutang dihitung dari faktur terbuka; jangan menyimpan saldo sebagai kolom terpisah.
- Produk tidak pernah dihapus, hanya dinonaktifkan (`active=0`).
- Setiap perubahan penting dicatat ke `audit_log`.
- Zona waktu aplikasi `Asia/Jakarta`; nomor faktur dibuat server lewat `Counter` (`INV-YYYYMMDD-0001`).
- Password di-hash (`password_hash`), sesi memakai token acak di cookie httpOnly (hash-nya saja disimpan), mutasi wajib header CSRF. Jangan pernah menyimpan atau menampilkan password/kredensial di repo, log, atau UI.
- `config.php` berisi rahasia dan tidak boleh di-commit.
- Setiap aturan bisnis baru harus ditambah tesnya di `backend/tests/run.php`.

## Aturan frontend

- Gunakan variabel warna semantik dari `src/styles.css`; sistem visual navy–hijau harus konsisten di semua halaman.
- Frontend tidak boleh menghitung total/stok/saldo sebagai sumber kebenaran: tampilkan hasil dari API. Hitungan di klien hanya untuk pratinjau.
- Gerbang halaman dan kontrol per role hanya untuk kenyamanan; server tetap yang memutuskan.
- Route file memegang metadata URL dan navigasi TanStack; UI fitur ada di `src/features`.
