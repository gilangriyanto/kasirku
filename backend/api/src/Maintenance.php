<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Pembersihan berkala. Shared hosting tidak selalu punya cron, jadi dijalankan oportunistik:
 * paling sering sekali per jam, dipicu oleh request POST biasa (lihat maybeRun). Bila cron tersedia,
 * panggil `php backend/tools/maintenance.php` (README) -- hasilnya sama.
 */
final class Maintenance
{
    public const IDEMPOTENCY_KEEP_DAYS = 7;
    private const INTERVAL = '-1 hour';

    /** Jalankan bila sudah lewat 1 jam sejak terakhir. Aman dipanggil bersamaan: hanya satu request yang "menang". */
    public static function maybeRun(): bool
    {
        $limit = Clock::now()->modify(self::INTERVAL)->format('Y-m-d H:i:s');
        $won = Db::run("UPDATE settings SET v = ? WHERE k = 'maintenance_at' AND v < ?", [Clock::stamp(), $limit]);
        if ($won === 0) {
            return false;
        }
        self::run();
        return true;
    }

    /** @return array<string,int> jumlah baris yang dihapus per tabel */
    public static function run(): array
    {
        $now = Clock::now();
        return [
            'idempotency_keys' => Db::run('DELETE FROM idempotency_keys WHERE created_at < ?', [$now->modify('-' . self::IDEMPOTENCY_KEEP_DAYS . ' days')->format('Y-m-d H:i:s')]),
            'sessions' => Db::run('DELETE FROM sessions WHERE expires_at < ?', [$now->format('Y-m-d H:i:s')]),
            'login_attempts' => Db::run('DELETE FROM login_attempts WHERE created_at < ?', [$now->modify('-1 day')->format('Y-m-d H:i:s')]),
            'held_carts' => HeldCartService::purgeExpired(),
        ];
    }
}
