<?php
// Pembersihan manual / cron:  php backend/tools/maintenance.php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit("Jalankan lewat command line.\n");
}
require __DIR__ . '/../api/bootstrap.php';
$cfg = kasirku_load_config();
Kasirku\Db::connect($cfg['db']);
foreach (Kasirku\Maintenance::run() as $table => $n) {
    echo "$table: $n baris dihapus\n";
}
