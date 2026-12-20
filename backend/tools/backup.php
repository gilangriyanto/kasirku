<?php
// Membuat cadangan database sekarang (tanpa mysqldump, murni PHP):
//   php backup.php [--tag=harian] [--keep=14]
// Hasil: berkas .sql di <folder data>/backups (atau backup_dir di config.php), di LUAR public_html.
// --tag=harian --keep=14 : cadangan harian; setelah dibuat, cadangan harian yang lebih lama dari 14 terbaru dihapus (rotasi).
// Untuk cron cPanel, contoh perintah ada di docs/DEPLOY.md.
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
$boot = is_file(__DIR__ . '/../api/bootstrap.php') ? __DIR__ . '/../api/bootstrap.php' : __DIR__ . '/../bootstrap.php';
require $boot;
$tag = 'manual';
$keep = 14;
foreach (array_slice($argv, 1) as $a) {
    if (preg_match('/^--tag=([a-z0-9-]{1,20})$/', $a, $m)) {
        $tag = $m[1];
    } elseif (preg_match('/^--keep=(\d{1,3})$/', $a, $m)) {
        $keep = max(1, (int) $m[1]);
    } else {
        fwrite(STDERR, "Opsi tidak dikenal: $a\n");
        exit(2);
    }
}
$t0 = microtime(true);
try {
    $config = kasirku_load_config();
    $c = $config['db'];
    $pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $c['host'], (int) ($c['port'] ?? 3306), $c['name']), $c['user'], $c['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $dir = Kasirku\DbBackup::dirFromConfig($config);
    $b = Kasirku\DbBackup::create($pdo, $dir, $tag);
    echo date('Y-m-d H:i:s') . " Cadangan dibuat: {$b['file']} ({$b['bytes']} byte, {$b['tables']} tabel, {$b['rows']} baris, " . round(microtime(true) - $t0, 1) . ' dtk, memori puncak ' . round(memory_get_peak_usage(true) / 1048576, 1) . " MB)\n";
    $removed = Kasirku\DbBackup::rotate($dir, $keep, 10);
    if ($removed) {
        echo 'Rotasi: ' . count($removed) . " cadangan lama dihapus.\n";
    }
} catch (Throwable $e) {
    fwrite(STDERR, date('Y-m-d H:i:s') . ' GAGAL: ' . $e->getMessage() . "\n");
    exit(1);
}