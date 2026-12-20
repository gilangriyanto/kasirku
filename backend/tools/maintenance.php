<?php
// Pembersihan manual / cron:  php backend/tools/maintenance.php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit("Jalankan lewat command line.\n");
}
$boot = is_file(__DIR__ . '/../api/bootstrap.php') ? __DIR__ . '/../api/bootstrap.php' : __DIR__ . '/../bootstrap.php';
require $boot;
$cfg = kasirku_load_config();
Kasirku\Db::connect($cfg['db']);
foreach (Kasirku\Maintenance::run() as $table => $n) {
    echo "$table: $n baris dihapus\n";
}
