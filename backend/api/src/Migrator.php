<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Menjalankan berkas backend/database/migrations/NNN_nama.sql secara berurutan.
 * - Tabel schema_migrations mencatat yang sudah jalan (beserta checksum isi berkas).
 * - Aman dijalankan berulang: yang sudah tercatat dilewati; berkas yang sudah jalan lalu DIUBAH ditolak.
 * - GET_LOCK mencegah dua runner jalan bersamaan.
 * - DDL MySQL tidak bisa di-rollback: bila satu pernyataan gagal, runner berhenti dan melaporkan, migrasi itu
 *   TIDAK dicatat sebagai selesai (perbaiki lalu jalankan lagi; tulis migrasi supaya aman diulang bila perlu).
 */
final class Migrator
{
    /** @return list<array{version:string,name:string,file:string,checksum:string,sql:string}> */
    public static function files(string $dir): array
    {
        $out = [];
        foreach (glob(rtrim($dir, '/\\') . '/*.sql') ?: [] as $f) {
            if (!preg_match('/^(\d{3})_([a-z0-9_]+)\.sql$/', basename($f), $m)) {
                throw new \RuntimeException('Nama berkas migrasi tidak valid: ' . basename($f) . ' (format NNN_nama.sql)');
            }
            $sql = (string) file_get_contents($f);
            $out[$m[1]] = ['version' => $m[1], 'name' => $m[2], 'file' => basename($f), 'checksum' => hash('sha256', str_replace("\r\n", "\n", $sql)), 'sql' => $sql];
        }
        ksort($out);
        return array_values($out);
    }

    /** Pecah isi berkas SQL menjadi pernyataan (komentar baris dibuang). */
    public static function statements(string $sql): array
    {
        $sql = preg_replace('/^\s*--.*$/m', '', str_replace("\r\n", "\n", $sql));
        $parts = [];
        foreach (preg_split('/;\s*\n/', $sql . "\n") as $s) {
            $s = trim($s, " \t\n;");
            if ($s !== '') {
                $parts[] = $s;
            }
        }
        return $parts;
    }

    public static function status(\PDO $pdo, string $dir): array
    {
        self::ensureTable($pdo);
        $done = [];
        foreach ($pdo->query('SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version')->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $done[$r['version']] = $r;
        }
        $rows = [];
        foreach (self::files($dir) as $f) {
            $d = $done[$f['version']] ?? null;
            $rows[] = [
                'version' => $f['version'], 'name' => $f['name'],
                'state' => $d === null ? 'pending' : ($d['checksum'] === $f['checksum'] ? 'applied' : 'changed'),
                'applied_at' => $d['applied_at'] ?? null,
            ];
        }
        return $rows;
    }

    /**
     * @return list<string> versi yang baru dijalankan
     * @param bool $baselineIfExisting bila database sudah berisi tabel (dibuat dari schema.sql lama) dan belum ada
     *        catatan migrasi, tandai 001 sebagai sudah jalan tanpa menjalankannya.
     */
    public static function run(\PDO $pdo, string $dir, bool $baselineIfExisting = false): array
    {
        $lock = (int) $pdo->query("SELECT GET_LOCK('kasirku_migrate', 10)")->fetchColumn();
        if ($lock !== 1) {
            throw new \RuntimeException('Migrasi lain sedang berjalan. Coba lagi sebentar.');
        }
        try {
            self::ensureTable($pdo);
            $files = self::files($dir);
            $done = [];
            foreach ($pdo->query('SELECT version, checksum FROM schema_migrations')->fetchAll(\PDO::FETCH_ASSOC) as $r) {
                $done[$r['version']] = $r['checksum'];
            }
            foreach ($files as $f) {
                if (isset($done[$f['version']]) && $done[$f['version']] !== $f['checksum']) {
                    throw new \RuntimeException("Migrasi {$f['file']} sudah pernah dijalankan tetapi isinya berubah. Jangan mengubah migrasi lama; buat migrasi baru.");
                }
            }
            if ($baselineIfExisting && !$done && $files) {
                $tables = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'users'")->fetchColumn();
                if ($tables > 0) {
                    self::record($pdo, $files[0]);
                    $done[$files[0]['version']] = $files[0]['checksum'];
                }
            }
            $applied = [];
            foreach ($files as $f) {
                if (isset($done[$f['version']])) {
                    continue;
                }
                foreach (self::statements($f['sql']) as $i => $stmt) {
                    try {
                        $pdo->exec($stmt);
                    } catch (\PDOException $e) {
                        throw new \RuntimeException("Migrasi {$f['file']} gagal di pernyataan #" . ($i + 1) . ': ' . $e->getMessage() . ' -- tidak dicatat selesai; perbaiki lalu jalankan ulang.', 0, $e);
                    }
                }
                self::record($pdo, $f);
                $applied[] = $f['version'];
            }
            return $applied;
        } finally {
            $pdo->query("SELECT RELEASE_LOCK('kasirku_migrate')")->fetchAll();
        }
    }

    private const TABLE_SQL = 'CREATE TABLE %s schema_migrations (
  version CHAR(3) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  checksum CHAR(64) NOT NULL,
  applied_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

    /**
     * Pernyataan SQL untuk akhir schema.sql: tabel schema_migrations + catatan semua migrasi yang ada (checksum sama
     * dengan yang dihitung runner). Instalasi baru dari schema.sql lalu dianggap sudah memakai semua migrasi.
     */
    public static function schemaBlock(string $dir): string
    {
        $out = sprintf(self::TABLE_SQL, '') . ";\n";
        $vals = [];
        foreach (self::files($dir) as $f) {
            $vals[] = sprintf("  ('%s', '%s', '%s', NOW())", $f['version'], $f['name'], $f['checksum']);
        }
        return str_replace('TABLE  schema', 'TABLE schema', $out) . ($vals ? "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES\n" . implode(",\n", $vals) . ";\n" : '');
    }

    private static function ensureTable(\PDO $pdo): void
    {
        $pdo->exec(sprintf(self::TABLE_SQL, 'IF NOT EXISTS'));
    }

    private static function record(\PDO $pdo, array $f): void
    {
        $pdo->prepare('INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?,?,?,?)')
            ->execute([$f['version'], $f['name'], $f['checksum'], Clock::stamp()]);
    }
}