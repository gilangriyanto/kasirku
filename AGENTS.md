# KasirKu — panduan pengembangan

Sistem kasir web untuk toko listrik (klien nyata, bukan demo). Proyek ini **tidak lagi dikelola Lovable**; semua pengembangan dilakukan langsung di repo ini.

## Target deploy: shared hosting (cPanel)

- Hosting hanya menjalankan PHP + MySQL. **Tidak ada server Node** di produksi.
- Frontend harus dibangun sebagai **SPA statis** (HTML/JS/CSS) dan diunggah ke `public_html`.
- Backend adalah API PHP di `backend/api` (lihat `backend/README.md`), database MySQL/MariaDB.
- Jangan menambah dependensi yang butuh proses server panjang (Node, WebSocket, queue worker) atau Composer.

## Struktur

- `backend/api/src` — semua logika bisnis di sisi server (satu kelas per file, namespace `Kasirku`).
- `backend/database/schema.sql` — snapshot skema penuh; **setiap perubahan skema = migrasi baru `backend/database/migrations/NNN_*.sql` DAN `schema.sql` diperbarui** (lihat `docs/MIGRASI.md`; ada tes yang membandingkan keduanya).
- `backend/tests/run.php` — tes aturan bisnis (MySQL khusus tes).
- `src/` — frontend React/TanStack. Semua halaman memanggil API (`src/lib/api.ts`). Kode demo lama (`demo.ts`, `operations.ts`, data localStorage) sudah dihapus di Langkah 3C; localStorage hanya untuk keranjang kasir. Build adalah SPA statis (Vite, 
pm run build -> dist/); 
pm run package membuat zip deploy cPanel di dist-paket/ (lihat docs/DEPLOY.md). Mode paket e2e: E2E_BASE_URL + ackend/tests/uji-paket.ps1.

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

## Aturan kerja (berlaku di setiap sesi dan langkah)

- **Tidak ada klaim "selesai" tanpa bukti.** Di akhir setiap langkah jalankan `php -l` untuk file PHP yang berubah, tes backend, `npm test`, `npm run lint`, dan `npm run build`, lalu laporkan hasilnya (jumlah lulus/gagal dan error). Kalau tidak bisa dijalankan, katakan terus terang.
- **Pemeriksaan wajib sebelum SETIAP push:** `tsc --noEmit`, `npm test`, `npm run lint` (0 error), `npm run build`, dan suite e2e PENUH (`npm run test:e2e`, bukan hanya file e2e halaman yang sedang dikerjakan, karena komponen tampilan dipakai bersama). Tes backend dan smoke dijalankan bila ada file backend yang berubah. Satu saja gagal = jangan push. Melewatkan ini (seperti commit `3eef679` yang ter-push dengan error lint) melanggar aturan push.
- **Kompatibilitas:** backend wajib jalan di PHP 8.1 dan MySQL 5.7 / MariaDB 10.3, walaupun laptop pengembangan memakai versi lebih baru. Jangan memakai fitur PHP 8.2+ atau fitur SQL yang tidak ada di versi itu.
- **Jangan menetapkan aturan bisnis atas inisiatif sendiri.** Aturan bisnis yang belum diputuskan pemilik proyek dibuat sebagai PENGATURAN yang bisa diubah Pemilik (nilai awal aman) dan dicatat di `docs/DECISIONS.md`. Kalau tidak bisa dijadikan pengaturan, catat sebagai USULAN dan tanyakan dulu.
- **Setiap aturan bisnis dan bug yang diperbaiki harus punya tes.**
- **Jangan menghapus fitur tanpa status.** Paritas fitur demo lama dicatat di `docs/PARITY.md` (semua sudah tersambung ke API dan dites).
- **Satu langkah = satu commit Git.** Progres, sisa pekerjaan, dan hal yang menunggu keputusan dicatat di `docs/PROGRESS.md`. Di awal sesi, baca file itu dulu.
- **Kebenaran data di atas fitur:** stok, kas, hutang/piutang, dan nomor faktur harus benar walaupun dua kasir bertransaksi bersamaan (transaksi DB + row lock) dan walaupun tombol bayar ditekan dua kali atau internet putus (idempotency key per transaksi).
- **Keamanan shared hosting:** kredensial dan konfigurasi tidak bisa diakses dari web, folder backend selain endpoint diblokir lewat `.htaccess`, HTTPS dipaksa, error PHP hanya ke log.
- **Teks antarmuka dan pesan error** dalam bahasa Indonesia yang jelas, dan memberi tahu kasir apa yang harus dilakukan.
- **Tes backend hanya boleh memakai database berakhiran `_test`.**
- **Lingkungan pengembangan:** Windows, XAMPP di `C:\xampp`, MySQL root tanpa password. Perintah yang ditulis untuk pemilik proyek harus bisa dijalankan di PowerShell.
- **Aturan push ke GitHub** (repo `https://github.com/gilangriyanto/kasirku.git`):
  - Semua pekerjaan di branch `produksi`. **Jangan push ke `main`** (main dicadangkan untuk versi demo Lovable).
  - **Push dilakukan otomatis oleh Claude** ke `origin/produksi` setelah setiap commit yang semua tesnya lulus (tes backend, dan build bila frontend/konfigurasi build berubah). Pemilik proyek tidak push manual. Kalau ada tes/build yang gagal, jangan push: laporkan saja.
  - Kalau push gagal karena autentikasi, BERHENTI dan tunjukkan pesan error persis. Jangan menaruh token di URL remote atau di file mana pun, dan jangan menyiasati login.
  - Manajer paket: **npm** (`package-lock.json` di-commit; jangan memakai bun).
  - Sebelum push pastikan tidak ada file rahasia (config berisi password database, `.env`, log, dump database). Contoh konfigurasi tanpa rahasia disediakan sebagai `backend/api/config.example.php`.
  - **Jangan pernah memakai `git push --force`** atau menulis ulang riwayat yang sudah dipush.
  - Di laporan akhir sebutkan commit apa saja yang sudah dipush.
