<?php
// Menjalankan migrasi database:  php backend/tools/migrate.php [--status] [--baseline] [--no-backup]
//   --status     hanya tampilkan status
//   --baseline   database lama (dibuat dari schema.sql sebelum ada migrasi): tandai 001 sudah jalan tanpa menjalankannya
//   --no-backup  jangan buat cadangan otomatis (TIDAK disarankan)
// Sebelum menjalankan migrasi yang tertunda, cadangan database dibuat otomatis (lewat PHP) ke folder backup_dir;
// bila cadangan gagal, migrasi tidak dijalankan. Cocok juga untuk cron cPanel (opsi D di docs/MIGRASI.md).
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit("Jalankan lewat command line.\n");
}
$boot = is_file(__DIR__ . '/../api/bootstrap.php') ? __DIR__ . '/../api/bootstrap.php' : __DIR__ . '/../bootstrap.php';
require $boot;
$config = kasirku_load_config();
$cfg = $config['db'];
$pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $cfg['host'], (int) ($cfg['port'] ?? 3306), $cfg['name']), $cfg['user'], $cfg['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$dir = kasirku_migrations_dir();
try {
    if (in_array('--status', $argv, true)) {
        foreach (Kasirku\Migrator::status($pdo, $dir) as $r) {
            echo "{$r['version']} {$r['name']}: {$r['state']}" . ($r['applied_at'] ? " ({$r['applied_at']})" : '') . "\n";
        }
        exit(0);
    }
    $pending = array_filter(Kasirku\Migrator::status($pdo, $dir), fn($r) => $r['state'] === 'pending');
    if ($pending && !in_array('--no-backup', $argv, true)) {
        $hasData = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'users'")->fetchColumn() > 0;
        if ($hasData) {
            $b = Kasirku\DbBackup::create($pdo, Kasirku\DbBackup::dirFromConfig($config), 'sebelum-migrasi');
            echo "Cadangan dibuat: {$b['file']} ({$b['bytes']} byte, {$b['tables']} tabel, {$b['rows']} baris) di " . dirname($b['path']) . "\n";
        }
    }
    $done = Kasirku\Migrator::run($pdo, $dir, in_array('--baseline', $argv, true));
    echo $done ? 'Dijalankan: ' . implode(', ', $done) . "\n" : "Tidak ada migrasi baru.\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'GAGAL: ' . $e->getMessage() . "\n");
    exit(1);
}
