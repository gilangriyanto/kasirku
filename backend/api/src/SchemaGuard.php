<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Membandingkan versi skema database dengan migrasi yang ikut ter-deploy bersama kode.
 * Bila database tertinggal, API menolak operasi tulis (lihat index.php) dan frontend menampilkan banner.
 * Ringan: hanya membaca nama berkas migrasi dan satu query kecil.
 */
final class SchemaGuard
{
    public static function dir(): string
    {
        return dirname(__DIR__, 2) . '/database/migrations';
    }

    /** @return list<array{version:string,name:string,file:string}> semua migrasi yang ada di kode, urut */
    public static function codeMigrations(?string $dir = null): array
    {
        $out = [];
        foreach (glob(rtrim($dir ?? self::dir(), '/\\') . '/*.sql') ?: [] as $f) {
            if (preg_match('/^(\d{3})_([a-z0-9_]+)\.sql$/', basename($f), $m)) {
                $out[$m[1]] = ['version' => $m[1], 'name' => $m[2], 'file' => basename($f)];
            }
        }
        ksort($out);
        return array_values($out);
    }

    /** @return list<array{version:string,name:string,file:string}> migrasi yang belum tercatat di database */
    public static function pending(?string $dir = null): array
    {
        try {
            $done = array_column(Db::all('SELECT version FROM schema_migrations'), 'version');
        } catch (\PDOException) {
            $done = []; // tabel belum ada: database lama / belum pernah dimigrasi
        }
        return array_values(array_filter(self::codeMigrations($dir), fn($m) => !in_array($m['version'], $done, true)));
    }

    public static function outdated(?string $dir = null): bool
    {
        return self::pending($dir) !== [];
    }

    /** Mode pemeliharaan (selama migrasi berjalan). Otomatis berakhir sendiri bila proses mati di tengah jalan. */
    public static function maintenanceUntil(): ?string
    {
        try {
            $row = Db::one("SELECT v FROM settings WHERE k = 'maintenance_until'");
        } catch (\PDOException) {
            return null;
        }
        return $row !== null && $row['v'] > Db::now() ? $row['v'] : null;
    }

    public static function setMaintenance(?int $seconds): void
    {
        $until = $seconds === null ? '2000-01-01 00:00:00' : Clock::now()->modify('+' . $seconds . ' seconds')->format('Y-m-d H:i:s');
        Db::run("INSERT INTO settings (k, v) VALUES ('maintenance_until', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [$until]);
        Settings::flush();
    }

    /** Pesan untuk penolakan operasi tulis, atau null bila boleh menulis. @return array{code:string,message:string}|null */
    public static function writeBlock(): ?array
    {
        if (self::maintenanceUntil() !== null) {
            return ['code' => 'maintenance', 'message' => 'Sistem sedang diperbarui (pemeliharaan database). Transaksi baru ditolak sementara; coba lagi dalam beberapa menit. Data Anda aman.'];
        }
        if (self::outdated()) {
            return ['code' => 'db_outdated', 'message' => 'Database perlu diperbarui. Hubungi Pemilik untuk menjalankan pembaruan (Pengaturan > Pembaruan database). Sementara itu transaksi baru ditolak.'];
        }
        return null;
    }
}
