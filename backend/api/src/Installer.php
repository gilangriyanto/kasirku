<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Instalasi sekali pakai untuk hosting tanpa SSH (dipanggil dari install/index.php).
 * Urutan: periksa input -> sambung database -> pastikan database KOSONG -> jalankan semua migrasi -> buat Pemilik pertama
 * + PIN + nama toko -> tulis config.php di folder data (di luar web) -> tulis install.lock (terkunci permanen).
 * Bila ada langkah gagal setelah migrasi mulai, semua tabel yang baru dibuat dihapus lagi (aman, karena database
 * dipastikan kosong di awal) sehingga pemasangan bisa diulang.
 */
final class Installer
{
    public const LOCK = 'install.lock';

    public static function isLocked(string $dataDir): bool
    {
        return is_file(rtrim($dataDir, '/\\') . '/' . self::LOCK);
    }

    /**
     * @param array<string,mixed> $in db_host, db_port, db_name, db_user, db_pass, store_name, owner_name, owner_username, owner_password, owner_pin
     * @return array{owner:string,tables:int,migrations:list<string>,data_dir:string,mysql:string}
     * @throws DomainError pesan yang aman ditampilkan ke pengguna
     */
    public static function run(array $in, string $dataDir, string $migrationsDir, ?string $docRoot = null): array
    {
        $dataDir = rtrim(str_replace('\\', '/', $dataDir), '/');
        if (self::isLocked($dataDir)) {
            throw new DomainError('Instalasi sudah pernah dilakukan dan dikunci. Halaman ini tidak bisa dipakai lagi.');
        }

        // ---- input ----
        $str = static fn(string $k): string => trim((string) ($in[$k] ?? ''));
        $host = $str('db_host') ?: 'localhost';
        $port = (int) ($str('db_port') ?: 3306);
        $dbName = $str('db_name');
        $dbUser = $str('db_user');
        $dbPass = (string) ($in['db_pass'] ?? '');
        $store = $str('store_name');
        $ownerName = $str('owner_name');
        $username = $str('owner_username');
        $password = (string) ($in['owner_password'] ?? '');
        $pin = $str('owner_pin');
        if ($dbName === '' || $dbUser === '') {
            throw new DomainError('Isi nama database dan user database (dari cPanel > MySQL Databases).');
        }
        if (!preg_match('/^[A-Za-z0-9_.\-$]{1,64}$/', $dbName) || $port < 1 || $port > 65535) {
            throw new DomainError('Nama database atau port tidak valid.');
        }
        if ($store === '' || mb_strlen($store) > 100) {
            throw new DomainError('Nama toko wajib diisi (maksimal 100 karakter).');
        }
        if (mb_strlen($ownerName) < 2 || mb_strlen($ownerName) > 100) {
            throw new DomainError('Nama Pemilik 2 sampai 100 karakter.');
        }
        if (!preg_match('/^[A-Za-z0-9._-]{3,50}$/', $username)) {
            throw new DomainError('Username Pemilik 3 sampai 50 karakter: huruf, angka, titik, minus, atau underscore.');
        }
        Auth::assertStrong($password);
        if ($password !== (string) ($in['owner_password2'] ?? $password)) {
            throw new DomainError('Pengulangan password tidak sama. Ketik ulang dengan teliti.');
        }
        if (strtolower($password) === strtolower($username)) {
            throw new DomainError('Password tidak boleh sama dengan username.');
        }
        PinService::assertValid($pin);

        // ---- folder data (di luar folder web) ----
        $real = self::ensureDir($dataDir);
        if ($docRoot !== null && $docRoot !== '') {
            $rootReal = realpath($docRoot);
            if ($rootReal !== false && str_starts_with(strtolower(str_replace('\\', '/', $real) . '/'), strtolower(str_replace('\\', '/', $rootReal) . '/'))) {
                throw new DomainError('Folder data (' . $dataDir . ') berada DI DALAM folder web sehingga rahasia bisa terbaca orang lain. Buat folder di luar public_html (mis. /home/USER/kasirku_data).');
            }
        }
        $lockFh = fopen($dataDir . '/.install-running', 'c');
        if ($lockFh === false || !flock($lockFh, LOCK_EX | LOCK_NB)) {
            throw new DomainError('Instalasi lain sedang berjalan. Tunggu sebentar lalu muat ulang halaman.');
        }

        $pdo = null;
        $touched = false;
        try {
            if (self::isLocked($dataDir)) {
                throw new DomainError('Instalasi sudah pernah dilakukan dan dikunci.');
            }
            try {
                $pdo = new \PDO(
                    sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $host, $port, $dbName),
                    $dbUser,
                    $dbPass,
                    [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION, \PDO::ATTR_EMULATE_PREPARES => false, \PDO::MYSQL_ATTR_USE_BUFFERED_QUERY => true]
                );
            } catch (\PDOException $e) {
                throw new DomainError('Tidak bisa terhubung ke database. Periksa host, nama database, user, dan password (cPanel > MySQL Databases; pastikan user sudah ditambahkan ke database dengan semua hak akses). Pesan server: ' . mb_substr($e->getMessage(), 0, 200));
            }
            $version = (string) $pdo->query('SELECT VERSION()')->fetchColumn();
            self::assertVersion($version);
            $existing = (int) $pdo->query('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()')->fetchColumn();
            if ($existing > 0) {
                throw new DomainError("Database \"$dbName\" TIDAK kosong (berisi $existing tabel). Demi keamanan data, instalasi hanya mau jalan di database kosong. Buat database baru, atau kosongkan lewat phpMyAdmin (pilih semua tabel > Drop).");
            }

            $touched = true;
            $applied = Migrator::run($pdo, $migrationsDir);
            Db::connect(['host' => $host, 'port' => $port, 'name' => $dbName, 'user' => $dbUser, 'pass' => $dbPass]);
            $now = Db::now();
            $ownerId = Db::tx(function () use ($ownerName, $username, $password, $pin, $store, $now, $version, $applied) {
                $id = Db::insert(
                    "INSERT INTO users (name, username, password_hash, pin_hash, role, active, must_change_password, created_at, updated_at) VALUES (?,?,?,?, 'owner', 1, 0, ?, ?)",
                    [$ownerName, $username, password_hash($password, PASSWORD_DEFAULT), password_hash($pin, PASSWORD_DEFAULT), $now, $now]
                );
                Db::run("INSERT INTO settings (k, v) VALUES ('store_name', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [$store]);
                Audit::log(['id' => $id, 'name' => $ownerName, 'role' => 'owner'], 'install', 'system', '', null, ['mysql' => $version, 'migrations' => $applied]);
                return $id;
            });

            // ---- berkas di folder data ----
            DbBackup::prepareDir($dataDir . '/backups');
            self::guard($dataDir);
            $config = [
                'db' => ['host' => $host, 'port' => $port, 'name' => $dbName, 'user' => $dbUser, 'pass' => $dbPass],
                'debug' => false,
            ];
            $cfgPath = $dataDir . '/config.php';
            $php = "<?php\n// Dibuat oleh instalasi KasirKu pada " . Clock::stamp() . " WIB. RAHASIA: jangan dibagikan, jangan diunggah ke tempat umum.\nreturn " . var_export($config, true) . ";\n";
            if (file_put_contents($cfgPath, $php) === false) {
                throw new DomainError('config.php tidak bisa ditulis di ' . $dataDir . '. Periksa izin folder.');
            }
            @chmod($cfgPath, 0600);
            if (file_put_contents($dataDir . '/' . self::LOCK, "Instalasi selesai " . Clock::stamp() . " WIB. Jangan hapus berkas ini.\n") === false) {
                throw new DomainError('Tidak bisa menulis penanda kunci instalasi di ' . $dataDir . '.');
            }
            return ['owner' => $username, 'tables' => (int) $pdo->query('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()')->fetchColumn(), 'migrations' => $applied, 'data_dir' => $dataDir, 'mysql' => $version, 'owner_id' => $ownerId];
        } catch (\Throwable $e) {
            if ($touched && $pdo !== null) {
                self::dropAll($pdo);
            }
            @unlink($dataDir . '/config.php');
            if ($e instanceof DomainError) {
                throw $e;
            }
            error_log('[kasirku] instalasi gagal: ' . $e::class . ': ' . $e->getMessage());
            throw new DomainError('Instalasi gagal: ' . mb_substr($e->getMessage(), 0, 300) . ' (database dikembalikan kosong; Anda bisa mencoba lagi).', 0, $e);
        } finally {
            flock($lockFh, LOCK_UN);
            fclose($lockFh);
            @unlink($dataDir . '/.install-running');
        }
    }

    private static function assertVersion(string $v): void
    {
        $maria = stripos($v, 'mariadb') !== false;
        if (!preg_match('/(\d+)\.(\d+)\.(\d+)/', $v, $m)) {
            return;
        }
        $n = (int) $m[1] * 10000 + (int) $m[2] * 100 + (int) $m[3];
        if (($maria && $n < 100300) || (!$maria && $n < 50700)) {
            throw new DomainError('Versi database terlalu lama (' . $v . '). Dibutuhkan MySQL 5.7+ atau MariaDB 10.3+. Pilih versi lebih baru di hosting.');
        }
    }

    private static function ensureDir(string $dir): string
    {
        if (!is_dir($dir) && !@mkdir($dir, 0750, true) && !is_dir($dir)) {
            throw new DomainError('Folder data tidak bisa dibuat: ' . $dir . '. Buat folder itu lewat cPanel > File Manager (di luar public_html), lalu muat ulang halaman.');
        }
        if (!is_writable($dir)) {
            throw new DomainError('Folder data tidak bisa ditulisi: ' . $dir . '. Ubah izin folder menjadi 750 atau 755 lewat File Manager.');
        }
        return realpath($dir) ?: $dir;
    }

    /** Penjaga berlapis di folder data bila suatu saat folder itu terlanjur terbuka dari web. */
    private static function guard(string $dir): void
    {
        $ht = $dir . '/.htaccess';
        if (!is_file($ht)) {
            file_put_contents($ht, "# Folder data KasirKu: tidak boleh diakses dari web.\n<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n");
        }
        if (!is_file($dir . '/index.html')) {
            file_put_contents($dir . '/index.html', '');
        }
    }

    private static function dropAll(\PDO $pdo): void
    {
        try {
            $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
            foreach ($pdo->query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")->fetchAll(\PDO::FETCH_NUM) as [$t]) {
                $pdo->exec('DROP TABLE `' . str_replace('`', '``', (string) $t) . '`');
            }
            $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
        } catch (\Throwable $e) {
            error_log('[kasirku] pembersihan setelah instalasi gagal: ' . $e->getMessage());
        }
    }
}
