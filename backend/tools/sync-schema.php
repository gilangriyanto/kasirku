<?php
// Memperbarui blok "schema_migrations" di akhir backend/database/schema.sql supaya instalasi baru (impor schema.sql)
// langsung tercatat sebagai sudah memakai semua migrasi yang ada.
// Jalankan setiap kali menambah migrasi baru:  php backend/tools/sync-schema.php   (tes memeriksa bahwa ini sudah dijalankan)
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit("Jalankan lewat command line.\n");
}
require __DIR__ . '/../api/bootstrap.php';

$schema = __DIR__ . '/../database/schema.sql';
$sql = (string) file_get_contents($schema);
$block = Kasirku\Migrator::schemaBlock(__DIR__ . '/../database/migrations');
$begin = '-- BEGIN schema_migrations (dibuat oleh tools/sync-schema.php; jangan diedit manual)';
$end = '-- END schema_migrations';
$re = '/' . preg_quote($begin, '/') . '.*?' . preg_quote($end, '/') . '\r?\n?/s';
$new = $begin . "\n" . $block . $end . "\n";
$sql = preg_match($re, $sql) ? preg_replace_callback($re, fn() => $new, $sql) : rtrim($sql) . "\n\n" . $new;
file_put_contents($schema, $sql);
echo "schema.sql diperbarui.\n";
