<?php
// Membuat cadangan database sekarang:  php backend/tools/backup.php
// Hasil: berkas .sql di folder backup_dir (config.php) atau di sebelah folder backend (kasirku-backups). Bisa dipasang di cron cPanel.
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit("Jalankan lewat command line.\n");
}
require __DIR__ . '/../api/bootstrap.php';
$config = kasirku_load_config();
$c = $config['db'];
try {
    $pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $c['host'], (int) ($c['port'] ?? 3306), $c['name']), $c['user'], $c['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $b = Kasirku\DbBackup::create($pdo, Kasirku\DbBackup::dirFromConfig($config), 'manual');
    echo "Cadangan dibuat: {$b['path']} ({$b['bytes']} byte, {$b['tables']} tabel, {$b['rows']} baris)\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'GAGAL: ' . $e->getMessage() . "\n");
    exit(1);
}
