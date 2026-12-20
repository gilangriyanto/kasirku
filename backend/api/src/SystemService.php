<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Pembaruan skema database dari web (khusus Pemilik) untuk hosting tanpa SSH.
 * Syarat keamanan (keputusan pemilik proyek):
 *  - hanya Pemilik + password ulang; daftar migrasi tampil dulu (plan) sebelum dikonfirmasi;
 *  - cadangan database lewat PHP WAJIB sukses dulu (DbBackup), bila gagal migrasi tidak dimulai;
 *  - mode pemeliharaan selama migrasi (operasi tulis ditolak dengan pesan jelas);
 *  - kunci GET_LOCK supaya tidak bisa jalan dua kali bersamaan;
 *  - semua tahap dicatat di audit_log.
 * Endpoint ini TIDAK lewat Idempotency (DDL mengakhiri transaksi); penjagaan ganda = kunci + "tidak ada yang tertunda".
 */
final class SystemService
{
    private const MAINTENANCE_SECONDS = 900;

    /** Status publik ringan (tanpa login): dipakai banner di frontend. */
    public static function status(): array
    {
        $block = SchemaGuard::writeBlock();
        return ['ok' => $block === null, 'code' => $block['code'] ?? null, 'message' => $block['message'] ?? null, 'store_name' => Settings::str('store_name', 'KasirKu')];
    }

    /** Rencana pembaruan: apa yang akan dijalankan. Hanya Pemilik. */
    public static function plan(array $actor, array $cfg): array
    {
        self::requireOwner($actor);
        $dir = DbBackup::dirFromConfig($cfg);
        $pending = array_map(fn($m) => $m + ['statements' => count(Migrator::statements((string) file_get_contents(SchemaGuard::dir() . '/' . $m['file'])))], SchemaGuard::pending());
        $docroot = (string) ($_SERVER['DOCUMENT_ROOT'] ?? '');
        $real = is_dir($dir) ? realpath($dir) : false;
        $realDoc = $docroot !== '' ? realpath($docroot) : false;
        return [
            'outdated' => $pending !== [],
            'pending' => $pending,
            'backup_dir_in_web_root' => $real !== false && $realDoc !== false && str_starts_with(strtolower($real), strtolower($realDoc)),
            'backups' => is_dir($dir) ? array_slice(DbBackup::list($dir), 0, 10) : [],
        ];
    }

    /** @return array{applied:list<string>,backup:?array,message:string} */
    public static function migrate(array $actor, string $password, array $cfg): array
    {
        self::requireOwner($actor);
        Auth::reauthenticate($actor, $password);
        $pdo = Db::pdo();

        $got = (int) $pdo->query("SELECT GET_LOCK('kasirku_migrate', 0)")->fetchColumn();
        if ($got !== 1) {
            throw new DomainError('Pembaruan database sedang berjalan (mungkin dari perangkat lain). Tunggu sampai selesai.');
        }
        $backup = null;
        $maintenance = false;
        try {
            $pending = SchemaGuard::pending();
            if (!$pending) {
                return ['applied' => [], 'backup' => null, 'message' => 'Database sudah versi terbaru. Tidak ada yang perlu diperbarui.'];
            }
            $versions = array_column($pending, 'version');

            try {
                $backup = DbBackup::create($pdo, DbBackup::dirFromConfig($cfg), 'sebelum-migrasi');
            } catch (\Throwable $e) {
                Audit::log($actor, 'db_backup_failed', 'system', '', null, ['error' => $e->getMessage(), 'pending' => $versions]);
                throw new DomainError('Cadangan database GAGAL, jadi pembaruan TIDAK dijalankan (data tidak berubah). Penyebab: ' . $e->getMessage());
            }
            Audit::log($actor, 'db_backup', 'system', '', null, ['file' => $backup['file'], 'bytes' => $backup['bytes'], 'tables' => $backup['tables'], 'rows' => $backup['rows']]);

            SchemaGuard::setMaintenance(self::MAINTENANCE_SECONDS);
            $maintenance = true;
            Audit::log($actor, 'db_migrate_start', 'system', '', null, ['versions' => $versions, 'backup' => $backup['file']]);
            try {
                $applied = Migrator::run($pdo, SchemaGuard::dir());
            } catch (\Throwable $e) {
                Audit::log($actor, 'db_migrate_failed', 'system', '', null, ['versions' => $versions, 'error' => mb_substr($e->getMessage(), 0, 500), 'backup' => $backup['file']]);
                throw new DomainError('Pembaruan database GAGAL: ' . $e->getMessage() . ' Cadangan sebelum pembaruan tersimpan: ' . $backup['file'] . '. Hubungi pengembang sebelum mencoba lagi.');
            }
            Audit::log($actor, 'db_migrate_done', 'system', '', null, ['applied' => $applied, 'backup' => $backup['file']]);
            Settings::flush();
            return [
                'applied' => $applied,
                'backup' => ['file' => $backup['file'], 'bytes' => $backup['bytes']],
                'message' => 'Database berhasil diperbarui (' . count($applied) . ' migrasi). Cadangan sebelum pembaruan: ' . $backup['file'],
            ];
        } finally {
            if ($maintenance) {
                SchemaGuard::setMaintenance(null);
            }
            $pdo->query("SELECT RELEASE_LOCK('kasirku_migrate')")->fetchAll();
        }
    }

    // ---- Cadangan database (khusus Pemilik) ----

    private static function inWebRoot(string $dir): bool
    {
        $docroot = (string) ($_SERVER['DOCUMENT_ROOT'] ?? '');
        $real = is_dir($dir) ? realpath($dir) : false;
        $realDoc = $docroot !== '' ? realpath($docroot) : false;
        return $real !== false && $realDoc !== false && str_starts_with(strtolower(str_replace('\\', '/', $real)) . '/', strtolower(str_replace('\\', '/', $realDoc)) . '/');
    }

    /** @return array{items:list<array{file:string,bytes:int,at:string}>,in_web_root:bool} */
    public static function backupList(array $actor, array $cfg): array
    {
        self::requireOwner($actor, 'melihat cadangan database');
        $dir = DbBackup::dirFromConfig($cfg);
        return ['items' => is_dir($dir) ? DbBackup::list($dir) : [], 'in_web_root' => self::inWebRoot($dir)];
    }

    /** Buat cadangan sekarang (untuk diunduh sebagai salinan di luar hosting). */
    public static function backupCreate(array $actor, array $cfg, ?float $maxSeconds = null): array
    {
        self::requireOwner($actor, 'membuat cadangan database');
        try {
            // Batas waktu web: di bawah batas hosting (max_execution_time) dan server web; lewat itu = pakai cadangan harian dari cron.
            $limit = (int) ini_get('max_execution_time');
            $maxSeconds ??= $limit > 0 ? max(3.0, min(25.0, $limit - 5.0)) : 25.0;
            $b = DbBackup::create(Db::pdo(), DbBackup::dirFromConfig($cfg), 'manual', $maxSeconds);
        } catch (BackupTooSlow $e) {
            Audit::log($actor, 'db_backup_failed', 'system', '', null, ['error' => 'terlalu lambat untuk web']);
            throw new DomainError('Database sudah terlalu besar untuk dicadangkan lewat tombol dalam batas waktu hosting. Unduh cadangan harian otomatis (dibuat oleh cron) dari daftar di bawah. Pastikan cron cadangan terpasang.');
        } catch (\Throwable $e) {
            Audit::log($actor, 'db_backup_failed', 'system', '', null, ['error' => mb_substr($e->getMessage(), 0, 300)]);
            throw new DomainError('Cadangan GAGAL dibuat: ' . $e->getMessage());
        }
        DbBackup::rotate(dirname($b['path']));
        Audit::log($actor, 'db_backup_manual', 'system', '', null, ['file' => $b['file'], 'bytes' => $b['bytes'], 'tables' => $b['tables'], 'rows' => $b['rows']]);
        return ['file' => $b['file'], 'bytes' => $b['bytes'], 'tables' => $b['tables'], 'rows' => $b['rows']];
    }

    public static function backupDownload(array $actor, array $cfg, string $file): RawResponse
    {
        self::requireOwner($actor, 'mengunduh cadangan database');
        $dir = DbBackup::dirFromConfig($cfg);
        if (!DbBackup::isValidName($file) || !is_file($dir . '/' . $file)) {
            throw new DomainError('Cadangan tidak ditemukan.');
        }
        Audit::log($actor, 'db_backup_download', 'system', '', null, ['file' => $file]);
        return new RawResponse('application/sql; charset=utf-8', $file, '', $dir . '/' . $file);
    }

    private static function requireOwner(array $actor, string $what = 'memperbarui database'): void
    {
        if (($actor['role'] ?? '') !== 'owner') {
            throw new ForbiddenError('Hanya Pemilik yang dapat ' . $what . '.');
        }
    }
}
