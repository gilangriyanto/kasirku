<?php
// Memulihkan database dari berkas cadangan KasirKu (.sql), murni PHP:
//   php restore.php <nama-atau-path-berkas.sql> --yes
// Berkas yang hanya berupa nama dicari di folder cadangan. Tanpa --yes, hanya memeriksa berkas dan menampilkan rencananya.
// SEMUA tabel di database saat ini DIGANTI oleh isi cadangan. Sebelum menimpa, dibuat cadangan pengaman ("sebelum-restore").
// Setelah selesai, jumlah tabel dan baris dibandingkan dengan yang tercatat di cadangan.
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
$boot = is_file(__DIR__ . '/../api/bootstrap.php') ? __DIR__ . '/../api/bootstrap.php' : __DIR__ . '/../bootstrap.php';
require $boot;
$args = array_slice($argv, 1);
$yes = in_array('--yes', $args, true);
$files = array_values(array_filter($args, fn($a) => !str_starts_with($a, '--')));
if (count($files) !== 1) {
    fwrite(STDERR, "Pemakaian: php restore.php <berkas.sql> [--yes]\n");
    exit(2);
}
$t0 = microtime(true);
try {
    $config = kasirku_load_config();
    $dir = Kasirku\DbBackup::dirFromConfig($config);
    $path = is_file($files[0]) ? $files[0] : $dir . '/' . basename($files[0]);
    $info = Kasirku\DbBackup::inspect($path);
    echo "Berkas: $path\nIsi cadangan: {$info['tables']} tabel, {$info['rows']} baris.\n";
    if (!$yes) {
        echo "Belum ada yang diubah. Ulangi dengan --yes untuk benar-benar memulihkan (semua data saat ini akan DIGANTI).\n";
        exit(0);
    }
    $c = $config['db'];
    $pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $c['host'], (int) ($c['port'] ?? 3306), $c['name']), $c['user'], $c['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $now = Kasirku\SqlImport::counts($pdo);
    if ($now['tables'] > 0) {
        $b = Kasirku\DbBackup::create($pdo, $dir, 'sebelum-restore');
        echo "Cadangan pengaman data saat ini: {$b['file']}\n";
    }
    $n = Kasirku\SqlImport::run($pdo, $path);
    $after = Kasirku\SqlImport::counts($pdo);
    echo "Dijalankan $n pernyataan SQL.\n";
    if ($after !== $info) {
        fwrite(STDERR, "PERINGATAN: hasil ({$after['tables']} tabel, {$after['rows']} baris) tidak sama dengan cadangan ({$info['tables']} tabel, {$info['rows']} baris). Jangan dipakai; hubungi pengembang.\n");
        exit(1);
    }
    echo "SELESAI dan terverifikasi: {$after['tables']} tabel, {$after['rows']} baris sama dengan cadangan ("
        . round(microtime(true) - $t0, 1) . ' dtk, memori puncak ' . round(memory_get_peak_usage(true) / 1048576, 1) . " MB).\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'GAGAL: ' . $e->getMessage() . "\n");
    exit(1);
}