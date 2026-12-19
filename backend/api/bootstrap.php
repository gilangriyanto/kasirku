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

/** Cari config.php: utamakan yang di luar folder web (lebih aman), lalu di folder api. */
function kasirku_load_config(): array
{
    $candidates = [
        getenv('KASIRKU_CONFIG') ?: '',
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
    throw new RuntimeException('config.php tidak ditemukan. Salin config.example.php menjadi config.php lalu isi.');
}
