<?php
// Menjalankan migrasi database:  php backend/tools/migrate.php [--status] [--baseline]
//   --status    hanya tampilkan status
//   --baseline  database lama (dibuat dari schema.sql sebelum ada migrasi): tandai 001 sudah jalan tanpa menjalankannya
// Selalu BACKUP database dulu. Aman dijalankan berulang.
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit("Jalankan lewat command line.\n");
}
require __DIR__ . '/../api/bootstrap.php';
$cfg = kasirku_load_config()['db'];
$pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $cfg['host'], (int) ($cfg['port'] ?? 3306), $cfg['name']), $cfg['user'], $cfg['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$dir = __DIR__ . '/../database/migrations';
try {
    if (in_array('--status', $argv, true)) {
        foreach (Kasirku\Migrator::status($pdo, $dir) as $r) {
            echo "{$r['version']} {$r['name']}: {$r['state']}" . ($r['applied_at'] ? " ({$r['applied_at']})" : '') . "\n";
        }
        exit(0);
    }
    $done = Kasirku\Migrator::run($pdo, $dir, in_array('--baseline', $argv, true));
    echo $done ? 'Dijalankan: ' . implode(', ', $done) . "\n" : "Tidak ada migrasi baru.\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'GAGAL: ' . $e->getMessage() . "\n");
    exit(1);
}