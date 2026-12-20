<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Jakarta');

require_once __DIR__ . '/src/Errors.php';
require_once __DIR__ . '/src/Support.php';

// Satu kelas per file di src/, nama file = nama kelas.
spl_autoload_register(static function (string $class): void {
    if (strncmp($class, 'Kasirku\\', 8) !== 0) {
        return;
    }
    $file = __DIR__ . '/src/' . substr($class, 8) . '.php';
    if (is_file($file)) {
        require_once $file;
    }
});

/**
 * Folder data aplikasi DI LUAR folder web: config.php (rahasia), backups/, install.lock.
 * Ini SATU-SATUNYA tempat jalur itu ditentukan. Urutan:
 *   1. variabel lingkungan KASIRKU_DATA_DIR;
 *   2. berkas api/data-path.php (mengembalikan string jalur; dibuat manual bila perlu, mis. dua instalasi di satu akun);
 *   3. otomatis: sejajar dengan public_html (/home/USER/kasirku_data); bila tidak ada public_html di jalur,
 *      di sebelah folder web (induk dari folder yang berisi api/).
 */
function kasirku_data_dir(): string
{
    $env = getenv('KASIRKU_DATA_DIR');
    if (is_string($env) && $env !== '') {
        return rtrim(str_replace('\\', '/', $env), '/');
    }
    $file = __DIR__ . '/data-path.php';
    if (is_file($file)) {
        $p = require $file;
        if (is_string($p) && $p !== '') {
            return rtrim(str_replace('\\', '/', $p), '/');
        }
    }
    $parts = explode('/', str_replace('\\', '/', __DIR__));
    $i = array_search('public_html', $parts, true);
    if ($i !== false && $i > 0) {
        return implode('/', array_slice($parts, 0, $i)) . '/kasirku_data';
    }
    return str_replace('\\', '/', dirname(__DIR__, 2)) . '/kasirku_data';
}

/** Folder migrasi: api/migrations (paket hosting) atau backend/database/migrations (repo). */
function kasirku_migrations_dir(): string
{
    $pkg = __DIR__ . '/migrations';
    return is_dir($pkg) ? $pkg : dirname(__DIR__) . '/database/migrations';
}

/** Cari config.php: utamakan yang di folder data (di luar web), lalu di folder api (pengembangan). */
function kasirku_load_config(): array
{
    $candidates = [
        getenv('KASIRKU_CONFIG') ?: '',
        kasirku_data_dir() . '/config.php',
        dirname(__DIR__, 2) . '/kasirku-config.php',
        __DIR__ . '/config.php',
    ];
    foreach ($candidates as $path) {
        if ($path !== '' && is_file($path)) {
            $cfg = require $path;
            if (is_array($cfg)) {
                return $cfg;
            }
        }
    }
    throw new RuntimeException('config.php tidak ditemukan di ' . kasirku_data_dir() . '. Jalankan halaman instalasi (/install/) atau salin config.example.php.');
}
