<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Cadangan database lewat PHP murni (tanpa exec/mysqldump yang sering dimatikan di shared hosting).
 * - Konsisten: satu snapshot InnoDB (START TRANSACTION WITH CONSISTENT SNAPSHOT).
 * - Terverifikasi: jumlah baris yang ditulis per tabel harus sama dengan COUNT(*) di snapshot yang sama,
 *   dan berkas diakhiri penanda selesai. Bila ada yang tidak cocok, berkas dihapus dan error dilempar.
 * - Aman dari web: folder diutamakan di luar folder web (config 'backup_dir'; bawaan: <folder data>/backups, lihat kasirku_data_dir()),
 *   berisi .htaccess "tolak semua" + index.html kosong, nama berkas memuat bagian acak, izin berkas 0600.
 * Cara memulihkan: tools/restore.php atau impor berkas .sql lewat phpMyAdmin (lihat docs/DEPLOY.md).
 */
final class DbBackup
{
    private const CHUNK = 1000;
    public const END_MARK = '-- KASIRKU-BACKUP-SELESAI';

    public static function defaultDir(): string
    {
        return \kasirku_data_dir() . '/backups';
    }

    public static function dirFromConfig(array $cfg): string
    {
        $d = (string) ($cfg['backup_dir'] ?? '');
        return $d !== '' ? rtrim(str_replace('\\', '/', $d), '/') : self::defaultDir();
    }

    /** Buat folder cadangan (bila belum ada) beserta penjaganya. */
    public static function prepareDir(string $dir): void
    {
        if (!is_dir($dir) && !@mkdir($dir, 0750, true) && !is_dir($dir)) {
            throw new \RuntimeException('Folder cadangan tidak bisa dibuat: ' . $dir . '. Periksa izin folder atau isi backup_dir di config.php.');
        }
        if (!is_writable($dir)) {
            throw new \RuntimeException('Folder cadangan tidak bisa ditulisi: ' . $dir);
        }
        $ht = $dir . '/.htaccess';
        if (!is_file($ht)) {
            file_put_contents($ht, "# Cadangan database: tidak boleh diakses dari web.\n<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n");
        }
        if (!is_file($dir . '/index.html')) {
            file_put_contents($dir . '/index.html', '');
        }
    }

    /** Daftar cadangan yang ada (terbaru dulu): nama, ukuran, waktu. */
    public static function list(string $dir): array
    {
        $out = [];
        foreach (glob($dir . '/kasirku-*.sql') ?: [] as $f) {
            $out[] = ['file' => basename($f), 'bytes' => (int) filesize($f), 'at' => date('Y-m-d H:i:s', (int) filemtime($f))];
        }
        usort($out, fn($a, $b) => strcmp($b['file'], $a['file']));
        return $out;
    }

    /**
     * @return array{file:string,path:string,bytes:int,tables:int,rows:int}
     * @throws \RuntimeException bila gagal (berkas parsial dihapus)
     */
    public static function create(\PDO $pdo, string $dir, string $tag = 'manual', ?float $maxSeconds = null): array
    {
        $started = microtime(true);
        self::prepareDir($dir);
        $dbName = (string) $pdo->query('SELECT DATABASE()')->fetchColumn();
        $file = sprintf('kasirku-%s-%s-%s.sql', date('Ymd-His'), preg_replace('/[^a-z0-9]/', '', strtolower($tag)) ?: 'manual', bin2hex(random_bytes(8)));
        $path = $dir . '/' . $file;
        $fh = @fopen($path, 'wb');
        if ($fh === false) {
            throw new \RuntimeException('Berkas cadangan tidak bisa dibuat di ' . $dir);
        }
        @chmod($path, 0600);
        if ($maxSeconds === null) {
            @set_time_limit(0);
        }
        $buffered = $pdo->getAttribute(\PDO::MYSQL_ATTR_USE_BUFFERED_QUERY);
        $tables = 0;
        $rows = 0;
        try {
            $w = function (string $s) use ($fh, $path): void {
                if (fwrite($fh, $s) === false) {
                    throw new \RuntimeException('Gagal menulis cadangan (disk penuh?): ' . basename($path));
                }
            };
            $w("-- KasirKu cadangan database `$dbName` — dibuat " . Clock::stamp() . " WIB\n-- Pulihkan lewat phpMyAdmin > Import (pada database kosong).\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\nSET SQL_MODE='NO_AUTO_VALUE_ON_ZERO';\n\n");
            $pdo->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT');
            $list = $pdo->query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")->fetchAll(\PDO::FETCH_NUM);
            foreach ($list as [$table]) {
                if ($maxSeconds !== null && microtime(true) - $started > $maxSeconds) {
                    throw new BackupTooSlow('Pencadangan melewati batas waktu ' . (int) $maxSeconds . ' detik.');
                }
                $q = '`' . str_replace('`', '``', (string) $table) . '`';
                $create = $pdo->query("SHOW CREATE TABLE $q")->fetch(\PDO::FETCH_NUM)[1];
                $w("DROP TABLE IF EXISTS $q;\n$create;\n\n");
                // kolom biner ditulis heksadesimal supaya aman
                $bin = [];
                $cols = [];
                foreach ($pdo->query("SHOW COLUMNS FROM $q")->fetchAll(\PDO::FETCH_ASSOC) as $c) {
                    $cols[] = '`' . str_replace('`', '``', $c['Field']) . '`';
                    $bin[] = (bool) preg_match('/(blob|binary|bit)/i', (string) $c['Type']);
                }
                $expected = (int) $pdo->query("SELECT COUNT(*) FROM $q")->fetchColumn();
                $written = 0;
                $pdo->setAttribute(\PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, false);
                $st = $pdo->query("SELECT * FROM $q");
                $batch = [];
                $flush = function () use (&$batch, $w, $q, $cols): void {
                    if ($batch) {
                        $w("INSERT INTO $q (" . implode(',', $cols) . ") VALUES\n" . implode(",\n", $batch) . ";\n");
                        $batch = [];
                    }
                };
                while (($r = $st->fetch(\PDO::FETCH_NUM)) !== false) {
                    $vals = [];
                    foreach ($r as $i => $v) {
                        $vals[] = $v === null ? 'NULL' : ($bin[$i] ? '0x' . bin2hex((string) $v) : $pdo->quote((string) $v));
                    }
                    $batch[] = '(' . implode(',', $vals) . ')';
                    $written++;
                    if (count($batch) >= self::CHUNK) {
                        $flush();
                        if ($maxSeconds !== null && microtime(true) - $started > $maxSeconds) {
                            throw new BackupTooSlow('Pencadangan melewati batas waktu ' . (int) $maxSeconds . ' detik.');
                        }
                    }
                }
                $st->closeCursor();
                $pdo->setAttribute(\PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, $buffered);
                $flush();
                $w("\n");
                if ($written !== $expected) {
                    throw new \RuntimeException("Cadangan tabel $table tidak lengkap ($written dari $expected baris).");
                }
                $tables++;
                $rows += $written;
            }
            $pdo->exec('COMMIT');
            $w("SET FOREIGN_KEY_CHECKS=1;\n" . self::END_MARK . " tabel=$tables baris=$rows\n");
            fflush($fh);
            fclose($fh);
            $fh = null;
            clearstatcache(true, $path);
            $bytes = (int) filesize($path);
            self::verify($path, $tables, $rows);
            return ['file' => $file, 'path' => $path, 'bytes' => $bytes, 'tables' => $tables, 'rows' => $rows];
        } catch (\Throwable $e) {
            $pdo->setAttribute(\PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, $buffered);
            try {
                if ($pdo->inTransaction()) {
                    $pdo->exec('ROLLBACK');
                }
            } catch (\Throwable) {
            }
            if (is_resource($fh)) {
                fclose($fh);
            }
            @unlink($path);
            throw $e instanceof \RuntimeException ? $e : new \RuntimeException('Cadangan database gagal: ' . $e->getMessage(), 0, $e);
        }
    }

    /** Nama berkas cadangan yang sah (mencegah path traversal pada unduhan). */
    public static function isValidName(string $file): bool
    {
        return (bool) preg_match('/^kasirku-\d{8}-\d{6}-[a-z0-9]{1,20}-[0-9a-f]{16}\.sql$/', $file);
    }

    /**
     * Hapus cadangan lama (rotasi). Cadangan harian disimpan $keepDaily terbaru; jenis lain ($keepOther terbaru per jenis).
     * @return list<string> berkas yang dihapus
     */
    public static function rotate(string $dir, int $keepDaily = 14, int $keepOther = 10): array
    {
        $groups = [];
        foreach (self::list($dir) as $b) { // terbaru dulu
            $tag = preg_match('/^kasirku-\d{8}-\d{6}-([a-z0-9]+)-/', $b['file'], $m) ? $m[1] : 'lain';
            $groups[$tag][] = $b['file'];
        }
        $removed = [];
        foreach ($groups as $tag => $files) {
            $keep = $tag === 'harian' ? $keepDaily : $keepOther;
            foreach (array_slice($files, max(0, $keep)) as $f) {
                if (@unlink($dir . '/' . $f)) {
                    $removed[] = $f;
                }
            }
        }
        return $removed;
    }

    /**
     * Periksa berkas cadangan utuh (penanda akhir ada) tanpa mengimpornya.
     * @return array{tables:int,rows:int}
     */
    public static function inspect(string $path): array
    {
        if (!is_file($path)) {
            throw new \RuntimeException('Berkas cadangan tidak ditemukan: ' . $path);
        }
        $size = (int) filesize($path);
        $fh = fopen($path, 'rb');
        fseek($fh, max(0, $size - 400));
        $tail = (string) stream_get_contents($fh);
        fclose($fh);
        if (!preg_match('/' . preg_quote(self::END_MARK, '/') . ' tabel=(\d+) baris=(\d+)/', $tail, $m)) {
            throw new \RuntimeException('Berkas ini bukan cadangan KasirKu yang utuh (penanda akhir tidak ada). Mungkin unduhannya terpotong; pakai cadangan lain.');
        }
        return ['tables' => (int) $m[1], 'rows' => (int) $m[2]];
    }

    /** Baca ujung berkas: harus ada penanda selesai dengan jumlah yang sama. */
    public static function verify(string $path, int $tables, int $rows): void
    {
        $size = (int) filesize($path);
        if ($size < 100) {
            throw new \RuntimeException('Berkas cadangan kosong atau terlalu kecil.');
        }
        $fh = fopen($path, 'rb');
        fseek($fh, max(0, $size - 300));
        $tail = (string) stream_get_contents($fh);
        fclose($fh);
        if (!str_contains($tail, self::END_MARK . " tabel=$tables baris=$rows")) {
            throw new \RuntimeException('Verifikasi cadangan gagal: penanda akhir berkas tidak ditemukan.');
        }
    }
}

/** Pencadangan lewat web terlalu lama untuk batas waktu hosting (gunakan cron). */
final class BackupTooSlow extends \RuntimeException
{
}
