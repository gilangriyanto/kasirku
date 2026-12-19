<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Satu-satunya sumber waktu aplikasi: selalu zona Asia/Jakarta (WIB), tidak bergantung
 * pada zona waktu default PHP atau server. Bisa "dibekukan" untuk tes.
 */
final class Clock
{
    public const TZ = 'Asia/Jakarta';
    private static ?\DateTimeImmutable $frozen = null;

    public static function now(): \DateTimeImmutable
    {
        return self::$frozen ?? new \DateTimeImmutable('now', new \DateTimeZone(self::TZ));
    }

    /** Bekukan waktu (hanya untuk tes). Terima ISO-8601 dengan zona, mis. '2026-12-20T06:00:00+07:00'. null = lepas. */
    public static function freeze(?string $iso): void
    {
        self::$frozen = $iso === null
            ? null
            : (new \DateTimeImmutable($iso))->setTimezone(new \DateTimeZone(self::TZ));
    }

    /** 'Y-m-d H:i:s' WIB, format kolom DATETIME. */
    public static function stamp(): string
    {
        return self::now()->format('Y-m-d H:i:s');
    }

    /** 'Y-m-d' tanggal hari ini menurut WIB. */
    public static function today(): string
    {
        return self::now()->format('Y-m-d');
    }
}
