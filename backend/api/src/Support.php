<?php
declare(strict_types=1);

namespace Kasirku;

final class Settings
{
    private static ?array $cache = null;

    public static function flush(): void
    {
        self::$cache = null;
    }

    /** Pengaturan yang boleh dilihat klien (tanpa data internal seperti penanda pembersihan). */
    public static function publicAll(): array
    {
        $a = self::all();
        unset($a['maintenance_at'], $a['maintenance_until']);
        return $a;
    }

    public static function all(): array
    {
        if (self::$cache === null) {
            self::$cache = [];
            foreach (Db::all('SELECT k, v FROM settings') as $r) {
                self::$cache[$r['k']] = $r['v'];
            }
        }
        return self::$cache;
    }

    public static function str(string $k, string $default = ''): string
    {
        return self::all()[$k] ?? $default;
    }

    public static function int(string $k, int $default = 0): int
    {
        return (int) (self::all()[$k] ?? $default);
    }

    public static function bool(string $k, bool $default = false): bool
    {
        $v = self::all()[$k] ?? null;
        return $v === null ? $default : $v === '1';
    }
}

final class Permissions
{
    private const CASHIER = [
        'product.read', 'sale.create', 'sale.read', 'customer.pay', 'shift.open', 'shift.close',
        // Retur & void: izin dasar ada, tetapi aturannya (PIN / mati / bebas) diputuskan Approval lewat pengaturan Pemilik.
        'sale.return', 'sale.void', 'customer.read',
    ];

    public static function can(array $actor, string $action): bool
    {
        if (($actor['role'] ?? '') === 'owner') {
            return true;
        }
        return ($actor['role'] ?? '') === 'cashier' && in_array($action, self::CASHIER, true);
    }

    public static function require(array $actor, string $action): void
    {
        if (!self::can($actor, $action)) {
            throw new ForbiddenError('Anda tidak memiliki akses untuk tindakan ini.');
        }
    }
}

final class Audit
{
    public static function log(?array $actor, string $action, string $entity, int|string $entityId = '', mixed $before = null, mixed $after = null): void
    {
        Db::run(
            'INSERT INTO audit_log (user_id, action, entity, entity_id, before_json, after_json, ip, created_at) VALUES (?,?,?,?,?,?,?,?)',
            [
                $actor['id'] ?? null,
                $action,
                $entity,
                (string) $entityId,
                $before === null ? null : json_encode($before, JSON_UNESCAPED_UNICODE),
                $after === null ? null : json_encode($after, JSON_UNESCAPED_UNICODE),
                substr((string) ($_SERVER['REMOTE_ADDR'] ?? 'cli'), 0, 45),
                Db::now(),
            ]
        );
    }
}

final class Counter
{
    /** Nomor urut berikutnya untuk sebuah kunci (misal INV-20261219). Harus dipanggil dalam transaksi. */
    public static function next(string $name): int
    {
        Db::run('INSERT INTO counters (name, value) VALUES (?, 1) ON DUPLICATE KEY UPDATE value = value + 1', [$name]);
        return (int) Db::one('SELECT value FROM counters WHERE name = ?', [$name])['value'];
    }

    public static function number(string $prefix): string
    {
        $key = $prefix . '-' . Clock::now()->format('Ymd');
        return $key . '-' . str_pad((string) self::next($key), 4, '0', STR_PAD_LEFT);
    }
}
